import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync,
  realpathSync, unlinkSync, type BigIntStats,
} from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { CodingProjectInput } from '../shared/contracts.js'
import { knownNoteUri, readBoundedFile } from './inventory.js'
import { scanVault, validateVault } from './vault.js'

type Scan = Awaited<ReturnType<typeof scanVault>>
const projects = '01 Machine/Projects'
const shortcuts = '01 Machine/Coding Projects'
const targets = ['Context', 'Tasks', 'Activity', 'Decisions'] as const
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
class ProjectError extends Error {}
const changed = () => new ProjectError('The project or its shortcut changed. Refresh the vault and review it again.')
const conflict = () => new ProjectError('That name is already in use or unavailable. Check Projects and Coding Projects in Obsidian.')
const invalidFolder = () => new ProjectError('Choose a local code folder outside the vault again.')

function parseInput(value: unknown): CodingProjectInput {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['mode', 'name', 'purpose', 'folderToken'].includes(key))) throw changed()
  const { mode, name, purpose, folderToken } = value as CodingProjectInput
  if (mode !== 'link' && mode !== 'create') throw changed()
  if (typeof name !== 'string' || name !== name.trim() || name.length > 100 || Buffer.byteLength(name) > 240 ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._&+'’(),–—-]*$/u.test(name) || /(?:\.\.|\.md$|\.$)/i.test(name)) {
    throw new ProjectError('Use a short project name starting with a letter or number, without paths or link markup.')
  }
  if (mode === 'create') {
    if (typeof purpose !== 'string' || !purpose.trim() || purpose.length > 1000 ||
        /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}[\]<>]|^\s*(?:#|```|~~~|---)/u.test(purpose)) {
      throw new ProjectError('Enter the purpose as one plain-text paragraph of up to 1,000 characters.')
    }
  } else if (purpose !== undefined || folderToken !== undefined) throw changed()
  if (folderToken !== undefined && (typeof folderToken !== 'string' || !folderToken)) throw invalidFolder()
  return { mode, name, purpose: purpose?.trim(), folderToken }
}

function shortcut(name: string) {
  const base = `${projects}/${name}`
  const links = targets.map(key => `[[${base}/${key}|${key}]]`)
  return `---\nkind: coding-project\nproject: ${JSON.stringify(name)}\ncontext: ${JSON.stringify(`[[${base}/Context]]`)}\n---\n# ${name}\n\n${links.join(' · ')}\n\n![[${base}/Tasks]]\n`
}

function projectNotes(name: string, purpose: string, day: string) {
  const links = targets.slice(1).map(key => `- [[${projects}/${name}/${key}|${key}]]`).join('\n')
  return new Map([
    ['Tasks.md', '# Tasks\n\n## Now\n\n## Next\n\n## Blocked / needs owner\n\n## Done\n'],
    ['Activity.md', '# Activity\n\nLink dated notes from `Activity/` here, newest first.\n'],
    ['Decisions.md', '# Decisions\n\nLink significant decisions from `Decisions/` here, newest first.\n'],
    ['Context.md', `---\nproject: ${JSON.stringify(name)}\nstatus: Active\nupdated: ${day}\n---\n# ${name}\n\n## Purpose\n\n${purpose}\n\n## Key files\n\n${links}\n`],
  ])
}

export const identity = (info: BigIntStats) => `${info.dev}:${info.ino}:${info.birthtimeNs}`

async function directory(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isDirectory() || await realpath(path) !== path) throw conflict()
  return identity(info)
}

export type Folder = { path: string; id: string }
export async function bind(path: string): Promise<Folder> {
  return { path, id: await directory(path) }
}

// Darwin sys/fcntl.h: O_NOFOLLOW_ANY rejects symlinks in every component.
// It cannot be combined with O_NOFOLLOW. Node exposes neither mkdirat nor
// linkat, and Darwin /dev/fd/<fd>/child is not a directory-relative path.
const noLinks = process.platform === 'darwin' ? 0x20000000 : constants.O_NOFOLLOW
export function guarded<T>({ path, id }: Folder, change: () => T) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | noLinks)
  const check = () => {
    if (realpathSync.native(path) !== path || identity(lstatSync(path, { bigint: true })) !== id) throw changed()
  }
  try {
    if (identity(fstatSync(fd, { bigint: true })) !== id) throw changed()
    // Keep the last validation, metadata syscall and recheck in one turn.
    // This narrows, but cannot eliminate, a race with another OS process.
    check()
    const result = change()
    check()
    fsyncSync(fd)
    return result
  } finally { closeSync(fd) }
}

