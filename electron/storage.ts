import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, createWriteStream, type BigIntStats } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, opendir, realpath, rename, rm, statfs, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'

const sides = ['00 Human', '01 Machine'] as const
type Group = { name: string, bytes: number, files: number, markdown: number }

const markdown = new Set(['.md', '.markdown'])
// Explicit attachment formats; arbitrary configuration, databases and nested archives are not a backup input.
const attachments = new Set((
  '.base .canvas .pdf .txt .rtf .epub .csv .tsv .doc .docx .odt .xls .xlsx .ods .ppt .pptx .odp ' +
  '.avif .bmp .gif .heic .ico .jpeg .jpg .png .svg .tif .tiff .webp ' +
  '.aac .flac .m4a .mp3 .ogg .opus .wav .webm .m4v .mkv .mov .mp4 .ogv'
).split(' '))
const generated = /^(?:graphify out|graph report|cache|caches|node modules|pycache|dist|build|coverage|test results|playwright report)$/u
const sensitive = /\b(?:credentials?|secrets?|tokens?|passwords?|passphrases?|keychains?|private|confidential|sensitive|api ?keys?|access ?keys?|ssh ?keys?|recovery ?codes?|seed ?phrases?|cookies?)\b/u
const keyNames = /^(?:ssh|gnupg|gpg|id (?:rsa|dsa|ecdsa|ed25519)|authorized keys|known hosts)$/u

function normalizedName(name: string) {
  return name.normalize('NFKC').replace(/([a-z])([A-Z])/gu, '$1 $2')
    .toLowerCase().replace(/^\d+\s*[-_. ]+\s*/u, '').replace(/[._ -]+/gu, ' ').trim()
}

function excluded(name: string) {
  if (name.startsWith('.') || name.endsWith('~') || /[\\\p{Cc}]/u.test(name)) return true
  const words = normalizedName(name)
  const stem = normalizedName(name.slice(0, name.length - extname(name).length))
  return sensitive.test(words) || generated.test(words) || generated.test(stem) || keyNames.test(words) || keyNames.test(stem)
}

const identity = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino
const unchanged = (a: BigIntStats, b: BigIntStats) =>
  identity(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs

async function directory(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isDirectory() || await realpath(path) !== path) throw new Error('Expected a regular folder.')
  return info
}

type CheckedFolder = { path: string, info: BigIntStats }

async function recheck(folder: CheckedFolder) {
  if (!identity(folder.info, await directory(folder.path))) throw new Error('A backup folder moved.')
}

async function scratch(parent: CheckedFolder, prefix: string): Promise<CheckedFolder> {
  await recheck(parent)
  const path = await mkdtemp(join(parent.path, prefix))
  return { path, info: await directory(path) }
}

async function removeScratch(folder: CheckedFolder) {
  // Avoid following a replaced destination during cleanup.
  await recheck(folder).then(() => rm(folder.path, { recursive: true, force: true })).catch(() => undefined)
}

async function walk(
  root: string,
  onSkip: () => void,
  visit: (path: string, info: BigIntStats, isMarkdown: boolean) => Promise<void>,
  backup: boolean,
) {
  let remaining = 100_000
  async function scan(path: string) {
    if (!backup && remaining <= 0) { onSkip(); return }
    try {
      const before = await directory(path)
      const entries = await opendir(path)
      try {
        if (!identity(before, await directory(path))) throw new Error('Folder moved during the scan.')
        for (let entry; (entry = await entries.read());) {
          if (!backup && remaining-- <= 0) { onSkip(); break }
          if (backup && excluded(entry.name)) { onSkip(); continue }
          const child = join(path, entry.name)
          try {
            const info = await lstat(child, { bigint: true })
            if (info.isDirectory()) {
              await scan(child)
            } else {
              const extension = extname(entry.name).toLowerCase()
              const isMarkdown = markdown.has(extension)
              if (!info.isFile() || (backup && (info.nlink !== 1n || (!isMarkdown && !attachments.has(extension))))) {
                onSkip()
              } else {
                if (await realpath(child) !== child) throw new Error('File moved during the scan.')
                await visit(child, info, isMarkdown)
              }
            }
          } catch (error) {
            if (backup) throw error
            onSkip()
          }
        }
      } finally {
        await entries.close()
      }
      if (backup && !unchanged(before, await directory(path))) throw new Error('Folder changed during the backup.')
    } catch (error) {
      if (backup) throw error
      onSkip()
    }
  }
  await scan(root)
}

export async function storageReport(chosenRoot: string) {
  const root = await realpath(chosenRoot)
  await directory(root)
  let skipped = 0
  const group = (name: string): Group => ({ name, bytes: 0, files: 0, markdown: 0 })
  const primary = new Map([...sides, '.obsidian'].map(name => [name, group(name)]))
  const other = group('Other')
  // This is a logical vault footprint, not a backup estimate. Only filesystem metadata is read.
  await walk(root, () => skipped++, async (path, info, isMarkdown) => {
    const within = relative(root, path)
    const slash = within.indexOf(sep)
    const bucket = (slash < 0 ? undefined : primary.get(within.slice(0, slash))) ?? other
    bucket.bytes += Number(info.size)
    bucket.files++
    if (isMarkdown) bucket.markdown++
  }, false)
  const groups = [...primary.values(), other]
  const freeBytes = await statfs(root, { bigint: true })
    .then(info => info.bavail >= 0n && info.bsize > 0n ? Number(info.bavail * info.bsize) : null, () => null)
  return {
    groups,
    bytes: groups.reduce((total, group) => total + group.bytes, 0),
    files: groups.reduce((total, group) => total + group.files, 0),
    markdown: groups.reduce((total, group) => total + group.markdown, 0),
    skipped, freeBytes, scannedAt: new Date().toISOString(),
  }
}

