import assert from 'node:assert/strict'
import childProcess, { execFileSync } from 'node:child_process'
import fsPromises, { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { connectSource, latestRelease, repositoryStatus, syncRepository } from '../dist/main/electron/repository.js'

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
  await writeFile(join(upstream, 'package.json'), '{"name":"talisman-vault"}\n')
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

function offlineFetch(t, upstream, expectedUrl = official) {
  const spawn = childProcess.spawn
  const calls = []
  childProcess.spawn = (file, args, options) => {
    if (file === '/usr/bin/git' && args.includes('fetch')) {
      calls.push(args)
      assert.equal(args.at(-2), expectedUrl)
      assert.equal(args.at(-1), `refs/heads/main:${tracking}`)
      assert.equal(options.env.GIT_ALLOW_PROTOCOL, 'https:ssh')
      assert.equal(options.env.GIT_CONFIG_GLOBAL, '/dev/null')
      assert.equal(options.env.GH_TOKEN, undefined)
      assert.equal(options.env.GITHUB_TOKEN, undefined)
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
  const calls = offlineFetch(t, upstream, officialSsh)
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
})

test('HTTPS fetch uses the fixed GitHub CLI credential helper with an optional macOS keychain fallback', async t => {
  const { local, upstream } = await fixture(t)
  const calls = offlineFetch(t, upstream)
  const originalAccess = fsPromises.access
  let ghAvailable = true
  fsPromises.access = async path => {
    assert.match(path, /^\/(?:opt\/homebrew\/bin|usr\/local\/bin|usr\/bin)\/gh$/)
    if (!ghAvailable) throw new Error('No installed GitHub CLI')
  }
  syncBuiltinESMExports()
  t.after(() => {
    fsPromises.access = originalAccess
    syncBuiltinESMExports()
  })

  const helpers = args => args.filter(arg => arg.startsWith('credential.https://github.com.helper='))
  const fallback = process.platform === 'darwin' ? ['credential.https://github.com.helper=osxkeychain'] : []
  await syncRepository(local, false)
  assert.deepEqual(helpers(calls[0]), [
    'credential.https://github.com.helper=!/opt/homebrew/bin/gh auth git-credential', ...fallback,
  ])
  ghAvailable = false
  await syncRepository(local, false)
  assert.deepEqual(helpers(calls[1]), fallback)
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

test('GitHub release uses the explicit repository and only accepts its release URLs', async t => {
  const spawn = childProcess.spawn
  const access = fsPromises.access
  const version = 'v2.1.0'
  let url = `https://github.com/talismanjt/talisman-vault/releases/tag/${version}`
  fsPromises.access = async () => {}
  childProcess.spawn = (file, args, options) => {
    assert.equal(file, '/opt/homebrew/bin/gh')
    assert.deepEqual(args, ['release', 'view', '--repo', 'github.com/talismanjt/talisman-vault', '--json', 'tagName,url'])
    assert.equal(options.env.GH_TOKEN, undefined)
    assert.equal(options.env.GITHUB_TOKEN, undefined)
    return spawn(process.execPath, ['-e', `console.log(${JSON.stringify(JSON.stringify({ tagName: version, url }))})`], options)
  }
  syncBuiltinESMExports()
  t.after(() => {
    childProcess.spawn = spawn
    fsPromises.access = access
    syncBuiltinESMExports()
  })
  assert.deepEqual(await latestRelease(), { version, url })
  url = `https://github.com/other/talisman-vault/releases/tag/${version}`
  await assert.rejects(latestRelease(), /Could not check the official release/)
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
