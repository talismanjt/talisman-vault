import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fsPromises from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import test from 'node:test'
import {
  cleanProfileName, githubAccount, parseOneTimeCode, signIn,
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
      const target = process.${reply.stderr ? 'stderr' : 'stdout'}
      const write = index => {
        if (index >= chunks.length) return setTimeout(() => process.exit(code), ${reply.delay ?? 0})
        target.write(chunks[index])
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

const person = { login: 'fixture-reader', name: 'Fixture Owner' }
const profile = { chunks: [JSON.stringify({ ...person, private: 'discard this field' })] }
const loginOutput = { stderr: true, chunks: ['First copy your one-time code: AB12', '-CD34\n', 'https://invalid.example/device\n'] }
const connect = (onProgress = () => {}, open = async () => {}, controller = new AbortController()) =>
  signIn(onProgress, open, controller.signal)

test('one fixed request verifies both fields without inheriting environment credentials', async t => {
  const calls = withGh(t, () => profile)
  const account = await githubAccount()
  assert.deepEqual(account, { state: 'signed-in', ...person })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].file, '/opt/homebrew/bin/gh')
  assert.deepEqual(calls[0].args, ['api', '--hostname', 'github.com', 'user', '--jq', '{login: .login, name: .name}'])
  for (const call of calls) {
    assert.equal(call.options.env.GH_TOKEN, undefined)
    assert.equal(call.options.env.GITHUB_TOKEN, undefined)
    assert.equal(call.options.env.GH_PROMPT_DISABLED, '1')
  }
})

test('signed out, offline, expired and unknown failures are distinct and never expose diagnostics', async t => {
  const messages = ['please run: gh auth login', 'dial tcp: no such host', 'Bad credentials (HTTP 401)', 'unknown error']
  const calls = withGh(t, () => ({ code: 1, stderr: true, chunks: [messages.shift(), ' private information'] }))
  assert.deepEqual(await githubAccount(), { state: 'signed-out' })
  assert.deepEqual(await githubAccount(), { state: 'unavailable', reason: 'offline' })
  assert.deepEqual(await githubAccount(), { state: 'signed-out', reason: 'expired' })
  assert.deepEqual(await githubAccount(), { state: 'unavailable', reason: 'error' })
  assert.equal(calls.length, 4)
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
  assert.deepEqual(await connect(), { state: 'unavailable', reason: 'gh-missing' })
  assert.equal(spawned, false)
})

test('a blocked browser reports a safe manual fallback while the same login continues to verification', async t => {
  const calls = withGh(t, args => args[0] === 'auth' ? loginOutput : profile)
  const progress = []
  const opened = []
  const account = await connect(update => progress.push(update), async url => {
    opened.push(url)
    throw new Error('browser unavailable')
  })
  assert.deepEqual(opened, ['https://github.com/login/device'])
  assert.deepEqual(account, { state: 'signed-in', ...person })
  assert.equal(calls.length, 2)
  const login = calls.find(call => call.args[0] === 'auth' && call.args[1] === 'login')
  assert.deepEqual(login.args, [
    'auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key',
  ])
  assert.equal(login.options.env.GH_BROWSER, '/usr/bin/true')
  assert.deepEqual(progress, [
    { phase: 'awaiting-browser' },
    { phase: 'awaiting-browser', code: 'AB12-CD34' },
    { phase: 'awaiting-browser', browserFailed: true },
    { phase: 'verifying-sign-in' },
  ])
})

test('a delayed browser failure cannot restore the code after verification or interrupt a retry', async t => {
  withGh(t, args => args[0] === 'auth' ? loginOutput : profile)
  const browser = Promise.withResolvers()
  const progress = []
  const report = update => progress.push(update)
  const first = await connect(report, () => browser.promise)
  assert.deepEqual(first, { state: 'signed-in', ...person })
  assert.equal(progress.at(-1).phase, 'verifying-sign-in')
  progress.length = 0
  const second = await connect(report, async () => browser.reject(new Error('private diagnostic')))
  assert.deepEqual(second, first)
  assert.deepEqual(progress, [
    { phase: 'awaiting-browser' },
    { phase: 'awaiting-browser', code: 'AB12-CD34' },
    { phase: 'verifying-sign-in' },
  ])
})

test('failed, expired and offline login never falls through to a previously connected account', async t => {
  const messages = ['access_denied', 'expired_token', 'error connecting to github.com']
  const calls = withGh(t, args => args[0] === 'auth' ? { code: 1, stderr: true, chunks: [messages.shift()] } : profile)
  assert.deepEqual(await connect(), { state: 'signed-out', reason: 'failed' })
  assert.deepEqual(await connect(), { state: 'signed-out', reason: 'expired' })
  assert.deepEqual(await connect(), { state: 'unavailable', reason: 'offline' })
  assert.equal(calls.length, 3)
})

test('cancel during device flow or verification suppresses the result and permits a fresh attempt', async t => {
  const calls = withGh(t, args => args[0] === 'auth' ? loginOutput : profile)
  const controller = new AbortController()
  const opened = []
  const first = await connect(update => {
    if (update.code) controller.abort()
  }, async url => opened.push(url), controller)
  assert.deepEqual(first, { state: 'signed-out', reason: 'cancelled' })
  assert.deepEqual(opened, [])
  assert.equal(calls.length, 1)
  const second = new AbortController()
  assert.deepEqual(await connect(update => {
    if (update.phase === 'verifying-sign-in') second.abort()
  }, undefined, second), first)
  assert.equal(calls.length, 2)
  assert.deepEqual(await connect(), { state: 'signed-in', ...person })
})