function inside(root: string, target: string) {
  const path = relative(root, target)
  return !path || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`))
}

async function outsideFolder(path: string, root: string, rootInfo: BigIntStats, chosenRoot: string) {
  const candidate = resolve(path)
  const outside = () => new Error('Choose a backup destination outside the connected vault.')
  if (inside(root, candidate) || inside(resolve(chosenRoot), candidate)) throw outside()
  const destination = await realpath(candidate)
  const info = await directory(destination)
  // Comparing filesystem identities also catches aliases on case-insensitive volumes.
  for (let current = destination;; current = dirname(current)) {
    if (identity(rootInfo, await lstat(current, { bigint: true }))) throw outside()
    if (dirname(current) === current) break
  }
  return { path: destination, info }
}

async function stageFile(source: string, target: string, expected: BigIntStats) {
  const file = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const before = await file.stat({ bigint: true })
    if (!before.isFile() || !unchanged(before, expected) || await realpath(source) !== source) {
      throw new Error('A vault file changed before it could be copied.')
    }
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    if (before.size === 0n) {
      await writeFile(target, '', { flag: 'wx', mode: 0o600 })
    } else {
      const size = Number(before.size)
      if (!Number.isSafeInteger(size)) throw new Error('A vault file exceeds the supported size.')
      const stream = file.createReadStream({ autoClose: false, start: 0, end: size - 1 })
      await pipeline(stream, createWriteStream(target, { flags: 'wx', mode: 0o600 }))
      if (stream.bytesRead !== size) throw new Error('A vault file could not be read completely.')
    }
    if (!unchanged(before, await file.stat({ bigint: true })) ||
        !unchanged(before, await lstat(source, { bigint: true })) || await realpath(source) !== source) {
      throw new Error('A vault file changed while it was being copied.')
    }
  } finally {
    await file.close()
  }
}

function systemTool(tool: 'zip' | 'unzip', args: string[], cwd: string) {
  return new Promise<void>((resolve, reject) => {
    // Absolute executables, no shell, no user-supplied tool options (e.g. ZIPOPT), and no private filenames in logs.
    const child = spawn(`/usr/bin/${tool}`, args, { cwd, env: { PATH: '/usr/bin:/bin' }, stdio: 'ignore' })
    child.once('error', reject)
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`System ${tool} did not complete successfully.`)))
  })
}

export async function createBackup(chosenRoot: string, destinationFolder: string) {
  const root = await realpath(chosenRoot)
  const rootInfo = await directory(root)
  const originalRoot = { path: root, info: rootInfo }
  const destination = await outsideFolder(destinationFolder, root, rootInfo, chosenRoot)
  const local = await outsideFolder(tmpdir(), root, rootInfo, chosenRoot)
  let staging: CheckedFolder | undefined
  let working: CheckedFolder | undefined
  try {
    const staged = await scratch(local, 'talisman-vault-content-')
    staging = staged
    const contents: Group[] = []
    let excludedEntries = 0
    for (const side of sides) {
      const group: Group = { name: side, bytes: 0, files: 0, markdown: 0 }
      await mkdir(join(staged.path, side), { mode: 0o700 })
      await walk(join(root, side), () => excludedEntries++, async (source, info, isMarkdown) => {
        await stageFile(source, join(staged.path, relative(root, source)), info)
        group.bytes += Number(info.size)
        group.files++
        if (isMarkdown) group.markdown++
      }, true)
      contents.push(group)
    }
    await recheck(originalRoot)
    const checked = await outsideFolder(destinationFolder, root, rootInfo, chosenRoot)
    if (checked.path !== destination.path || !identity(checked.info, destination.info)) throw new Error('The destination moved.')
    working = await scratch(destination, '.talisman-vault-backup-')
    const archive = join(working.path, 'backup.zip')
    await recheck(staged)
    await systemTool('zip', ['-q', '-r', '-MM', '-X', archive, ...sides], staged.path)
    await recheck(working)
    const file = await open(archive, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    let verified: BigIntStats
    try {
      const info = await file.stat({ bigint: true })
      if (!info.isFile() || info.nlink !== 1n) throw new Error('Expected a regular ZIP archive.')
      await file.chmod(0o600)
      verified = await file.stat({ bigint: true })
      await systemTool('unzip', ['-tqq', archive], working.path)
      await file.sync()
    } finally {
      await file.close()
    }
    await recheck(originalRoot)
    await recheck(destination)
    await recheck(working)
    if (!unchanged(verified, await lstat(archive, { bigint: true }))) throw new Error('The verified archive changed.')
    const createdAt = new Date().toISOString()
    const path = join(destination.path, `Talisman-Vault-${createdAt.replace(/[:.]/gu, '-')}-${randomUUID()}.zip`)
    // Same filesystem: the final name becomes visible only after the complete ZIP has passed verification.
    await rename(archive, path)
    return { path, bytes: Number(verified.size), createdAt, contents, excludedEntries }
  } catch (error) {
    throw new Error('Backup failed. No new ZIP was published. Check file access and available disk space, then try again.', { cause: error })
  } finally {
    if (working) await removeScratch(working)
    if (staging) await removeScratch(staging)
  }
}