function createDirectory(parent: Folder, name: string): Folder {
  const path = join(parent.path, name)
  return guarded(parent, () => {
    mkdirSync(path, { mode: 0o700 })
    const info = lstatSync(path, { bigint: true })
    if (!info.isDirectory() || realpathSync.native(path) !== path) throw changed()
    return { path, id: identity(info) }
  })
}

export async function ensureDirectory(parent: Folder, name: string) {
  if (await directory(parent.path) !== parent.id) throw changed()
  try { return await bind(join(parent.path, name)) } catch (error) {
    if (!missing(error)) throw error
    return createDirectory(parent, name)
  }
}

// Only a synced, complete file can acquire a visible name. Same-directory
// link(2) fails on collision; a redirected directory also lacks the random
// source. Clean up only our own staging inode, never an existing destination.
export async function exclusive(parent: Folder, name: string, text: string) {
  const path = join(parent.path, name)
  const stage = join(parent.path, `.talisman-${randomUUID()}.tmp`)
  if (await directory(parent.path) !== parent.id) throw changed()
  const file = await open(stage, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | noLinks, 0o600)
  let id: string | undefined
  let cleaned = false
  try {
    id = identity(await file.stat({ bigint: true }))
    if (await directory(parent.path) !== parent.id) throw changed()
    await file.writeFile(text)
    await file.sync()
    const written = await file.stat({ bigint: true })
    if (written.size !== BigInt(Buffer.byteLength(text)) || written.nlink !== 1n) throw changed()
    if (!(await readBoundedFile(parent.path, basename(stage), 512 * 1024)).equals(Buffer.from(text))) throw changed()
    guarded(parent, () => {
      const staged = lstatSync(stage, { bigint: true })
      if (identity(staged) !== id || staged.ctimeNs !== written.ctimeNs) throw changed()
      linkSync(stage, path)
      if (identity(lstatSync(stage, { bigint: true })) !== id) throw changed()
      unlinkSync(stage)
      cleaned = true
    })
  } finally {
    await file.close()
    if (id && !cleaned) guarded(parent, () => {
      if (identity(lstatSync(stage, { bigint: true })) === id) unlinkSync(stage)
    })
  }
}

// Also protect offline iCloud placeholders and case/normalization variants on
// case-sensitive disks that may later sync to a case-insensitive device.
export async function occupied(parent: string, name: string) {
  try { await directory(parent) } catch (error) {
    if (!missing(error)) throw error
    await directory(dirname(parent))
    return false
  }
  const fold = (text: string) => text.normalize('NFC').toLowerCase()
  const matches = (await readdir(parent)).filter(entry =>
    fold(entry) === fold(name) || fold(entry) === fold(`.${name}.icloud`))
  if (matches.some(entry => entry !== name)) throw conflict()
  return matches.length !== 0
}

// A new path must be indexable as well as absent. Use the same path policy as
// opening a note: an excluded path is refused before the missing-file check.
async function checkNewNote(root: string, path: string) {
  try { await knownNoteUri(root, path) } catch (error) {
    if (missing(error)) return
  }
  throw conflict()
}

export function separate(left: string, right: string) {
  return left !== right && !left.startsWith(`${right}${sep}`) && !right.startsWith(`${left}${sep}`)
}

function verifyLink(before: Scan, after: Scan, name: string) {
  const base = `${projects}/${name}/`
  const project = after.plannerProjects.find(item => item.name === name)
  const notes = (scan: Scan) => scan.snapshot.machineNotes?.filter(note => note.path.startsWith(base))
  if (!before.plannerProjects.some(item => item.name === name) || !project || !isDeepStrictEqual(notes(before), notes(after))) throw changed()
  if (!targets.every(key => project.paths?.[key] === `${base}${key}.md`)) {
    throw new ProjectError('Link a project with readable Context, Tasks, Activity and Decisions notes.')
  }
  const context = notes(after)?.find(note => note.path === project.paths?.Context)
  if (context?.properties?.project !== undefined && context.properties.project !== name) throw changed()
  if (after.snapshot.diagnostics?.some(issue => issue.path.startsWith(base) &&
      ['invalid-metadata', 'unavailable', 'oversized', 'limit'].includes(issue.kind))) throw changed()
}

type Confirm = (detail: string) => Promise<boolean>

async function pending(profile: Folder, name: string) {
  try {
    const value: unknown = JSON.parse((await readBoundedFile(profile.path, name, 1024)).toString())
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw changed()
    return value as Record<string, unknown>
  } catch (error) {
    if (!missing(error)) throw changed()
    return null
  }
}

