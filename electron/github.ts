import { spawn } from 'node:child_process'
import type { GitHubAccount, SourceProgress } from '../shared/contracts.js'
import { githubCli } from './repository.js'

export const devicePage = 'https://github.com/login/device'
const loginShape = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/
const cancelled = { state: 'signed-out', reason: 'cancelled' } as const
const expired = { state: 'signed-out', reason: 'expired' } as const
const offline = { state: 'unavailable', reason: 'offline' } as const
const unavailable = { state: 'unavailable', reason: 'error' } as const
const missing = { state: 'unavailable', reason: 'gh-missing' } as const
const failed = { state: 'signed-out', reason: 'failed' } as const

export function parseOneTimeCode(output: string) {
  return /one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})(?=\s|$)/i.exec(output)?.[1]?.toUpperCase() ?? null
}

export function cleanProfileName(value: string) {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 80)
}

function identity(output: string): GitHubAccount {
  try {
    const value: unknown = JSON.parse(output)
    if (value && typeof value === 'object' && 'login' in value && typeof value.login === 'string'
      && loginShape.test(value.login)) {
      const name = 'name' in value && typeof value.name === 'string' ? cleanProfileName(value.name) : ''
      return { state: 'signed-in', login: value.login, name }
    }
  } catch { /* Never forward gh diagnostics or malformed profile data. */ }
  return unavailable
}

function failure(text: string): GitHubAccount | undefined {
  if (/network is unreachable|no such host|dial tcp|connection (?:refused|reset)|timed? ?out|error connecting|offline|could not resolve/i.test(text)) return offline
  if (/expired[_ ]token|expired|HTTP 401|bad credentials/i.test(text)) return expired
  if (/not logged (?:in|into)|gh auth login|requires authentication|to get started with GitHub CLI/i.test(text)) return { state: 'signed-out' }
}

// Only the projected /user response is assembled. Login output is scanned in a
// short rolling window per stream; no URLs, tokens or diagnostics go over IPC.
function runGh(file: string, signal?: AbortSignal, onCode?: (code: string) => void): Promise<GitHubAccount | null> {
  const args = onCode
    ? ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key']
    : ['api', '--hostname', 'github.com', 'user', '--jq', '{login: .login, name: .name}']
  return new Promise(resolve => {
    if (signal?.aborted) return resolve(cancelled)
    const child = spawn(file, args, {
      env: {
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: process.env.HOME, LC_ALL: 'C',
        NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_PROMPT_DISABLED: '1',
        // gh owns the credential, Electron owns the browser. Do not let gh
        // open a second (server-supplied) URL or put the code on the clipboard.
        GH_BROWSER: '/usr/bin/true', BROWSER: '/usr/bin/true',
      },
      detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let done = false
    let reported = false
    let profile = ''
    let reason: GitHubAccount | undefined
    let length = 0
    const tails = new Map<NodeJS.ReadableStream, string>()
    const timer = setTimeout(() => finish(onCode ? expired : offline, true), onCode ? 10 * 60_000 : 20_000)
    const abort = () => finish(cancelled, true)
    function finish(result: GitHubAccount | null, kill = false) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (kill && child.pid !== undefined) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { /* already exited */ }
      }
      profile = ''
      tails.clear()
      resolve(result)
    }
    signal?.addEventListener('abort', abort, { once: true })
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        if (done) return
        length += chunk.length
        if (length > 64 * 1024) return finish(unavailable, true)
        if (!onCode && stream === child.stdout) {
          profile += chunk
          return
        }
        const text = (tails.get(stream) ?? '') + chunk
        reason = failure(text) ?? reason
        const code = !reported && onCode && parseOneTimeCode(text)
        tails.set(stream, code ? '' : text.slice(-160))
        if (code) {
          reported = true
          try { onCode(code) } catch { finish(unavailable, true) }
        }
      })
      stream.once('error', () => finish(unavailable, true))
    }
    child.once('error', () => finish(unavailable, true))
    child.once('close', code => {
      if (code !== 0) return finish(reason ?? (onCode ? failed : unavailable))
      finish(onCode ? null : identity(profile))
    })
  })
}

/** One authenticated request verifies the active account and supplies both fields. */
export async function githubAccount(signal?: AbortSignal): Promise<GitHubAccount> {
  try {
    const gh = await githubCli()
    return gh ? await runGh(gh, signal) ?? unavailable : missing
  } catch {
    return unavailable
  }
}

export async function signIn(
  onProgress: (progress: SourceProgress) => void,
  openExternal: (url: string) => Promise<void>,
  signal: AbortSignal,
): Promise<GitHubAccount> {
  try {
    const gh = await githubCli()
    if (signal.aborted) return cancelled
    if (!gh) return missing
    onProgress({ phase: 'awaiting-browser' })
    let waiting = true
    const error = await runGh(gh, signal, code => {
      onProgress({ phase: 'awaiting-browser', code })
      // The OS can finish the handoff after verification or cancellation.
      if (!signal.aborted) void openExternal(devicePage).catch(() => {
        if (waiting && !signal.aborted) onProgress({ phase: 'awaiting-browser', browserFailed: true })
      })
    })
    waiting = false
    if (signal.aborted) return cancelled
    if (error) return error
    onProgress({ phase: 'verifying-sign-in' })
    const result = await githubAccount(signal)
    return signal.aborted ? cancelled : result
  } catch {
    return unavailable
  }
}
