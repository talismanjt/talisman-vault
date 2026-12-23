import assert from 'node:assert/strict'
import childProcess, { execFileSync } from 'node:child_process'
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { connectSource, latestRelease, releaseCommit, repositoryStatus, syncRepository, verifyReleaseSource, withReleaseBuild } from '../dist/main/electron/repository.js'

const official = 'https://github.com/talismanjt/talisman-vault.git'
const officialSsh = 'git@github.com:talismanjt/talisman-vault.git'
const tracking = 'refs/remotes/origin/main'
const env = {
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
}

function git(cwd, ...args) {
  return execFileSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

async function fixture(t) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'talisman-repository-')))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const upstream = join(parent, 'Upstream Repository')
  const local = join(parent, 'Chosen Clone')
  await mkdir(upstream)
  git(upstream, 'init', '-b', 'main')
  git(upstream, 'config', 'user.name', 'Test User')
  git(upstream, 'config', 'user.email', 'test@example.com')
  await writeFile(join(upstream, 'package.json'), '{"name":"talisman-vault","version":"2.1.0"}\n')
  await writeFile(join(upstream, 'README.md'), 'original\n')
  await writeFile(join(upstream, '.gitignore'), 'ignored.txt\n')
  git(upstream, 'add', '.')
  git(upstream, 'commit', '-m', 'initial')
  const initial = git(upstream, 'rev-parse', 'HEAD')
  git(parent, 'clone', '--no-local', upstream, local)
  git(local, 'remote', 'set-url', 'origin', official)
  git(local, 'config', 'user.name', 'Test User')
  git(local, 'config', 'user.email', 'test@example.com')

  async function advance(path = 'README.md') {
    await writeFile(join(upstream, path), 'upstream change\n')
    git(upstream, 'add', '-f', path)
    git(upstream, 'commit', '-m', 'upstream change')
    return git(upstream, 'rev-parse', 'HEAD')
  }

  return { local, upstream, initial, advance }
}

function assertAnonymous(args, options) {
  assert.equal(options.env.GIT_ALLOW_PROTOCOL, 'https')
  assert.equal(options.env.GIT_CONFIG_GLOBAL, '/dev/null')
  assert.equal(options.env.GIT_CONFIG_NOSYSTEM, '1')
  assert.equal(options.env.GIT_TERMINAL_PROMPT, '0')
  assert.equal(options.env.HOME, '/dev/null')
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GIT_ASKPASS', 'SSH_AUTH_SOCK']) assert.equal(options.env[key], undefined)
  assert.deepEqual(args.filter(arg => arg.startsWith('credential.')), ['credential.helper=', 'credential.interactive=false'])
}

function offlineFetch(t, upstream) {
  const spawn = childProcess.spawn
  const calls = []
  childProcess.spawn = (file, args, options) => {
    if (file === '/usr/bin/git' && args.includes('fetch')) {
      calls.push(args)
      assert.equal(args.at(-2), official)
      assert.equal(args.at(-1), `refs/heads/main:${tracking}`)
      assertAnonymous(args, options)
      return spawn(file, [...args.slice(0, -2), upstream, args.at(-1)], {
        ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file' },
      })
    }
    return spawn(file, args, options)
  }
  syncBuiltinESMExports()
  t.after(() => {
    childProcess.spawn = spawn
    syncBuiltinESMExports()
  })
  return calls
}

test('status is local-only and reports dirty, ahead, behind and the exact HEAD', async t => {
  const { local, upstream, initial, advance } = await fixture(t)
  const calls = offlineFetch(t, upstream)
  const next = await advance()
  assert.deepEqual(await repositoryStatus(local), {
    path: local, branch: 'main', ahead: 0, behind: 0, dirty: false, head: initial,
  })
  assert.equal(calls.length, 0)
  const fetched = await syncRepository(local, false)
  assert.deepEqual(fetched, { path: local, branch: 'main', ahead: 0, behind: 1, dirty: false, head: initial })
  assert.equal(calls.length, 1)
  assert.equal(git(local, 'rev-parse', tracking), next)
  assert.equal(await readFile(join(local, 'README.md'), 'utf8'), 'original\n')

  await writeFile(join(local, 'local.txt'), 'local work\n')
  assert.equal((await repositoryStatus(local)).dirty, true)
  assert.equal((await syncRepository(local, true)).head, initial)
  assert.equal(await readFile(join(local, 'local.txt'), 'utf8'), 'local work\n')
  git(local, 'add', 'local.txt')
  git(local, 'commit', '-m', 'local work')
  const head = git(local, 'rev-parse', 'HEAD')
  assert.deepEqual(await syncRepository(local, true), {
    path: local, branch: 'main', ahead: 1, behind: 1, dirty: false, head,
  })
})

