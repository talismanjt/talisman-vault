import type { VaultNote } from '../../../shared/contracts.js'
import { markdownProse } from '../../../shared/markdown.js'

const sources = '00 Human/2 - Source Material'
export const collections = [
  ['Books', 'Book', 'Book', `${sources}/Books`],
  ['Articles', 'Article', 'Article Note', `${sources}/Articles`],
  ['Papers', 'Paper', 'Research Paper', `${sources}/Papers`],
  ['Movies', 'Movie', 'Movie Review', `${sources}/Movies`],
  ['Series', 'Series', 'Series Review', `${sources}/Series`],
  ['Videos', 'Video', 'Video Note', `${sources}/Videos`],
  ['Scanned Notes', 'Scanned note', 'Scanned Note', `${sources}/Scanned Notes`],
  ['Main Notes', 'Main note', 'Full Note', '00 Human/6 - Main Notes'],
] as const

type NoteType = typeof collections[number][1] | 'Base' | 'Reading log' | 'Note'

export function noteType(path: string): NoteType {
  if (/\.base$/i.test(path)) return 'Base'
  if (path.startsWith(`${sources}/Books/Reading Logs/`)) return 'Reading log'
  return collections.find(([, , , folder]) => path.startsWith(`${folder}/`))?.[1] ?? 'Note'
}

const fields: Record<NoteType, string[]> = {
  Book: ['Author', 'Genre', 'Pages', 'Rating'],
  Article: ['Author', 'Publication', 'Source', 'Category'],
  Paper: ['Authors', 'Author', 'Journal', 'Year', 'Category'],
  Movie: ['Director', 'Year', 'Genre', 'Rating'],
  Series: ['Creator', 'Seasons', 'Genre', 'Rating'],
  Video: ['Creator', 'Channel', 'Duration', 'Category'],
  'Scanned note': ['Source', 'Date', 'Pages', 'Category'],
  'Main note': ['Category', 'Kind', 'Project'],
  'Reading log': ['Book', 'Date', 'Pages'],
  Note: ['Project', 'Kind', 'Priority', 'Due'],
  Base: [],
}

export const normalize = (value: string) => value.normalize('NFC').trim().toLowerCase()
const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
const plain = (value: string) => value.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
  (_, target: string, alias?: string) => alias ?? target.split('/').at(-1) ?? '').trim()

// The inventory exposes a limited property set. Some templates instead put
// credit lines in the body (e.g. **Author:**); never load another document.
function describe(note: VaultNote, type: NoteType) {
  const lines = markdownProse(note.body.slice(0, 2048)).split(/\r?\n/)
  const labels = new Map<string, string>()
  const excerpt = lines.filter(line => {
    const match = /^\s*(?:\*\*)?([a-z ]{2,24}):(?:\*\*)?\s*(.+)$/i.exec(line)
    if (!match) return !/^#\s/.test(line)
    const key = normalize(match[1])
    if (!labels.has(key)) labels.set(key, match[2])
    return key !== 'tags' && key !== 'status' && !fields[type].some(name => normalize(name) === key)
  }).join(' ').trim().slice(0, 240)
  function values(key: string) {
    const raw = note.properties?.[key] ?? labels.get(key)
    return (Array.isArray(raw) ? raw : [String(raw ?? '')]).map(value => plain(value.slice(0, 200))).filter(Boolean)
  }
  const details = fields[type].flatMap(label => {
    const text = values(normalize(label)).join(', ')
    return text ? [`${label}: ${text}`] : []
  })
  const tags = note.tags ?? []
  const topics = [...tags, ...values('category'), ...values('genre')]
  if (tags.length) details.push(`Tags: ${tags.join(', ')}`)
  return { topics, tags, status: values('status'), details, excerpt: plain(excerpt) }
}

export function indexNotes(notes: VaultNote[]) {
  const folders = new Set<string>()
  const types = new Set<string>()
  const topic = new Map<string, string>()
  const tag = new Map<string, string>()
  const status = new Map<string, string>()
  function register(choices: Map<string, string>, values: string[]) {
    return values.map(value => {
      const key = normalize(value)
      if (key && !choices.has(key)) choices.set(key, value)
      return key
    })
  }
  const rows = notes.map(note => {
    const type = noteType(note.path)
    types.add(type)
    const segments = note.path.split('/').slice(1, -1)
    for (let i = 1; i <= segments.length; i++) folders.add(segments.slice(0, i).join('/'))
    const meta = describe(note, type)
    const text = normalize([note.title, note.path, type, ...note.aliases ?? [], ...meta.topics, ...meta.status, ...meta.details].join(' '))
    return {
      note, type, text, folder: segments.join('/'), excerpt: meta.excerpt, details: meta.details.join(' · '),
      topic: register(topic, meta.topics), tag: register(tag, meta.tags), status: register(status, meta.status),
      statusLabel: meta.status.join(', '),
    }
  })
  return {
    rows, paths: new Set(notes.map(note => note.path)),
    folder: [...folders].sort(compare), type: [...types].sort(compare), topic: [...topic.values()].sort(compare),
    tag: [...tag.values()].sort(compare), status: [...status.values()].sort(compare),
  }
}

export type CatalogRow = ReturnType<typeof indexNotes>['rows'][number]
export const facets = ['folder', 'type', 'topic', 'tag', 'status'] as const
export const sorts = ['Title A–Z', 'Title Z–A', 'Folder', 'Type']
export const defaults = { query: '', folder: '', type: '', topic: '', tag: '', status: '', scope: 'All notes', sort: sorts[0] }
export type Filters = typeof defaults

export function filterRows(rows: CatalogRow[], filters: Filters, bookmarks: Set<string>, recent: string[]) {
  const { query, folder, type, scope, sort } = filters
  const terms = normalize(query).split(/\s+/)
  const topic = normalize(filters.topic), tag = normalize(filters.tag), status = normalize(filters.status)
  const order = new Map(recent.map((path, i) => [path, i]))
  return rows.filter(row => (scope !== 'Bookmarks' || bookmarks.has(row.note.path))
    && (scope !== 'Recents' || order.has(row.note.path))
    && (!folder || row.folder === folder || row.folder.startsWith(`${folder}/`))
    && (!type || type === row.type) && (!topic || row.topic.includes(topic))
    && (!tag || row.tag.includes(tag)) && (!status || row.status.includes(status))
    && terms.every(term => row.text.includes(term)))
    .sort((a, b) => scope === 'Recents' ? order.get(a.note.path)! - order.get(b.note.path)!
      : (sort === 'Folder' ? compare(a.folder, b.folder) : sort === 'Type' ? compare(a.type, b.type) : 0)
        || compare(a.note.title, b.note.title) * (sort === 'Title Z–A' ? -1 : 1) || compare(a.note.path, b.note.path))
}
