import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, createWriteStream, type BigIntStats } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, opendir, realpath, rename, rm, statfs, writeFile, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { crc32 } from 'node:zlib'
import type { BackupResult, RecoveryResult } from '../shared/contracts.js'

const sides = ['00 Human', '01 Machine'] as const
type Group = { name: string, bytes: number, files: number, markdown: number }

class RecoveryError extends Error {}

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

interface ZipEntry {
  name: string
  directory: boolean
  bytes: number
  crc: number
  method: number
}

const backupName = /^Talisman-Vault-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.zip$/
const invalidArchive = () => new RecoveryError('This file is not a complete Talisman Vault backup. Choose the ZIP recorded as the last backup.')
const maxRecoveryBytes = 64 * 1024 ** 3

function archivePath(name: string) {
  // Reject traversal, absolute paths, separators that differ by platform, and names a filesystem cannot round-trip.
  const clean = name.endsWith('/') ? name.slice(0, -1) : name
  if (!clean || clean.startsWith('/') || /[\\\p{Cc}]/u.test(clean)) return null
  const segments = clean.split('/')
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) return null
  if (segments[0] !== '00 Human' && segments[0] !== '01 Machine') return null
  return { clean, segments }
}

async function zipEntries(file: FileHandle, length: number) {
  if (length < 22) throw invalidArchive()
  const tail = Buffer.alloc(Math.min(length, 22 + 0xffff))
  await file.read(tail, 0, tail.length, length - tail.length)
  let eocd = -1
  for (let at = tail.length - 22; at >= 0; at--) {
    if (tail.readUInt32LE(at) === 0x06054b50) { eocd = at; break }
  }
  if (eocd < 0) throw invalidArchive()
  const disk = tail.readUInt16LE(eocd + 4)
  const directoryDisk = tail.readUInt16LE(eocd + 6)
  const diskEntries = tail.readUInt16LE(eocd + 8)
  const total = tail.readUInt16LE(eocd + 10)
  const directoryBytes = tail.readUInt32LE(eocd + 12)
  const directoryAt = tail.readUInt32LE(eocd + 16)
  if (disk !== 0 || directoryDisk !== 0 || diskEntries !== total) throw new RecoveryError('Multi-part backups are not supported.')
  if (total === 0xffff || directoryBytes === 0xffffffff || directoryAt === 0xffffffff) {
    throw new RecoveryError('This backup uses ZIP64 and is too large to recover here. Expand it manually.')
  }
  if (!total || total > 100_000) throw invalidArchive()
  const directoryEnd = directoryAt + directoryBytes
  if (directoryEnd > length - tail.length + eocd) throw invalidArchive()
  const directory = Buffer.alloc(directoryBytes)
  await file.read(directory, 0, directory.length, directoryAt)
  const entries: ZipEntry[] = []
  const seen = new Set<string>()
  const localOffsets = new Set<number>()
  let totalBytes = 0
  for (let index = 0, at = 0; index < total; index++) {
    if (at + 46 > directory.length || directory.readUInt32LE(at) !== 0x02014b50) throw invalidArchive()
    const host = directory.readUInt16LE(at + 4) >> 8
    const flags = directory.readUInt16LE(at + 8)
    const method = directory.readUInt16LE(at + 10)
    const crc = directory.readUInt32LE(at + 16)
    const compressedBytes = directory.readUInt32LE(at + 20)
    const bytes = directory.readUInt32LE(at + 24)
    const nameBytes = directory.readUInt16LE(at + 28)
    const extraBytes = directory.readUInt16LE(at + 30)
    const commentBytes = directory.readUInt16LE(at + 32)
    const startDisk = directory.readUInt16LE(at + 34)
    const attributes = directory.readUInt32LE(at + 38)
    const localAt = directory.readUInt32LE(at + 42)
    if (host !== 3 || flags & 1 || startDisk !== 0 || (method !== 0 && method !== 8)
      || compressedBytes === 0xffffffff || bytes === 0xffffffff || localAt === 0xffffffff) throw invalidArchive()
    if (at + 46 + nameBytes + extraBytes + commentBytes > directory.length) throw invalidArchive()
    const rawName = directory.subarray(at + 46, at + 46 + nameBytes)
    let name: string
    try {
      name = new TextDecoder('utf-8', { fatal: true }).decode(rawName)
    } catch {
      throw new RecoveryError('A backup filename is not valid UTF-8. Expand this archive manually instead.')
    }
    const checked = archivePath(name)
    if (!checked) throw invalidArchive()
    const mode = attributes >>> 16
    const kind = mode & 0o170000
    if (kind !== 0o040000 && kind !== 0o100000) throw invalidArchive()
    const directoryEntry = kind === 0o040000
    if (directoryEntry !== name.endsWith('/') || (directoryEntry && (bytes !== 0 || compressedBytes !== 0))) throw invalidArchive()
    const key = checked.clean.normalize('NFC').toLowerCase()
    if (seen.has(key)) throw invalidArchive()
    seen.add(key)
    if (localOffsets.has(localAt)) throw invalidArchive()
    localOffsets.add(localAt)
    // The extractor follows local headers, so they must name exactly what the validated directory entry names.
    const local = Buffer.alloc(30)
    await file.read(local, 0, 30, localAt)
    if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(6) & 1
      || local.readUInt16LE(8) !== method || local.readUInt16LE(26) !== nameBytes) throw invalidArchive()
    const localName = Buffer.alloc(nameBytes)
    await file.read(localName, 0, nameBytes, localAt + 30)
    if (!localName.equals(rawName)) throw invalidArchive()
    const dataAt = localAt + 30 + nameBytes + local.readUInt16LE(28)
    if (dataAt + compressedBytes > directoryAt) throw invalidArchive()
    totalBytes += bytes
    if (totalBytes > maxRecoveryBytes) throw new RecoveryError('This backup is too large to recover safely.')
    entries.push({ name: checked.clean, directory: directoryEntry, bytes, crc, method })
    at += 46 + nameBytes + extraBytes + commentBytes
  }
  if (!sides.every(side => entries.some(entry => entry.directory && entry.name === side))) throw invalidArchive()
  return entries
}

