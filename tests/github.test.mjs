import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fsPromises from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import test from 'node:test'
import {
  cleanProfileName, githubAccount, githubProfile, parseOneTimeCode, signIn,
} from '../dist/main/electron/github.js'

/** Replaces gh with a bounded Node process and records every spawn. */
function withGh(t, respond) {
  const spawn = childProcess.spawn
  const access = fsPromises.access
  const calls = []
  fsPromises.access = async () => {}
  childProcess.spawn = (file, args, options) => {
    calls.push({ file, args, options })
    const reply = respond(args, calls.length)
    const script = `
      const chunks = ${JSON.stringify(reply.chunks ?? [''])}
      const code = ${reply.code ?? 0}
      const write = index => {
        if (index >= chunks.length) process.exit(code)
        process.stdout.write(chunks[index])
        setTimeout(() => write(index + 1), 5)
      }
      write(0)
    `
    return spawn(process.execPath, ['-e', script], options)
  }
  syncBuiltinESMExports()
  t.after(() => {
    childProcess.spawn = spawn
    fsPromises.access = access
    syncBuiltinESMExports()
  })
  return calls
}

test('account detection uses fixed gh commands and never returns token output', async t => {
  const calls = withGh(t, args => args[0] === 'auth'
    ? { chunks: ['github.com\n  Token: gho_abcd1234\n'] }
    : { chunks: ['talismanjt\n'] })
  const account = await githubAccount()
  assert.deepEqual(account, { state: 'signed-in', login: 'talismanjt' })
  assert.equal(JSON.stringify(account).includes('gho_'), false)
  assert.equal(calls[0].file, '/opt/homebrew/bin/gh')
  assert.deepEqual(calls[0].args, ['auth', 'status', '--hostname', 'github.com', '--active'])
  assert.deepEqual(calls[1].args, ['api', 'user', '--jq', '.login'])
  for (const call of calls) {
    assert.equal(call.options.env.GH_TOKEN, undefined)
    assert.equal(call.options.env.GITHUB_TOKEN, undefined)
    assert.equal(call.options.env.GH_PROMPT_DISABLED, undefined)
  }
})

test('a signed-out gh session reports signed out without asking for a login', async t => {
  const calls = withGh(t, () => ({ code: 1, chunks: ['Token: gho_abcd1234\n'] }))
  assert.deepEqual(await githubAccount(), { state: 'signed-out' })
  assert.equal(calls.length, 1)
})

test('a missing GitHub CLI reports unavailable without spawning', async t => {
  const spawn = childProcess.spawn
  const access = fsPromises.access
  let spawned = false
  fsPromises.access = async () => { throw new Error('missing') }
  childProcess.spawn = () => { spawned = true; throw new Error('should not spawn') }
  syncBuiltinESMExports()
  t.after(() => {
    childProcess.spawn = spawn
    fsPromises.access = access
    syncBuiltinESMExports()
  })
  assert.deepEqual(await githubAccount(), { state: 'unavailable', reason: 'gh-missing' })
  assert.equal(spawned, false)
})

test('browser sign-in passes fixed flags and reports only the one-time code', async t => {
  const calls = withGh(t, args => {
    if (args[0] === 'auth' && args[1] === 'login') {
      return { chunks: ['First copy your one-time code: AB12', '-CD34\n', 'Press Enter to open github.com in your browser…\n'] }
    }
    if (args[0] === 'auth') return { chunks: ['Token: gho_secret\n'] }
    return { chunks: ['talismanjt\n'] }
  })
  const progress = []
  const account = await signIn(update => progress.push(update))
  assert.deepEqual(account, { state: 'signed-in', login: 'talismanjt' })
  const login = calls.find(call => call.args[0] === 'auth' && call.args[1] === 'login')
  assert.deepEqual(login.args, [
    'auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https', '--clipboard', '--skip-ssh-key',
  ])
  assert.equal(login.options.env.GH_PROMPT_DISABLED, undefined)
  assert.deepEqual(progress, [
    { phase: 'awaiting-browser' },
    { phase: 'awaiting-browser', code: 'AB12-CD34' },
    { phase: 'verifying-sign-in' },
  ])
})

test('profile exposes only a validated login and a cleaned display name', async t => {
  withGh(t, () => ({ chunks: ['{"login":"talismanjt","name":"  Josh\\u0000Timpac  "}\n'] }))
  assert.deepEqual(await githubProfile(), { login: 'talismanjt', name: 'Josh Timpac' })
})

test('profile rejects an invalid login', async t => {
  withGh(t, () => ({ chunks: ['{"login":"bad login","name":"x"}'] }))
  assert.equal(await githubProfile(), null)
})

test('one-time codes and profile names are parsed defensively', () => {
  assert.equal(parseOneTimeCode('First copy your one-time code: AB12-CD34'), 'AB12-CD34')
  assert.equal(parseOneTimeCode('no code here'), null)
  assert.equal(cleanProfileName('  Jo\u0000shy \n Tan  '), 'Jo shy Tan')
  assert.equal(cleanProfileName('x'.repeat(100)).length, 80)
})