test('explicit sync fast-forwards a clean official SSH clone without running hooks', async t => {
  const { local, upstream, advance } = await fixture(t)
  git(local, 'remote', 'set-url', 'origin', officialSsh)
  const calls = offlineFetch(t, upstream)
  const hookDir = join(local, '.git', 'custom-hooks')
  await mkdir(hookDir)
  for (const name of ['post-merge', 'reference-transaction']) {
    const hook = join(hookDir, name)
    await writeFile(hook, '#!/bin/sh\nprintf ran > hook-ran.txt\n')
    await chmod(hook, 0o755)
  }
  git(local, 'config', 'core.hooksPath', hookDir)
  const head = await advance()
  assert.deepEqual(await syncRepository(local, true), {
    path: local, branch: 'main', ahead: 0, behind: 0, dirty: false, head,
  })
  assert.equal(await readFile(join(local, 'README.md'), 'utf8'), 'upstream change\n')
  await assert.rejects(readFile(join(local, 'hook-ran.txt'), 'utf8'), { code: 'ENOENT' })
  assert.equal(calls[0].some(arg => arg.startsWith('credential.https://')), false)
  assert.equal(git(local, 'remote', 'get-url', 'origin'), officialSsh)
})

test('public clone distinguishes denied access from network failure without exposing raw errors', async t => {
  const { local } = await fixture(t)
  const spawn = childProcess.spawn
  let stderr = 'fatal: could not read Username for https://private:secret@github.com: terminal prompts disabled'
  childProcess.spawn = (file, args, options) => {
    assert.equal(file, '/usr/bin/git')
    assert.ok(args.includes('clone'))
    assertAnonymous(args, options)
    return spawn(process.execPath, ['-e', `console.error(${JSON.stringify(stderr)}); process.exitCode = 1`], options)
  }
  syncBuiltinESMExports()
  t.after(() => { childProcess.spawn = spawn; syncBuiltinESMExports() })
  await assert.rejects(connectSource(join(local, 'source')), error => /denied access/.test(error.message) && !error.message.includes('secret'))
  stderr = 'fatal: Could not resolve host: github.com'
  await assert.rejects(connectSource(join(local, 'source')), /Check your connection/)
})

test('preserves ignored files and treats assume-unchanged paths as unsafe', async t => {
  const { local, upstream, initial, advance } = await fixture(t)
  offlineFetch(t, upstream)
  await advance('ignored.txt')
  await writeFile(join(local, 'ignored.txt'), 'ignored local work\n')
  await assert.rejects(syncRepository(local, true), /fast-forward safely/)
  assert.equal(git(local, 'rev-parse', 'HEAD'), initial)
  assert.equal(await readFile(join(local, 'ignored.txt'), 'utf8'), 'ignored local work\n')

  git(local, 'update-index', '--assume-unchanged', 'README.md')
  await writeFile(join(local, 'README.md'), 'hidden local work\n')
  const result = await syncRepository(local, true)
  assert.equal(result.dirty, true)
  assert.equal(result.head, initial)
  assert.equal(await readFile(join(local, 'README.md'), 'utf8'), 'hidden local work\n')
})

test('rejects a non-root, incorrect branch, and unapproved origin/config before network use', async t => {
  const { local, upstream } = await fixture(t)
  const calls = offlineFetch(t, upstream)
  const nested = join(local, 'nested')
  await mkdir(nested)
  await assert.rejects(repositoryStatus(nested), /root of a standard Talisman Vault clone/)
  git(local, 'switch', '-c', 'other')
  await assert.rejects(syncRepository(local, false), /on main/)
  git(local, 'switch', 'main')
  for (const unauthorized of [
    'https://secret@github.com/talismanjt/talisman-vault.git',
    'https://github.com/talismanjt/talisman-vault.git.evil',
    'https://github.com/other/talisman-vault.git',
    `file://${upstream}`,
  ]) {
    git(local, 'remote', 'set-url', 'origin', unauthorized)
    await assert.rejects(syncRepository(local, false), error => /^Choose the root/.test(error.message) &&
      !error.message.includes(unauthorized))
  }
  git(local, 'remote', 'set-url', 'origin', official)
  git(local, 'config', `url.file://${upstream}.insteadOf`, official)
  await assert.rejects(syncRepository(local, false), /root of a standard Talisman Vault clone/)
  assert.equal(calls.length, 0)
})

