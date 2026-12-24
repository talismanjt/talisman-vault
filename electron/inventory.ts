import { createHash } from 'node:crypto'
import { constants, type BigIntStats, type Dirent } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { join, posix, sep } from 'node:path'
import { isScalar, parseDocument } from 'yaml'
import { readingLogsFolder } from './books.js'
import type { VaultDiagnostic, VaultNote } from '../shared/contracts.js'
import { markdownProse } from '../shared/markdown.js'
import { noteTags } from './note-tags.js'
import { planningId, planningRoot, planningWorkspaces } from './planning.js'

const maxNoteBytes = 512 * 1024
const maxInventoryBytes = 96 * 1024 * 1024
const maxEntries = 100_000
const ignored = /^(?:graphify out|graph report md|templates?|automations?|agents md|node modules|pycache|cache|archives?|(?:.* )?recovery(?: archives?| journal)?|backups?)$/u
const sensitive = /\b(?:api ?keys?|access ?keys?|private ?keys?|ssh ?keys?|credentials?|secrets?|tokens?|passwords?|passphrases?|keychains?|recovery ?codes?|seed ?phrases?|cookies?)\b/u

function excluded(segment: string) {
  if (!segment || segment.startsWith('.') || /[\\:\p{Cc}\p{Bidi_Control}]/u.test(segment)) return true
  const words = segment.normalize('NFKC').replace(/([a-z])([A-Z])/gu, '$1 $2').toLowerCase()
    .replace(/^\d+\s*[-_. ]+\s*/u, '').replace(/[._ -]+/gu, ' ').trim()
  return ignored.test(words) || sensitive.test(words)
}

export function eligible(path: string) {
  if (!/^(00 Human|01 Machine)\//.test(path) || !/\.(?:md|base)$/i.test(path) || path.split('/').some(excluded)) return false
  if (!path.startsWith(`${planningRoot}/`)) return true
  const match = /^01 Machine\/Planner\/(?:Human|Machine)\/([^/]+)\.md$/.exec(path)
  return !!match && planningId.test(match[1])
}

async function checkedFile(root: string, path: string) {
  const absolute = join(root, path)
  if (!absolute.startsWith(`${root}${sep}`) || await realpath(absolute) !== absolute) throw new Error('Untrusted path')
  const info = await lstat(absolute, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n) throw new Error('Unsupported file')
  return info
}

export async function knownNoteUri(root: string, path: string) {
  if (!eligible(path) || (await checkedFile(root, path)).size > maxNoteBytes) {
    throw new Error('That note is outside the vault or moved. Refresh the vault and try again.')
  }
  return `obsidian://open?path=${encodeURIComponent(join(root, path))}`
}

function unchanged(before: BigIntStats, after: BigIntStats) {
  return before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
    before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs
}

export async function readBoundedFile(root: string, path: string, maxBytes: number, before?: BigIntStats) {
  const info = before ?? await checkedFile(root, path)
  if (info.size > maxBytes) throw new Error('File exceeds size limit')
  const file = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!unchanged(info, await file.stat({ bigint: true }))) throw new Error('File moved')
    const bytes = Buffer.allocUnsafe(Number(info.size))
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw new Error('Incomplete file')
      offset += bytesRead
    }
    if (!unchanged(info, await checkedFile(root, path))) throw new Error('File changed')
    return bytes
  } finally {
    await file.close()
  }
}

/** Writes must check fresh bytes, never the read cache. Recovery has its own private reader. */
export async function readPlanningFile(root: string, path: string) {
  if (!path.startsWith(`${planningRoot}/`) || !eligible(path)) return null
  try {
    return (await readBoundedFile(root, path, maxNoteBytes)).toString('utf8')
  } catch {
    return null
  }
}

export interface IndexedNote {
  graphChecksum?: string
  taskRevision?: string
  record: VaultNote
  properties: Record<string, unknown>
  invalid: boolean
  plannerText?: string
}

