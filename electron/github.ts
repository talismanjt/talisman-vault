import { spawn } from 'node:child_process'
import type { GitHubAccount, GitHubProfile, SourceProgress } from '../shared/contracts.js'
import { githubCli } from './repository.js'

const apiTimeout = 20_000
const signInTimeout = 10 * 60_000
const outputLimit = 64 * 1024
const loginShape = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const codePattern = /one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i

function environment(): NodeJS.ProcessEnv {
  // No inherited tokens or prompts: gh reads its own keychain session.
  return {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: process.env.HOME,
    LC_ALL: 'C',
    NO_COLOR: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
  }
}

interface GhResult { code: number; output: string }

function runGh(file: string, args: string[], timeout: number, input?: string, onOutput?: (output: string) => void): Promise<GhResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(file, args, {
      env: environment(),
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    })
    let output = ''
    let settled = false
    const append = (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      if (output.length < outputLimit) output += text.slice(0, outputLimit - output.length)
      onOutput?.(text)
    }
    const timer = setTimeout(() => fail('GitHub CLI did not finish in time.'), timeout)
    const finish = (code: number) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ code, output })
    }
    const fail = (message: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
      reject(new Error(message))
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    child.once('error', () => fail('GitHub CLI could not start.'))
    child.once('close', code => finish(code ?? 1))
    child.stdin.end(input ?? '')
  })
}

export function parseOneTimeCode(output: string) {
  return codePattern.exec(output)?.[1] ?? null
}

export function cleanProfileName(value: string) {
  return value.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 80)
}

/** Account state from the gh session. Only the exit code and a validated login leave this module. */
export async function githubAccount(): Promise<GitHubAccount> {
  const gh = await githubCli()
  if (!gh) return { state: 'unavailable', reason: 'gh-missing' }
  try {
    const status = await runGh(gh, ['auth', 'status', '--hostname', 'github.com', '--active'], apiTimeout)
    if (status.code !== 0) return { state: 'signed-out' }
    const user = await runGh(gh, ['api', 'user', '--jq', '.login'], apiTimeout)
    const login = user.code === 0 ? user.output.trim() : ''
    return { state: 'signed-in', login: loginShape.test(login) ? login : null }
  } catch {
    return { state: 'unavailable', reason: 'error' }
  }
}

/** Profile fields for the Profile tab. Returns null when no account can be read. */
export async function githubProfile(): Promise<GitHubProfile | null> {
  const gh = await githubCli()
  if (!gh) return null
  try {
    const result = await runGh(gh, ['api', 'user', '--jq', '{login: .login, name: .name}'], apiTimeout)
    if (result.code !== 0) return null
    const value: unknown = JSON.parse(result.output)
    if (!value || typeof value !== 'object' || !('login' in value) || typeof value.login !== 'string'
      || !loginShape.test(value.login)) return null
    const name = 'name' in value && typeof value.name === 'string' ? cleanProfileName(value.name) : ''
    return { login: value.login, name }
  } catch {
    return null
  }
}

/**
 * Starts GitHub's browser authorization through gh and reports only the
 * one-time code and phase. The app never receives the resulting token.
 */
export async function signIn(onProgress: (progress: SourceProgress) => void): Promise<GitHubAccount> {
  const gh = await githubCli()
  if (!gh) return { state: 'unavailable', reason: 'gh-missing' }
  onProgress({ phase: 'awaiting-browser' })
  let code: string | null = null
  let seen = ''
  try {
    await runGh(gh, [
      'auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https',
      '--clipboard', '--skip-ssh-key',
    ], signInTimeout, '\n', (output) => {
      seen = `${seen}${output}`.slice(-200)
      const next = parseOneTimeCode(seen)
      if (next && next !== code) {
        code = next
        onProgress({ phase: 'awaiting-browser', code: next })
      }
    })
  } catch {
    // The account check below reports whether the browser flow actually completed.
  }
  onProgress({ phase: 'verifying-sign-in' })
  return githubAccount()
}