test('device deadline stops the login without attempting profile verification', async t => {
  const calls = withGh(t, () => loginOutput)
  const original = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => original(fn, ms === 600_000 ? 0 : ms, ...args))
  assert.deepEqual(await connect(), { state: 'signed-out', reason: 'expired' })
  assert.equal(calls.length, 1)
})

test('only the initiating window can reopen or cancel; reload, cancel and quit dispose the flow', async t => {
  const stub = `data:text/javascript,${encodeURIComponent(`
    import { EventEmitter } from 'node:events'
    export const app = Object.assign(new EventEmitter(), { getPath: () => '/unused' })
    export const BrowserWindow = {}, ipcMain = {}, dialog = {}, Notification = {}, shell = {}
  `)}`
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return specifier === 'electron' ? { url: stub, shortCircuit: true } : next(specifier, context)
    },
  })
  const { app, ipcMain, shell } = await import(stub)
  const { registerSettings } = await import('../dist/main/electron/settings.js').finally(() => hooks.deregister())
  const handlers = new Map()
  const opened = []
  ipcMain.handle = (name, fn) => handlers.set(name, fn)
  shell.openExternal = async url => {
    opened.push(url)
    if (opened.length <= 2) throw new Error('private diagnostic')
  }
  const audit = t.mock.method(console, 'info', () => {})
  withGh(t, args => args[0] === 'auth' ? { ...loginOutput, delay: 500 } : profile)
  const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false })
  const owner = { webContents: contents }
  let attempt = 0
  const invoke = (name, window = owner, value = attempt) => handlers.get(`settings:${name}`)(window, value)
  const timer = t.mock.method(globalThis, 'setTimeout', () => ({ unref() {} }))
  try { registerSettings(event => event, () => undefined) } finally { timer.mock.restore() }
  t.after(() => app.emit('before-quit'))
  await assert.rejects(invoke('github-sign-in'), /Invalid sign-in attempt/)
  for (const exit of ['cancel', 'did-start-loading', 'destroyed', 'render-process-gone', 'before-quit']) {
    attempt++
    const ready = Promise.withResolvers()
    const events = []
    contents.send = (_channel, progress) => {
      events.push(progress)
      if (attempt === 1 ? progress.browserFailed : progress.code) ready.resolve()
    }
    const pending = invoke('github-sign-in')
    await Promise.race([ready.promise, pending.then(() => { throw new Error('No code emitted') })])
    assert.ok(events.every(progress => progress.attemptId === attempt))
    if (attempt === 1) assert.deepEqual(events.at(-1), { phase: 'awaiting-browser', attemptId: 1, browserFailed: true })
    await assert.rejects(invoke('github-sign-in'), /already in progress/)
    assert.throws(() => invoke('github-device', {}), /Start a new/)
    invoke('github-cancel', {})
    assert.throws(() => invoke('github-device', owner, attempt - 1), /Start a new/)
    invoke('github-cancel', owner, attempt - 1)
    if (attempt === 1) await assert.rejects(invoke('github-device'), { message: 'Could not open GitHub in the browser.' })
    await invoke('github-device')
    if (exit === 'cancel') invoke('github-cancel')
    else if (exit === 'before-quit') app.emit(exit)
    else contents.emit(exit)
    assert.deepEqual(await pending, { state: 'signed-out', reason: 'cancelled' })
    assert.throws(() => invoke('github-device'), /Start a new/)
    assert.deepEqual(contents.eventNames(), [])
  }
  assert.equal(opened.length, 11)
  assert.ok(opened.every(url => url === 'https://github.com/login/device'))
  await assert.rejects(invoke('open-github-profile', owner, 'different-reader'), /could not be verified/)
  await invoke('open-github-profile', owner, person.login)
  assert.equal(opened.at(-1), 'https://github.com/fixture-reader')
  assert.doesNotMatch(JSON.stringify(audit.mock.calls.map(call => call.arguments)), /AB12|fixture-reader|Fixture Owner|private diagnostic/)
})

test('malformed or missing identity cannot count as connected, including after sign-in', async t => {
  const responses = ['{"login":"bad/path"}', 'invalid', '{}', '{"login":"reader","name":"  Fixture\\u0000Owner  "}']
  withGh(t, args => args[0] === 'auth' ? loginOutput : { chunks: [responses.shift()] })
  const error = { state: 'unavailable', reason: 'error' }
  assert.deepEqual(await githubAccount(), error)
  assert.deepEqual(await githubAccount(), error)
  assert.deepEqual(await connect(), error)
  assert.deepEqual(await githubAccount(), { state: 'signed-in', login: 'reader', name: 'Fixture Owner' })
})

test('one-time codes and profile names are parsed defensively', () => {
  assert.equal(parseOneTimeCode('First copy your one-time code: AB12-CD34'), 'AB12-CD34')
  assert.equal(parseOneTimeCode('no code here'), null)
  assert.equal(parseOneTimeCode('one-time code: ABCD-12345'), null)
  assert.equal(cleanProfileName('  Jo\u0000shy \n Tan  '), 'Jo shy Tan')
  assert.equal(cleanProfileName('x'.repeat(100)).length, 80)
})