function parseNote(path: string, text: string): IndexedNote {
  const base = /\.base$/i.test(path)
  let properties: Record<string, unknown> = {}
  let body = text.trim()
  let invalid = false
  if (!base && /^---[ \t]*\r?\n/.test(text)) {
    const header = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$(?:\n|$)/m.exec(text)
    invalid = true
    if (header) {
      body = text.slice(header[0].length).trim()
      try {
        const document = parseDocument(header[1], { schema: 'core' })
        const data: unknown = document.errors.length ? null : document.toJS({ maxAliasCount: 0 })
        if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
          properties = data as Record<string, unknown>
          if (path.startsWith(`${readingLogsFolder}/`) && typeof properties.pages === 'number') {
            // A page label such as 007 is a locator. Keep its written form.
            const pages = document.get('pages', true)
            if (isScalar(pages) && pages.source) properties.pages = pages.source
          }
          invalid = false
        } else if (document.contents === null && !document.errors.length) invalid = false
      } catch {
        // Invalid frontmatter must not hide the readable document.
      }
    }
  }
  const plannerText = path.startsWith(`${planningRoot}/`) ? text : undefined
  const heading = plannerText && typeof properties.title === 'string' ? properties.title : /^# (.+)$/m.exec(body)?.[1].trim()
  const title = !base && heading ? heading : posix.basename(path, posix.extname(path))
  const tags = base ? [] : noteTags(body, properties.tags)
  const visible: NonNullable<VaultNote['properties']> = {}
  for (const key of ['category', 'genre', 'status', 'author', 'rating', 'kind', 'priority', 'due', 'estimated_cost',
    'pages', 'project', 'updated', 'horizon', 'scheduledDay', 'scheduledTime', 'timeZone', 'estimateMinutes', 'goalDate', 'aliases', 'tags']) {
    const value = properties[key]
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
      || (Array.isArray(value) && value.every(item => typeof item === 'string'))) visible[key] = value
  }
  if (properties.kind === 'task' && path.startsWith('01 Machine/Projects/')) {
    for (const key of ['agent', 'responsible_agent', 'responsible_role']) {
      const role = properties[key]
      if (typeof role === 'string' && role.length <= 160) visible[key] = role
    }
  }
  const aliases = typeof visible.aliases === 'string' ? [visible.aliases] : Array.isArray(visible.aliases) ? visible.aliases : []
  const record = { path, title, body, ...(tags.length ? { tags } : {}), ...(aliases.length ? { aliases } : {}),
    ...(Object.keys(visible).length ? { properties: visible } : {}) }
  return { record, properties, invalid, plannerText }
}

type Cached = { info: BigIntStats; note: IndexedNote }
// One previous bounded generation only. Never reuse an entry across vaults.
let previous: { root: string; files: Map<string, Cached> } | undefined

