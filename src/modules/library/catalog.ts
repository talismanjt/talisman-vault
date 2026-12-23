import type { VaultNote } from '../../../shared/contracts.js'
import { markdownProse } from '../../../shared/markdown.js'

const sources = '00 Human/2 - Source Material'
export const sourceCollections = [
  ['Books', 'Book', 'Book', `${sources}/Books`],
  ['Articles', 'Article', 'Article Note', `${sources}/Articles`],
  ['Papers', 'Paper', 'Research Paper', `${sources}/Papers`],
  ['Movies', 'Movie', 'Movie Review', `${sources}/Movies`],
  ['Series', 'Series', 'Series Review', `${sources}/Series`],
  ['Videos', 'Video', 'Video Note', `${sources}/Videos`],
  ['Scanned Notes', 'Scanned note', 'Scanned Note', `${sources}/Scanned Notes`],
] as const
export const collections = [
  ...sourceCollections,
  ['Main Notes', 'Main note', 'Full Note', '00 Human/6 - Main Notes'],
] as const

type NoteType = typeof collections[number][1] | 'Base' | 'Reading log' | 'Rough note' | 'Note'
const sourceTypes = new Set<string>(sourceCollections.map(([, type]) => type))

export function noteType(path: string): NoteType {
  if (/\.base$/i.test(path)) return 'Base'
  if (path.startsWith(`${sources}/Books/Reading Logs/`)) return 'Reading log'
  if (/^00 Human\/1 -\s+Rough Notes\//.test(path)) return 'Rough note'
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
  'Rough note': ['Category', 'Project', 'Kind', 'Priority', 'Due'],
  'Reading log': ['Book', 'Date', 'Pages'],
  Note: ['Project', 'Kind', 'Priority', 'Due'],
  Base: [],
}

export const normalize = (value: string) => value.normalize('NFC').trim().toLowerCase()
const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
const plain = (value: string) => value.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
  (_, target: string, alias?: string) => alias ?? target.split('/').at(-1) ?? '').trim()

// Plain text only: avoid promoting template headings, embeds, links or
// formatting marks to the first line of a Human result.
function summary(text: string) {
  const clean = plain(text.replace(/!\[\[.*?\]\]|!\[[^\]]*\]\([^)]*\)/g, ''))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>|https?:\/\/\S+|[*`]|~~|==/g, '')
    .replace(/(?<!\w)_+|_+(?!\w)/g, '')
    .replace(/\s+/g, ' ').trim()
  return clean.length > 140 ? `${clean.slice(0, 139).trimEnd()}…` : clean
}

// The inventory exposes a limited property set. Some templates instead put
// credit lines in the body (e.g. **Author:**); never load another document.
function describe(note: VaultNote, type: NoteType) {
  const human = note.path.startsWith('00 Human/')
  const lines = markdownProse(note.body.slice(0, 2048)).split(/\r?\n/)
  const labels = new Map<string, string>()
  const excerpt = lines.flatMap(line => {
    const match = /^\s*(?:\*\*)?([a-z ]{2,24}):(?:\*\*)?\s*(.+)$/i.exec(line)
    if (!match) {
      if (!human) return /^#\s/.test(line) ? [] : [line]
      if (/^\s*(?:#{1,6}\s|>\s*\[!|\||[-*_]{3,}\s*$)/.test(line)) return []
      return [line.replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?)?/, '')]
    }
    const key = normalize(match[1])
    if (!labels.has(key)) labels.set(key, match[2])
    if (human && (/^\s*\*\*/.test(line) || key.endsWith('link') || key === 'url')) return []
    return key === 'tags' || key === 'status' || fields[type].some(name => normalize(name) === key) ? [] : [line]
  }).join(' ').trim()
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
  const status = values('status')
  const detail = details[0]?.replace(/^(?:Author|Authors|Creator|Director|Channel|Category|Year): /, '') ?? status[0] ?? tags[0]
  if (tags.length) details.push(`Tags: ${tags.join(', ')}`)
  return { topics, tags, status, details, detail,
    excerpt: !human ? plain(excerpt.slice(0, 240)) : type === 'Base' ? '' : summary(excerpt) }
}

export function indexNotes(notes: VaultNote[]) {
  const folders = new Set<string>()
  const types = new Set<string>()
  const topic = new Map<string, string>()
  const tag = new Map<string, string>()
  const status = new Map<string, string>()
  const titles = new Map<string, number>()
  const counts = new Map<string, number>()
  let sourceCount = 0, personalCount = 0
  function register(choices: Map<string, string>, values: string[]) {
    return values.map(value => {
      const key = normalize(value)
      if (key && !choices.has(key)) choices.set(key, value)
      return key
    })
  }
  const rows = notes.map(note => {
    const type = noteType(note.path)
    const title = type === 'Book' ? note.title.replace(/^\d+\s*[-–]\s*/, '').trim() || note.title : note.title
    const titleKey = normalize(title)
    titles.set(titleKey, (titles.get(titleKey) ?? 0) + 1)
    const source = sourceTypes.has(type)
    const personal = type === 'Rough note' || type === 'Main note'
    if (source) sourceCount++
    if (personal) personalCount++
    counts.set(type, (counts.get(type) ?? 0) + 1)
    types.add(type)
    // Rough notes were part of the generic Note filter in saved v1 searches.
    if (type === 'Rough note') types.add('Note')
    const segments = note.path.split('/').slice(1, -1)
    for (let i = 1; i <= segments.length; i++) folders.add(segments.slice(0, i).join('/'))
    const meta = describe(note, type)
    const text = normalize([note.title, note.path, type, ...note.aliases ?? [], ...meta.topics, ...meta.status, ...meta.details,
      note.path.startsWith('00 Human/') ? meta.excerpt : ''].join(' '))
    return {
      note, title, titleKey, type, text, source, personal, folder: segments.join('/'),
      excerpt: meta.excerpt, detail: meta.detail, details: meta.details.join(' · '),
      topic: register(topic, meta.topics), tag: register(tag, meta.tags), status: register(status, meta.status),
      statusLabel: meta.status.join(', '),
    }
  })
  return {
    rows, paths: new Set(notes.map(note => note.path)), titles, counts, sourceCount, personalCount,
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
    && (scope !== 'Source materials' || row.source)
    && (scope !== 'My notes' || row.personal)
    && (!folder || row.folder === folder || row.folder.startsWith(`${folder}/`))
    && (!type || type === row.type || (type === 'Note' && row.type === 'Rough note'))
    && (!topic || row.topic.includes(topic))
    && (!tag || row.tag.includes(tag)) && (!status || row.status.includes(status))
    && terms.every(term => row.text.includes(term)))
    .sort((a, b) => scope === 'Recents' ? order.get(a.note.path)! - order.get(b.note.path)!
      : (sort === 'Folder' ? compare(a.folder, b.folder) : sort === 'Type' ? compare(a.type, b.type) : 0)
        || compare(a.title, b.title) * (sort === 'Title Z–A' ? -1 : 1) || compare(a.note.path, b.note.path))
}