// Write intent BEFORE mkdir, then bind the receipt to the reserved inode
// BEFORE adding any children. If the machine stops in between, even an empty
// directory is not assumed to be ours: its reuse requires explicit approval.
async function reserve(parent: Folder, profile: Folder, name: string, purpose: string, confirm: Confirm) {
  const path = join(parent.path, name)
  const receipt = `pending-project-${digest(path)}.json`
  const claim = `${receipt}.intent`
  const intent = digest(purpose)
  const present = await occupied(parent.path, name)
  const saved = await pending(profile, receipt)
  const request = await pending(profile, claim)
  if (request && (request.intent !== intent || request.parent !== parent.id)) throw conflict()
  let folder: Folder
  if (saved) {
    if (!present || saved.intent !== intent || typeof saved.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(saved.day)) throw conflict()
    folder = await bind(path)
    if (folder.id !== saved.id) throw changed()
    // The process may have stopped between publishing the bound receipt and
    // retiring the earlier intent.
    if (request) guarded(profile, () => unlinkSync(join(profile.path, claim)))
    return { folder, day: saved.day, receipt }
  }
  if (!request) {
    if (present) throw conflict()
    await exclusive(profile, claim, JSON.stringify({ parent: parent.id, intent }))
  }
  if (present) {
    folder = await bind(path)
    if ((await readdir(path)).length) throw conflict()
    if (!await confirm(`A previous save stopped before recording ownership of ${projects}/${name}/. Use this empty folder for the project?`)) {
      throw new ProjectError('Canceled. The empty folder was not changed.')
    }
    if (await directory(path) !== folder.id || (await readdir(path)).length) throw changed()
  } else {
    folder = createDirectory(parent, name)
  }
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
  await exclusive(profile, receipt, JSON.stringify({ id: folder.id, intent, day }))
  guarded(profile, () => unlinkSync(join(profile.path, claim)))
  return { folder, day, receipt }
}

// A retry can fill missing files only inside the exact directory we reserved
// for this confirmed input. Never delete, truncate or "repair" existing notes.
async function createProject(parent: Folder, profile: Folder, name: string, purpose: string, confirm: Confirm) {
  const { folder, day, receipt } = await reserve(parent, profile, name, purpose, confirm)
  const notes = projectNotes(name, purpose, day)
  const folders = new Set<string>(targets.slice(1))
  const present = new Set(await readdir(folder.path))
  for (const entry of present) {
    // A process killed during staging may leave a private, unindexed file.
    // Do not read, reuse or remove it based on its filename.
    if (/^\.talisman-[a-f0-9-]{36}\.tmp$/.test(entry)) continue
    if (folders.has(entry)) {
      await directory(join(folder.path, entry))
      if ((await readdir(join(folder.path, entry))).length) throw changed()
    } else if (!notes.has(entry) || (await readBoundedFile(folder.path, entry, 8192)).toString() !== notes.get(entry)) throw changed()
  }
  for (const key of folders) {
    if (!present.has(key)) createDirectory(folder, key)
  }
  for (const [key, text] of notes) {
    if (!present.has(key)) await exclusive(folder, key, text)
  }
  if (await directory(folder.path) !== folder.id) throw changed()
  for (const [key, text] of notes) {
    if ((await readBoundedFile(folder.path, key, 8192)).toString() !== text) throw changed()
  }
  return receipt
}

type Selection = { vaultId: string; token: string; path: string; id: string; expires: number }

export class CodingProjects {
  private selection?: Selection
  constructor(private readonly userData: string) {}

  clear() { this.selection = undefined }

  async choose(scan: Scan, chosen?: string) {
    if (!chosen) return null
    try {
      if (!isAbsolute(chosen) || !(await lstat(chosen)).isDirectory()) throw invalidFolder()
      const path = await realpath(chosen)
      if (!basename(path) || /[\p{Cc}\p{Bidi_Control}\\]/u.test(path) ||
          !separate(path, scan.root) || !separate(path, await realpath(this.userData))) throw invalidFolder()
      const id = await directory(path)
      const token = randomUUID()
      this.selection = { vaultId: scan.snapshot.vaultId, token, path, id, expires: Date.now() + 30 * 60_000 }
      return { token, name: basename(path) }
    } catch { throw invalidFolder() }
  }

  private async association(scan: Scan, name: string) {
    const id = await directory(join(scan.root, projects, name))
    return `code-folder-${digest(JSON.stringify([scan.snapshot.vaultId, name, id]))}.json`
  }

