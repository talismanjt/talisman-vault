import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { lstat, mkdir, open, realpath, rmdir, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { readBoundedFile } from './inventory.js'
import type { StarterFailure } from '../shared/contracts.js'

export class StarterError extends Error {
  constructor(readonly code: StarterFailure, message: string, options?: ErrorOptions) {
    super(message, options)
  }
}

const project = '01 Machine/Projects/Lantern Bay'
const books = '00 Human/2 - Source Material/Books'
export const starterFiles: readonly string[] = Object.freeze([
  `${books}/Field guides/A Pocket Guide to Borrowed Light.md`,
  `${books}/Reading Logs/A Pocket Guide to Borrowed Light/Two ways to check a reflection.md`,
  '00 Human/6 - Main Notes/West wall at dusk.md',
  '00 Human/Start here.md',
  '01 Machine/Daily/2026-06-15.md',
  `${project}/Activity.md`,
  `${project}/Activity/2026-06-15 Bench survey.md`,
  `${project}/Context.md`,
  `${project}/Decisions.md`,
  `${project}/Decisions/2026-06-15 Start on the promenade.md`,
  `${project}/Tasks.md`,
  `${project}/Tasks/Sketch the bench sightlines.md`,
  `${project}/Tasks/Test the loft shutters.md`,
])

// Pin the ordered path and exact bytes of each reviewed example, not a manifest in the editable vault.
const digest = 'c7026938c866c9270d957fdee8b8028f999bae7389267d115b3223ab6fbe5a98'

async function directory(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path || await realpath(path) !== path) throw new Error('Unsafe path')
  const info = await lstat(path, { bigint: true })
  if (!info.isDirectory()) throw new Error('Not a folder')
  return info
}

/** Package or write these verified buffers directly. Never recurse into an editable source. */
export async function readStarterFiles(source: string) {
  try {
    await directory(source)
    const hash = createHash('sha256')
    const staged = new Map<string, Buffer>()
    for (const path of starterFiles) {
      const bytes = await readBoundedFile(source, path, 16 * 1024)
      hash.update(path).update('\0').update(bytes).update('\0')
      staged.set(path, bytes)
    }
    if (hash.digest('hex') !== digest) throw new Error('Changed examples')
    return staged
  } catch {
    throw new StarterError('examples', 'The starter notes are missing, linked or changed. Restore the original examples or reinstall Talisman Vault.')
  }
}

const boundaries = ['.obsidian', '00 Human', '01 Machine']
async function checkParent(parent: string) {
  try {
    const info = await directory(parent)
    for (let path = parent; ; path = dirname(path)) {
      for (const marker of boundaries) {
        if (basename(path).toLowerCase() === marker.toLowerCase()) throw new Error('Vault boundary')
        try {
          await lstat(join(path, marker))
          throw new Error('Vault marker')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      }
      if (dirname(path) === path) return info
    }
  } catch {
    throw new StarterError('destination', 'Choose a local folder outside any vault. Use the original folder, not a link.')
  }
}

function same(a: BigIntStats, b: BigIntStats) {
  return a.dev === b.dev && a.ino === b.ino
}

export async function createStarterVault(parent: string, source: string): Promise<string> {
  const staged = await readStarterFiles(source)
  const parentInfo = await checkParent(parent)
  const root = join(parent, 'Talisman Starter')
  const created = new Map<string, BigIntStats>()
  async function requireFolder(path: string) {
    const expected = path === parent ? parentInfo : created.get(path)
    if (!expected || !same(expected, await directory(path))) throw new Error('Folder changed')
  }
  async function makeFolder(path: string) {
    if (created.has(path)) return
    if (path !== root) await makeFolder(dirname(path))
    await requireFolder(dirname(path))
    await mkdir(path, { mode: 0o700 })
    created.set(path, await directory(path))
  }
  try {
    // Exclusive mkdir reserves even an empty destination. A directory rename could replace it.
    await makeFolder(root)
    for (const [path, bytes] of staged) {
      const target = join(root, path)
      await makeFolder(dirname(target))
      await requireFolder(dirname(target))
      const file = await open(target, 'wx', 0o600)
      try {
        await file.writeFile(bytes)
        created.set(target, await file.stat({ bigint: true }))
      } finally {
        await file.close()
      }
    }
    await requireFolder(root)
    for (const [path, bytes] of staged) {
      if (!(await readBoundedFile(root, path, bytes.length)).equals(bytes)) throw new Error('Copy changed')
    }
    return root
  } catch (error) {
    if (!created.size && (error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new StarterError('exists', 'Talisman Starter already exists. Connect to that folder or choose another parent folder.', { cause: error })
    }
    // A user may already have edited one of the new notes in place. Keep any
    // partial or changed file, even if it still has the inode we created.
    for (const [path, info] of [...created].reverse()) {
      try {
        await requireFolder(dirname(path))
        const current = await lstat(path, { bigint: true })
        if (!same(info, current)) continue
        if (info.isDirectory()) {
          await rmdir(path)
          continue
        }
        const name = relative(root, path)
        const bytes = staged.get(name)
        if (!bytes || current.ctimeNs !== info.ctimeNs ||
            !(await readBoundedFile(root, name, bytes.length)).equals(bytes)) continue
        await unlink(path)
      } catch { /* Leave uncertain entries for review. */ }
    }
    throw new StarterError('incomplete', 'Could not finish the starter vault. Check free space and folder permissions. Review any partial folder before retrying elsewhere.', { cause: error })
  }
}
