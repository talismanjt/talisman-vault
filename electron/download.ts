import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { link, mkdtemp, open, realpath, rmdir, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { DownloadState, ReleaseAsset } from '../shared/contracts.js'
import { newerVersion } from '../shared/version.js'
import { assetUrl, latestRelease } from './repository.js'

const xattr = promisify(execFile)
const quarantine = 'com.apple.quarantine'
const invalid = 'The download failed verification. Check for updates and try again.'
class DownloadError extends Error {}

/** GitHub redirects public downloads to a short-lived signed URL. Never log or persist it. */
async function archiveResponse(url: string, signal: AbortSignal) {
  const request = (target: string) => fetch(target, {
    signal, redirect: 'manual', credentials: 'omit', headers: { 'Accept-Encoding': 'identity' },
  })
  let response = await request(url)
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel()
    const target = new URL(response.headers.get('location') ?? '', url)
    if (target.origin !== 'https://release-assets.githubusercontent.com' || target.username || target.password) {
      throw new DownloadError('Unexpected download location. Check the official release on GitHub.')
    }
    response = await request(target.href)
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new DownloadError('GitHub could not provide the update. Try again later.')
  }
  return response.body
}

async function verify(path: string, asset: ReleaseAsset, signal: AbortSignal) {
  if (await realpath(path) !== path) throw new DownloadError(invalid)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size !== asset.size) throw new DownloadError(invalid)
    const hash = createHash('sha256')
    for await (const chunk of file.createReadStream({ autoClose: false, signal, end: asset.size - 1 })) {
      hash.update(chunk)
    }
    if (`sha256:${hash.digest('hex')}` !== asset.digest) throw new DownloadError(invalid)
  } finally {
    await file.close()
  }
}

async function saveArchive(folder: string, version: string, asset: ReleaseAsset, signal: AbortSignal,
  progress: (received: number, verifying: boolean) => void) {
  const directory = await mkdtemp(join(folder, 'Talisman Vault Update-'))
  const partial = join(directory, '.download.part')
  const archive = join(directory, asset.name)
  try {
    const file = await open(partial, 'wx', 0o600)
    let received = 0
    let last = 0
    try {
      const body = await archiveResponse(assetUrl(version, asset.name), signal)
      const reader = body.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          received += value.byteLength
          if (received > asset.size) throw new DownloadError(invalid)
          await file.writeFile(value, { signal })
          if (Date.now() - last >= 100) {
            progress(received, false)
            last = Date.now()
          }
        }
      } finally {
        await reader.cancel().catch(() => undefined)
      }
    } finally {
      await file.close()
    }
    progress(received, true)
    await verify(partial, asset, signal)
    // Node fetch doesn't mark internet downloads for Gatekeeper. Fail closed if macOS cannot.
    const stamp = Math.floor(Date.now() / 1000).toString(16)
    await xattr('/usr/bin/xattr', ['-w', quarantine, `0083;${stamp};Talisman Vault;`, partial], { signal, timeout: 10_000 })
    signal.throwIfAborted()
    await link(partial, archive)
    return archive
  } finally {
    await unlink(partial).catch(() => undefined)
    await rmdir(directory).catch(() => undefined) // Only remove an empty, failed download directory.
  }
}

/** One transfer per application. The renderer can request a version, never a path, URL or digest. */
export function updateDownloads(installed: () => string, downloads: () => Promise<string>,
  publish: (state: DownloadState) => void) {
  let state: DownloadState = { phase: 'idle' }
  let active: AbortController | undefined
  let finished: Promise<void> | undefined
  let ready: { path: string; asset: ReleaseAsset } | undefined
  function set(next: DownloadState) {
    state = next
    // A closed renderer can miss an event. It can read the current state on return.
    try { publish(next) } catch { /* Never strand a transfer when a window closes. */ }
  }
  return {
    state: () => state,
    cancel: () => active?.abort(),
    stop() {
      active?.abort()
      return finished
    },
    async start(version: unknown) {
      if (active) throw new Error('A download is already in progress.')
      if (typeof version !== 'string' || !/^v?\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version) || !newerVersion(version, installed())) {
        throw new Error('Choose a newer stable version.')
      }
      if (state.phase === 'ready' && state.version === version) return
      const controller = active = new AbortController()
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60_000)])
      let finish!: () => void
      finished = new Promise(resolve => { finish = resolve })
      ready = undefined
      try {
        set({ phase: 'checking', version, received: 0, total: 0 })
        const release = await latestRelease(signal).catch(() => {
          throw new DownloadError('Could not confirm the latest release with GitHub. Check for updates again.')
        })
        const asset = release.asset
        if (release.version !== version || !asset) {
          throw new DownloadError('This update is no longer available for this Mac. Check for updates again.')
        }
        const folder = await downloads()
        signal.throwIfAborted()
        const total = asset.size
        const progress = (received: number, verifying: boolean) =>
          set({ phase: verifying ? 'verifying' : 'downloading', version, received, total })
        progress(0, false)
        const path = await saveArchive(folder, version, asset, signal, progress)
        ready = { path, asset }
        set({ phase: 'ready', version, received: total, total })
      } catch (error) {
        const message = error instanceof DownloadError ? error.message :
          (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'Free up disk space and try again.' :
          'Could not download the update. Check your connection and access to Downloads, then retry.'
        set({ phase: controller.signal.aborted ? 'cancelled' : 'failed', version, received: 0, total: 0, message })
      } finally {
        active = undefined
        finished = undefined
        finish()
      }
    },
    async reveal(show: (path: string) => void) {
      if (!ready || state.phase !== 'ready') throw new Error('Download and verify an update first.')
      const item = ready
      try {
        if (dirname(dirname(item.path)) !== await downloads()) throw new Error()
        await verify(item.path, item.asset, AbortSignal.timeout(30_000))
        await xattr('/usr/bin/xattr', ['-p', quarantine, item.path], { timeout: 10_000 })
      } catch {
        if (ready === item) {
          ready = undefined
          set({ ...state, phase: 'failed', message: 'The verified ZIP is missing or changed. Download it again.' })
        }
        return
      }
      if (ready === item) show(item.path)
    },
  }
}