// Only explicit note paths are unambiguous here. Do not treat shorthand, tags
// or unsupported attachments as missing files, or echo untrusted link text.
function checkReferences(documents: Map<string, IndexedNote>, diagnostics: VaultDiagnostic[]) {
  for (const [path, { record }] of documents) {
    if (!path.endsWith('.md') || !/\[\[(?:00 Human|01 Machine)\//.test(record.body) ||
        /^01 Machine\/Projects\/[^/]+\/Tasks\.md$/.test(path)) continue
    let missing = 0
    const prose = markdownProse(record.body).replace(/`[^`\n]*`/g, '')
    for (const match of prose.matchAll(/(?<!\\)\[\[((?:00 Human|01 Machine)\/[^[\]|\n]+)(?:\|[^[\]\n]*)?\]\]/g)) {
      const target = match[1].trim()
      const exact = /\.(?:md|base)$/i.test(target) ? target : `${target}.md`
      if (documents.has(exact)) continue
      const file = target.split('#')[0].trim()
      const extension = posix.extname(file)
      if (extension && !/^\.(?:md|base)$/i.test(extension)) continue
      if (!documents.has(extension ? file : `${file}.md`)) missing++
    }
    if (missing) diagnostics.push({ kind: 'unresolved', path, reason: `${missing} explicit note ${missing === 1 ? 'link has' : 'links have'} no available target.` })
  }
}

export async function buildInventory(root: string, projectsOnly = false) {
  const cache = previous?.root === root ? previous.files : undefined
  const files = new Map<string, Cached>()
  const documents = new Map<string, IndexedNote>()
  const folders = new Map<string, Dirent[]>()
  const diagnostics: VaultDiagnostic[] = []
  let remaining = maxEntries
  let bytes = 0
  let limited = false

  async function index(path: string) {
    try {
      const info = await checkedFile(root, path)
      if (info.size > maxNoteBytes) {
        diagnostics.push({ path, kind: 'oversized', reason: 'Document exceeds the 512 KiB reading limit.' })
        return
      }
      if (bytes + Number(info.size) > maxInventoryBytes) {
        diagnostics.push({ path, kind: 'limit', reason: 'Document skipped at the 96 MiB vault reading limit.' })
        return
      }
      const old = cache?.get(path)
      let note: IndexedNote
      if (old && unchanged(old.info, info)) note = old.note
      else {
        const data = await readBoundedFile(root, path, maxNoteBytes, info)
        note = parseNote(path, new TextDecoder('utf-8', { fatal: true, ignoreBOM: path.startsWith(`${planningRoot}/`) }).decode(data))
        // Match Graphify's file-change checksum over original bytes, including frontmatter and BOM.
        if (/^01 Machine\/Projects\/[^/]+\/.*\.md$/i.test(path)) {
          note.graphChecksum = createHash('md5').update(data).digest('hex')
          if (/^01 Machine\/Projects\/[^/]+\/Tasks(?:\/.+)?\.md$/.test(path)) {
            note.taskRevision = createHash('sha256').update(data).digest('hex')
          }
        }
      }
      bytes += Number(info.size)
      files.set(path, { info, note })
      documents.set(path, note)
      if (note.invalid) diagnostics.push({ path, kind: 'invalid-metadata', reason: 'Invalid frontmatter. The document is still readable.' })
    } catch {
      diagnostics.push({ path, kind: 'unavailable', reason: 'File changed, is unreadable or has not downloaded. Check its local copy and retry.' })
    }
  }

  async function walk(path: string, depth: number) {
    if (limited) return
    if (depth > 64) {
      diagnostics.push({ path, kind: 'limit', reason: 'Folder exceeds the 64-level scan limit.' })
      return
    }
    const children: Dirent[] = []
    const absolute = join(root, path)
    try {
      if (await realpath(absolute) !== absolute) throw new Error('Untrusted directory')
      const directory = await opendir(absolute)
      for await (const entry of directory) {
        if (--remaining < 0) {
          diagnostics.push({ path, kind: 'limit', reason: 'Vault scan stopped at 100,000 entries. Results are incomplete.' })
          limited = true
          break
        }
        const placeholder = /^\.(.+\.(?:md|base))\.icloud$/i.exec(entry.name)
        if (placeholder && eligible(`${path}/${placeholder[1]}`)) {
          diagnostics.push({ path: `${path}/${placeholder[1]}`, kind: 'unavailable', reason: 'Download this file from iCloud and retry.' })
        }
        if (excluded(entry.name) || entry.isSymbolicLink()) continue
        if (`${path}/${entry.name}` === planningRoot) continue
        if (entry.isDirectory() && !path.startsWith(`${planningRoot}/`)) children.push(entry)
        else if (entry.isFile() && eligible(`${path}/${entry.name}`)) children.push(entry)
      }
      if (await realpath(absolute) !== absolute) throw new Error('Directory moved')
    } catch {
      diagnostics.push({ path, kind: 'unavailable', reason: 'Folder could not be read. Check its local copy and retry.' })
      return
    }
    children.sort((a, b) => a.name.localeCompare(b.name))
    folders.set(path, children)
    for (const entry of children) {
      const child = `${path}/${entry.name}`
      if (entry.isDirectory()) await walk(child, depth + 1)
      else await index(child)
    }
  }

  // Index both active card directories before spending the shared budget on
  // unrelated notes. Neither directory is required on a new installation.
  if (!projectsOnly) {
    for (const workspace of planningWorkspaces) {
      const path = `${planningRoot}/${workspace}`
      try {
        await lstat(join(root, path))
        await walk(path, 2)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          diagnostics.push({ path, kind: 'unavailable', reason: 'Check the Planner folder and retry.' })
        }
      }
    }
  }
  for (const side of projectsOnly ? ['01 Machine/Projects', '01 Machine/Coding Projects'] : ['00 Human', '01 Machine']) await walk(side, 0)
  if (!projectsOnly) {
    checkReferences(documents, diagnostics)
    previous = { root, files }
  }
  return {
    documents, diagnostics,
    entries: async (path: string) => [...(folders.get(path) ?? [])],
    note: async (path: string) => documents.get(path) ?? null,
  }
}
