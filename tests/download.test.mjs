import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { updateDownloads } from '../dist/main/electron/download.js'
import { latestRelease } from '../dist/main/electron/repository.js'

const mac = { skip: process.platform !== 'darwin' || process.arch !== 'arm64' }
const version = 'v2.12.0'
const base = 'https://github.com/talismanjt/talisman-vault/releases'
const name = 'Talisman-Vault-2.12.0-mac-arm64.zip'
const bytes = Buffer.from('example archive')
const asset = {
  name, size: bytes.length, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
  browser_download_url: `${base}/download/${version}/${name}`, state: 'uploaded',
}
const release = {
  tag_name: version, html_url: `${base}/tag/${version}`, immutable: true,
  draft: false, prerelease: false, assets: [asset], body: '# Talisman Vault 2.12.0\n\n## Highlights\n**Update**',
}

test('only one uploaded immutable Apple silicon ZIP with official URL, size and SHA-256 can be offered', async t => {
  const responses = [
    { ...release, immutable: false }, { ...release, assets: [asset, asset] },
    ...[{ digest: null }, { digest: 'sha256:bad' }, { size: 0 }, { size: 2 ** 30 }, { size: 1.5 },
      { name: '../update.zip' }, { state: 'new' }, { browser_download_url: 'https://example.org' }]
      .map(patch => ({ ...release, assets: [{ ...asset, ...patch }] })),
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()))
  while (responses.length) {
    const result = await latestRelease()
    assert.equal(result.asset, undefined)
    assert.equal(result.notes, 'Highlights\nUpdate')
  }
})

async function fixture(t, response) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'talisman-download-test-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const states = []
  const downloads = updateDownloads(() => '2.11.0', async () => dir, state => states.push(state))
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit')
    if (url === 'https://api.github.com/repos/talismanjt/talisman-vault/releases/latest') return Response.json(release)
    assert.equal(options.redirect, 'manual')
    assert.equal(url, asset.browser_download_url)
    return response(options.signal)
  })
  return { dir, states, downloads, fetch }
}

test('downloads without Git, reveals only verified bytes, detects changes and allows retry', mac, async t => {
  const { downloads, states, dir } = await fixture(t, () => new Response(bytes))
  await downloads.start(version)
  assert.deepEqual([...new Set(states.map(s => s.phase))], ['checking', 'downloading', 'verifying', 'ready'])
  assert.equal(downloads.state().received, bytes.length)
  let file
  await downloads.reveal(path => { file = path })
  assert.deepEqual(await readFile(file), bytes)
  assert.deepEqual(await readdir(join(file, '..')), [name])
  await writeFile(file, Buffer.alloc(bytes.length))
  await downloads.reveal(() => assert.fail('must not reveal changed bytes'))
  assert.equal(downloads.state().phase, 'failed')
  await downloads.start(version)
  assert.equal(downloads.state().phase, 'ready')
  assert.equal((await readdir(dir)).length, 2)
})

test('rejects stale selection, arbitrary paths and downgrades without downloading', mac, async t => {
  const { downloads, fetch, dir } = await fixture(t, () => assert.fail())
  for (const invalid of ['v2.11.0', 'v2.10.2', '../../update', asset, null]) {
    await assert.rejects(downloads.start(invalid), /newer stable/)
  }
  assert.equal(fetch.mock.callCount(), 0)
  await downloads.start('v2.13.0')
  assert.equal(downloads.state().phase, 'failed')
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(await readdir(dir), [])
})

test('drops partial files for oversized, truncated, corrupt and redirected responses', mac, async t => {
  const responses = [
    new Response(Buffer.alloc(bytes.length + 1)), new Response(bytes.subarray(1)),
    new Response(Buffer.alloc(bytes.length)), Response.redirect('https://example.org/secret', 302),
  ]
  const { downloads, fetch, dir } = await fixture(t, () => responses.shift())
  for (let i = 0; i < 4; i++) {
    await downloads.start(version)
    assert.equal(downloads.state().phase, 'failed')
    await assert.rejects(downloads.reveal(() => assert.fail()), /verify/)
    assert.deepEqual(await readdir(dir), [])
  }
  assert.equal(fetch.mock.callCount(), 8)
})

test('cancellation interrupts a transfer and a concurrent request cannot replace it', mac, async t => {
  let started
  const downloading = new Promise(resolve => { started = resolve })
  const { downloads, dir } = await fixture(t, signal => new Response(new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason))
      controller.enqueue(bytes.subarray(0, 2))
      started()
    },
  })))
  const transfer = downloads.start(version)
  await downloading
  await assert.rejects(downloads.start(version), /already in progress/)
  await downloads.stop()
  assert.deepEqual(await readdir(dir), [])
  await transfer
  assert.equal(downloads.state().phase, 'cancelled')
  assert.deepEqual(await readdir(dir), [])
})

test('follows one anonymous GitHub asset redirect and tolerates a closed window', mac, async t => {
  const { dir, fetch } = await fixture(t, () => assert.fail())
  const location = 'https://release-assets.githubusercontent.com/example?temporary=fixture'
  const published = []
  const downloads = updateDownloads(() => '2.11.0', async () => dir, state => {
    published.push(state)
    if (state.phase === 'checking') throw new Error('window closed')
  })
  fetch.mock.mockImplementation(async (url, options) => {
    if (url === 'https://api.github.com/repos/talismanjt/talisman-vault/releases/latest') return Response.json(release)
    if (url === asset.browser_download_url) return Response.redirect(location, 302)
    assert.equal(url, location)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'manual')
    return new Response(bytes)
  })
  await downloads.start(version)
  assert.equal(downloads.state().phase, 'ready')
  assert.equal(JSON.stringify(published).includes('temporary'), false)
})