  async restore(scan: Scan) {
    const profile = await realpath(this.userData).catch(() => null)
    if (!profile || !separate(scan.root, profile)) return
    for (const project of scan.plannerProjects) {
      if (!project.codingPath) continue
      try {
        const bytes = await readBoundedFile(profile, await this.association(scan, project.name), 8192)
        const path: unknown = JSON.parse(bytes.toString())
        if (typeof path === 'string' && isAbsolute(path) && !/[\p{Cc}\p{Bidi_Control}\\]/u.test(path)) {
          project.localFolderName = basename(path)
        }
      } catch { /* Optional local context. Never probe the code folder when indexing. */ }
    }
  }

  async add(scan: Scan, value: unknown, confirm: Confirm) {
    const { name, mode, purpose, folderToken } = parseInput(value)
    const { root, snapshot } = scan
    const selection = folderToken ? this.selection : undefined
    if (folderToken && (!selection || selection.token !== folderToken || selection.vaultId !== snapshot.vaultId ||
        selection.expires <= Date.now())) throw invalidFolder()
    const path = `${shortcuts}/${name}.md`
    const previous = scan.plannerProjects.find(item => item.name === name)
    if (mode === 'link' && !previous) throw changed()
    let saved = false
    try {
      const profile = await bind(await realpath(this.userData))
      if (!separate(root, profile.path) || await validateVault(root) !== root) throw changed()
      const machine = await bind(join(root, '01 Machine'))
      const count = previous?.taskPaths?.length ?? 0
      const details = mode === 'create' ? `${projects}/${name}/\n${purpose}` :
        `${previous?.purpose || name}\n${count} ${count === 1 ? 'task' : 'tasks'}`
      if (!(mode === 'link' && previous?.codingPath) &&
          !await confirm(`${snapshot.vaultName}\n${details}\n${path}${selection ? `\nLocal folder only: ${basename(selection.path)}` : ''}`)) {
        throw new ProjectError('Canceled. No project was saved.')
      }
      if (selection && (this.selection !== selection || selection.expires <= Date.now() ||
          await directory(selection.path) !== selection.id)) throw invalidFolder()
      const fresh = await scanVault(root)
      if (fresh.root !== root || fresh.snapshot.vaultId !== snapshot.vaultId ||
          await directory(machine.path) !== machine.id) throw changed()
      if (mode === 'link') {
        if (fresh.plannerProjects.some(item => item.name === name && item.codingPath)) return fresh
        if (previous?.codingPath) throw changed()
        verifyLink(scan, fresh, name)
      } else if (previous && !fresh.plannerProjects.some(item => item.name === name)) {
        throw changed()
      }
      if (fresh.snapshot.machineNotes?.some(note => note.path.startsWith(`${shortcuts}/`) &&
          note.properties?.kind === 'coding-project' && note.properties.project === name)) throw conflict()
      if (fresh.snapshot.diagnostics?.some(issue => (issue.kind === 'limit' && !issue.reason.startsWith('Optional graph data ')) ||
          issue.path.startsWith(`${shortcuts}/`) && ['unavailable', 'oversized'].includes(issue.kind))) throw changed()
      if (await occupied(join(root, shortcuts), `${name}.md`)) throw conflict()
      await checkNewNote(root, path)
      let receipt: string | undefined
      if (mode === 'create') {
        if (!await occupied(join(root, projects), name)) await checkNewNote(root, `${projects}/${name}/Context.md`)
        receipt = await createProject(await ensureDirectory(machine, 'Projects'), profile, name, purpose!, confirm)
      }
      if (await directory(machine.path) !== machine.id) throw changed()
      for (const key of targets) await knownNoteUri(root, `${projects}/${name}/${key}.md`)
      const text = shortcut(name)
      await exclusive(await ensureDirectory(machine, 'Coding Projects'), `${name}.md`, text)
      saved = true
      const result = await scanVault(root)
      const project = result.plannerProjects.find(item => item.name === name)
      if (result.root !== root || project?.codingPath !== path || (await readBoundedFile(root, path, 8192)).toString() !== text ||
          !targets.every(key => project.paths?.[key] === `${projects}/${name}/${key}.md`)) throw changed()
      if (mode === 'link') verifyLink(fresh, result, name)
      if (selection) {
        this.clear()
        await exclusive(profile, await this.association(result, name), JSON.stringify(selection.path))
      }
      if (receipt) guarded(profile, () => unlinkSync(join(profile.path, receipt)))
      return result
    } catch (error) {
      if (saved) throw new ProjectError('The shortcut was saved. Refresh and check the project and local folder before retrying.')
      if (error instanceof ProjectError) throw error
      throw new ProjectError('Could not finish the project. Refresh and check both Machine folders. Retry an interrupted creation with the same name and purpose.')
    }
  }
}
