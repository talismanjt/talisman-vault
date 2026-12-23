import { posix } from 'node:path'
import { bookStatuses, type BookRecord, type ReadingLog, type VaultNote } from '../shared/contracts.js'
import { createLinkResolver, linkedTargets } from '../shared/graph.js'

export const booksFolder = '00 Human/2 - Source Material/Books'
export const readingLogsFolder = `${booksFolder}/Reading Logs`

export interface BookSource {
  path: string
  title: string
  body: string
  properties: Record<string, unknown>
  tags: string[]
}

export function bookStatus(value: unknown): BookRecord['status'] {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return bookStatuses.find(status => status.toLowerCase() === text) ?? 'Unknown'
}

function plainLinks(value: string) {
  return value
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias ?? posix.basename(target.trim()))
    .replace(/[*_`]/g, '')
    .trim()
}

export function bookAuthor(body: string) {
  const line = /^[ \t]*\*\*Author:\*\*[ \t]*(.*)$/im.exec(body)?.[1] ?? ''
  return plainLinks(line).slice(0, 200)
}

export function bookGenre(value: unknown) {
  return typeof value === 'string' ? plainLinks(value).slice(0, 120) : ''
}

export function bookTitle(title: string) {
  return title.replace(/^\d+\s*[-\u2013]\s*/u, '').trim() || title
}

export function sortBooks(books: readonly BookRecord[]) {
  const order = new Map(bookStatuses.map((status, index) => [status, index]))
  return [...books].sort((left, right) =>
    (order.get(left.status) ?? 9) - (order.get(right.status) ?? 9)
    || left.title.localeCompare(right.title) || left.path.localeCompare(right.path))
}

export function readBooks(sources: readonly BookSource[]): BookRecord[] {
  return sortBooks(sources.flatMap((source) => {
    if (!source.path.startsWith(`${booksFolder}/`) || source.path.startsWith(`${readingLogsFolder}/`)) return []
    const genre = bookGenre(source.properties.genre)
    return [{
      path: source.path,
      title: bookTitle(source.title),
      author: bookAuthor(source.body),
      status: bookStatus(source.properties.status),
      ...(genre ? { genre } : {}),
      topics: source.tags,
    }]
  }))
}

function logFields({ date, pages }: BookSource['properties']) {
  const fields: Pick<ReadingLog, 'date' | 'pages'> = {}
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const day = new Date(`${date}T00:00:00Z`)
    if (Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === date) fields.date = date
  }
  if (typeof pages === 'string' && pages.trim()) fields.pages = pages.trim()
  if (typeof pages === 'number' && Number.isFinite(pages)) fields.pages = String(pages)
  return fields
}

const folderKey = (name: string) => name.normalize('NFC').toLowerCase()
const compareNumbers = new Intl.Collator('en', { numeric: true }).compare
const logNumber = (path: string) => /^\d+/.exec(posix.basename(path))?.[0] ?? ''

/** The scan supplies one source per indexed path, including the raw log frontmatter. */
export function readReadingLogs(sources: readonly BookSource[], books: readonly BookRecord[], indexed: Iterable<VaultNote>): ReadingLog[] {
  const logs = sources.filter(source => source.path.startsWith(`${readingLogsFolder}/`))
  if (!logs.length) return []
  const resolve = createLinkResolver(indexed)
  const bookPaths = new Set(books.map(book => book.path))
  const folders = new Map<string, string | null>()
  for (const path of bookPaths) {
    // Daily Reading uses the filename, not the heading or the shelf's display title.
    const key = folderKey(posix.basename(path, posix.extname(path)).replace(/^\d{3,} - /, ''))
    folders.set(key, folders.has(key) ? null : path)
  }

  function association({ path, body }: BookSource): Pick<ReadingLog, 'match' | 'bookPath'> {
    // The opening [[book|title]] · day · time owns the session, even if broken.
    // Later reflections can legitimately mention other books.
    const text = body.trimStart()
    const opening = /^\[\[[^\r\n[\]|]+(?:\|[^\r\n[\]]*)?\]\](?!\])/.exec(text)
    if (text.startsWith('[[') && !opening) return { match: 'unresolved' }
    const header = opening && /^[ \t]*(?:·|\r?\n|$)/.test(text.slice(opening[0].length))
    const targets = linkedTargets(header ? opening[0] : body)
    if (!targets.length && !opening) {
      const folder = posix.dirname(path).slice(readingLogsFolder.length + 1)
      const bookPath = folders.get(folderKey(folder))
      if (bookPath === null) return { match: 'ambiguous' }
      if (bookPath) return { match: 'folder', bookPath }
    }

    let bookPath: string | undefined
    let missing = false
    for (const target of targets) {
      const result = resolve(path, target)
      if (result.status === 'ambiguous') return { match: 'ambiguous' }
      if (result.status !== 'resolved') {
        missing = true
        continue
      }
      if (!bookPaths.has(result.path)) {
        if (opening && target === targets[0]) return { match: 'unresolved' }
        continue
      }
      if (bookPath && bookPath !== result.path) return { match: 'ambiguous' }
      bookPath = result.path
    }
    return bookPath && !missing ? { match: 'link', bookPath } : { match: 'unresolved' }
  }

  return logs.map(log => ({ path: log.path, ...logFields(log.properties), ...association(log) }))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')
      || compareNumbers(logNumber(b.path), logNumber(a.path)) || a.path.localeCompare(b.path))
}