async function checksum(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat({ bigint: true })
    if (!info.isFile()) throw invalidArchive()
    const buffer = Buffer.alloc(1024 * 1024)
    let crc = 0
    let total = 0n
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null)
      if (!bytesRead) break
      crc = crc32(buffer.subarray(0, bytesRead), crc)
      total += BigInt(bytesRead)
    }
    if (total !== info.size) throw invalidArchive()
    return { crc: crc >>> 0, bytes: total }
  } finally {
    await file.close()
  }
}

export async function recoverBackup(chosenRoot: string, record: BackupResult, destinationFolder: string): Promise<RecoveryResult> {
  const root = await realpath(chosenRoot)
  const rootInfo = await directory(root)
  const destination = await outsideFolder(destinationFolder, root, rootInfo, chosenRoot)
  if (!record || typeof record.path !== 'string' || !backupName.test(basename(record.path))
    || !Number.isSafeInteger(record.bytes) || record.bytes <= 0) {
    throw new RecoveryError('The recorded backup is not available. Create a new backup first.')
  }
  let working: CheckedFolder | undefined
  try {
    const archive = await realpath(record.path)
    const file = await open(archive, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const before = await file.stat({ bigint: true })
      if (!before.isFile() || before.nlink !== 1n || before.size !== BigInt(record.bytes)) {
        throw new RecoveryError('The recorded backup changed or is unavailable. Create a new backup first.')
      }
      const entries = await zipEntries(file, Number(before.size))
      const needed = entries.reduce((sum, entry) => sum + entry.bytes, 0)
      const free = await statfs(destination.path, { bigint: true })
        .then(info => info.bavail >= 0n && info.bsize > 0n ? info.bavail * info.bsize : null, () => null)
      if (free === null || free < BigInt(needed)) throw new RecoveryError('There is not enough free space at the recovery destination.')
      working = await scratch(destination, '.talisman-vault-recovery-')
      await systemTool('unzip', ['-qq', '-o', archive, '-d', working.path], working.path)

      // Verify the extracted tree against the validated directory instead of trusting the extractor.
      const expected = new Map(entries.filter(entry => !entry.directory).map(entry => [entry.name.normalize('NFC'), entry]))
      const allowedDirs = new Set<string>()
      for (const entry of entries) {
        const parts = entry.name.split('/')
        for (let index = 1; index < (entry.directory ? parts.length : parts.length - 1); index++) allowedDirs.add(parts.slice(0, index + 1).join('/').normalize('NFC'))
        if (entry.directory) allowedDirs.add(entry.name.normalize('NFC'))
      }
      const found = new Set<string>()
      let files = 0
      const groups = new Map<string, Group>(sides.map(side => [side, { name: side, bytes: 0, files: 0, markdown: 0 }]))
      async function inspect(path: string, relativePath: string) {
        const name = relativePath.normalize('NFC')
        const info = await lstat(path, { bigint: true })
        if (info.isDirectory()) {
          if (relativePath && !allowedDirs.has(name)) throw invalidArchive()
          for await (const entry of await opendir(path)) {
            await inspect(join(path, entry.name), relativePath ? `${relativePath}/${entry.name}` : entry.name)
          }
          return
        }
        const entry = expected.get(name)
        if (!entry || !info.isFile() || info.nlink !== 1n || BigInt(entry.bytes) !== info.size || found.has(name)) {
          throw invalidArchive()
        }
        const sum = await checksum(path)
        if (sum.bytes !== BigInt(entry.bytes) || sum.crc !== entry.crc) throw invalidArchive()
        found.add(name)
        files++
        const group = groups.get(entry.name.split('/')[0])
        if (group) {
          group.bytes += entry.bytes
          group.files++
          if (markdown.has(extname(entry.name).toLowerCase())) group.markdown++
        }
      }
      await inspect(working.path, '')
      if (files !== expected.size) throw invalidArchive()
      if (!unchanged(before, await file.stat({ bigint: true }))) throw new RecoveryError('The backup changed during recovery. Nothing was kept.')

      await recheck(destination)
      await recheck(working)
      const final = await mkdtemp(join(destination.path, 'Talisman Vault recovery '))
      try {
        await rename(working.path, final)
        working = undefined
      } catch (error) {
        // Non-recursive: only the empty folder created above can be removed.
        await rm(final, { force: true }).catch(() => undefined)
        throw error
      }
      return {
        path: final,
        archive,
        bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
        files,
        markdown: [...groups.values()].reduce((sum, group) => sum + group.markdown, 0),
        contents: [...groups.values()],
        recoveredAt: new Date().toISOString(),
      }
    } finally {
      await file.close()
    }
  } catch (error) {
    if (error instanceof RecoveryError) throw error
    throw new RecoveryError('Recovery failed. No complete folder was kept. Check file access and free space, then try again.', { cause: error })
  } finally {
    if (working) await removeScratch(working)
  }
}