test('can explicitly fetch when the local tracking ref is missing', async t => {
  const { local, upstream, initial } = await fixture(t)
  offlineFetch(t, upstream)
  git(local, 'update-ref', '-d', tracking)
  await assert.rejects(repositoryStatus(local), /Fetch the repository first/)
  assert.deepEqual(await syncRepository(local, false), {
    path: local, branch: 'main', ahead: 0, behind: 0, dirty: false, head: initial,
  })
})

test('rejects redirected local ref storage without running fetch', async t => {
  const { local, upstream } = await fixture(t)
  const calls = offlineFetch(t, upstream)
  const refs = join(local, '.git', 'refs')
  const displaced = join(local, '.git', 'redirected-refs')
  await rename(refs, displaced)
  await symlink(displaced, refs)
  await assert.rejects(syncRepository(local, true), /root of a standard Talisman Vault clone/)
  assert.equal(calls.length, 0)
})

const version = 'v2.1.0'
const url = `https://github.com/talismanjt/talisman-vault/releases/tag/${version}`
const stable = { tag_name: version, html_url: url, draft: false, prerelease: false }

test('release checks are anonymous, bounded and accept only stable releases on the official repository', async t => {
  const responses = []
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    assert.equal(endpoint, 'https://api.github.com/repos/talismanjt/talisman-vault/releases/latest')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.signal instanceof AbortSignal, true)
    assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'User-Agent'])
    return responses.shift()
  })
  responses.push(Response.json(stable))
  assert.deepEqual(await latestRelease(), { version, url })
  for (const change of [{ html_url: url.replace('talismanjt', 'other') }, { draft: true }, { prerelease: true },
    { draft: undefined }, { tag_name: 'v2.1.0-beta', html_url: `${url}-beta` }, { tag_name: 'v02.1.0', html_url: url.replace('v2', 'v02') }]) {
    responses.push(Response.json({ ...stable, ...change }))
    await assert.rejects(latestRelease(), /valid official stable release/)
  }
  responses.push(new Response('not json'), new Response(' '.repeat(1024 * 1024) + JSON.stringify(stable)))
  for (let i = 0; i < 2; i++) await assert.rejects(latestRelease(), /valid official stable release/)
})

test('public release errors distinguish network, access, rate limit and no release', async t => {
  let response
  t.mock.method(globalThis, 'fetch', async () => {
    if (!response) throw new Error('secret')
    return response
  })
  await assert.rejects(latestRelease(), error => /Check your connection/.test(error.message) && !error.message.includes('secret'))
  for (const [status, pattern] of [[401, /denied access/], [403, /denied access/], [429, /limit/],
    [404, /No public stable release/], [503, /temporarily unavailable/]]) {
    response = new Response('secret', { status })
    await assert.rejects(latestRelease(), error => pattern.test(error.message) && !error.message.includes('secret'))
  }
  response = new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })
  await assert.rejects(latestRelease(), /limit/)
})

test('installation pins the official tag even when main and the local tag have advanced', async t => {
  const { local, upstream, initial, advance } = await fixture(t)
  git(upstream, 'tag', '-a', version, '-m', 'annotated stable release')
  git(upstream, 'tag', 'v2.1.1')
  const spawn = childProcess.spawn
  childProcess.spawn = (file, args, options) => {
    if (args.includes('fetch') && args.includes('--depth=1')) {
      assertAnonymous(args, options)
      assert.equal(args.at(-2), official)
      assert.equal(args.at(-1), `refs/tags/${version}`)
      return spawn(file, [...args.slice(0, -2), upstream, args.at(-1)], {
        ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file' },
      })
    }
    if (!args.includes('ls-remote')) return spawn(file, args, options)
    assert.equal(file, '/usr/bin/git')
    assertAnonymous(args, options)
    assert.equal(args.at(-3), official)
    assert.equal(options.cwd, '/')
    return spawn(file, [...args.slice(0, -3), upstream, ...args.slice(-2)], {
      ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file' },
    })
  }
  syncBuiltinESMExports()
  t.after(() => { childProcess.spawn = spawn; syncBuiltinESMExports() })
  const status = await repositoryStatus(local)
  assert.deepEqual(await verifyReleaseSource(status, { version, url }), { commit: initial, version: '2.1.0' })
  const wrongVersion = { version: 'v2.1.1', url: url.replace(version, 'v2.1.1') }
  assert.equal(await releaseCommit(wrongVersion), initial)
  await assert.rejects(verifyReleaseSource(status, wrongVersion), /source version/)
  await assert.rejects(verifyReleaseSource({ ...status, dirty: true }, { version, url }), /checkout/)
  await assert.rejects(releaseCommit({ version: 'v2.1.9', url: url.replace(version, 'v2.1.9') }), /could not be verified/)
  await assert.rejects(releaseCommit({ version: '../main', url }), /valid official stable release/)
  await advance()
  git(local, 'fetch', upstream, 'main')
  git(local, 'merge', '--ff-only', 'FETCH_HEAD')
  git(local, 'update-ref', tracking, 'HEAD')
  git(local, 'tag', version)
  const release = { version, url }
  assert.equal((await verifyReleaseSource(await repositoryStatus(local), release)).commit, initial)
  let staged
  let installed = 0
  await withReleaseBuild(release, initial, async root => {
    staged = root
    assert.notEqual(root, local)
    assert.equal(git(root, 'rev-parse', 'HEAD'), initial)
    assert.equal(await readFile(join(root, 'README.md'), 'utf8'), 'original\n')
    await writeFile(join(root, 'ignored.txt'), 'build output')
  }, async root => { assert.equal(root, staged); installed++ })
  await assert.rejects(lstat(staged), { code: 'ENOENT' })
  await assert.rejects(withReleaseBuild(release, initial, async root => {
    staged = root
    await writeFile(join(root, 'README.md'), 'changed during build')
  }, async () => { installed++ }), /staged source/)
  await assert.rejects(lstat(staged), { code: 'ENOENT' })
  await assert.rejects(withReleaseBuild(release, 'a'.repeat(40), async () => assert.fail(), async () => assert.fail()), /staged source/)
  assert.equal(installed, 1)
})

test('connecting an existing verified clone reports its status without cloning', async t => {
  const { local, upstream } = await fixture(t)
  const calls = offlineFetch(t, upstream)
  const status = await connectSource(local)
  assert.equal(status.path, local)
  assert.equal(status.branch, 'main')
  assert.equal(calls.length, 0)
})

test('connecting refuses an existing folder that is not a verified clone', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'talisman-source-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const destination = join(parent, 'source')
  await mkdir(destination)
  await assert.rejects(connectSource(destination), /already exists/)
})

test('a clone that fails validation leaves no source folder behind', async t => {
  const { upstream } = await fixture(t)
  const parent = await mkdtemp(join(tmpdir(), 'talisman-source-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const destination = join(parent, 'source')
  const spawn = childProcess.spawn
  childProcess.spawn = (file, args, options) => {
    if (file === '/usr/bin/git' && args.includes('clone')) {
      const target = args.at(-1)
      return spawn(file, [...args.slice(0, -2), upstream, target], {
        ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file' },
      })
    }
    return spawn(file, args, options)
  }
  syncBuiltinESMExports()
  t.after(() => { childProcess.spawn = spawn; syncBuiltinESMExports() })
  await assert.rejects(connectSource(destination), /root of a standard Talisman Vault clone/)
  assert.equal(await lstat(destination).then(() => true, () => false), false)
  assert.deepEqual(await readdir(parent), [])
})

test('connecting clones the official source, validates it and only then keeps it', async t => {
  const { upstream, initial } = await fixture(t)
  const parent = await mkdtemp(join(tmpdir(), 'talisman-source-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const destination = join(parent, 'source')
  const spawn = childProcess.spawn
  childProcess.spawn = (file, args, options) => {
    if (file === '/usr/bin/git' && args.includes('clone')) {
      assert.equal(args.at(-2), official)
      assertAnonymous(args, options)
      const target = args.at(-1)
      const script = `
        const { execFileSync } = require('node:child_process')
        const git = (...a) => execFileSync('/usr/bin/git', a, { stdio: 'inherit' })
        git('clone', '--branch', 'main', '--single-branch', process.env.SOURCE_UPSTREAM, process.env.SOURCE_TARGET)
        git('-C', process.env.SOURCE_TARGET, 'remote', 'set-url', 'origin', process.env.SOURCE_OFFICIAL)
      `
      return spawn(process.execPath, ['-e', script], {
        ...options,
        env: {
          ...options.env,
          GIT_ALLOW_PROTOCOL: 'file',
          SOURCE_UPSTREAM: upstream,
          SOURCE_TARGET: target,
          SOURCE_OFFICIAL: official,
        },
      })
    }
    return spawn(file, args, options)
  }
  syncBuiltinESMExports()
  t.after(() => { childProcess.spawn = spawn; syncBuiltinESMExports() })
  const status = await connectSource(destination)
  assert.equal(status.path, await realpath(destination))
  assert.equal(status.branch, 'main')
  assert.equal(status.head, initial)
  assert.deepEqual(await readdir(parent), ['source'])
})
