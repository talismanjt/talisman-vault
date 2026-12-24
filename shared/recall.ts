import { markdownProse } from './markdown.js'

/** Only pass records from the current inventory or the current local Memory. */
export interface RecallSource {
  title: string
  path: string
  context: string
  keywords?: string[]
  body?: string
  plainText?: boolean
}

export interface RecallHit<T> {
  entry: T
  reason: 'Title' | 'Path' | 'Details' | 'Passage' | 'Saved thought'
  excerpt: string
  fragment?: string
}

const fold = (text: string) => text.normalize('NFC').toLowerCase()
export const queryLimit = 256

export function queryTerms(query: string) {
  const input = fold(query.slice(0, queryLimit)).trim()
  return [...new Set(Array.from(input.matchAll(/"([^"]+)"|(\S+)/g), match => (match[1] ?? match[2]).trim()).filter(Boolean))]
}

function passageTitle(prose: string, offset: number) {
  // A duplicate heading can't identify a unique passage in Obsidian.
  let title: string | undefined
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const match of prose.matchAll(/^ {0,3}#{1,6}[ \t]+([^\r\n]+)/gm)) {
    const heading = match[1].trim().replace(/\s+#+$/, '').trim()
    const key = fold(heading.replace(/[*_`]/g, ''))
    if (seen.has(key)) repeated.add(key)
    seen.add(key)
    if (match.index <= offset) title = heading
  }
  if (title && title.length <= 512 && !/^[\^#]|[\p{Cc}\p{Bidi_Control}]/u.test(title)
    && !repeated.has(fold(title.replace(/[*_`]/g, '')))) return title
}

function visibleBody(body: string) {
  return /%%|<!--|```|~~~/.test(body) ? markdownProse(body, true) : body
}

/** A selected passage in the full note may be under a different heading
 * than the result that opened the reader. Never guess between duplicates. */
export function selectionHeading(body: string, selection: string) {
  if (!selection.trim()) return
  const prose = visibleBody(body).normalize('NFC')
  const needle = selection.trim().normalize('NFC')
  const start = prose.indexOf(needle)
  if (start >= 0 && start === prose.lastIndexOf(needle)) return passageTitle(prose, start)
}

function snippet(text: string, offset: number, length: number, plainText = false) {
  let start = Math.max(0, offset - 64)
  // A preceding section heading is already visible in the citation.
  if (!plainText) {
    const heading = /^ {0,3}#{1,6}[ \t]+[^\r\n]*\r?\n\s*/.exec(text.slice(start, offset))
    if (heading) start += heading[0].length
  }
  const end = Math.min(text.length, offset + Math.max(124, length + 32))
  const excerpt = text.slice(start, end).replace(/^\p{Surrogate}|\p{Surrogate}$/gu, '').trim().replace(/\s+/g, ' ')
  return `${start && start === offset - 64 ? '…' : ''}${excerpt}${end < text.length ? '…' : ''}`
}

/**
 * The snapshot already owns the source text. Fold it lazily, once per record,
 * and only compute excerpts and heading anchors for the visible results.
 */
export function createRecall<T extends RecallSource>(entries: T[] | (() => T[])) {
  const prepare = () => (typeof entries === 'function' ? entries() : entries).map(entry => ({
    entry,
    title: fold(entry.title),
    path: fold(entry.path),
    details: fold([entry.context, ...entry.keywords ?? []].join(' ')),
    text: undefined as string | undefined,
  }))
  let rows: ReturnType<typeof prepare> | undefined

  function prose(entry: T) {
    const body = entry.body ?? ''
    return (entry.plainText ? body : visibleBody(body)).normalize('NFC')
  }

  return (query: string, limit: number, include: (entry: T) => boolean = () => true) => {
    const terms = queryTerms(query)
    const phrase = terms.join(' ')
    const matches: { entry: T; score: number; reason: RecallHit<T>['reason']; offset: number; length: number }[] = []
    if (terms.length) for (const row of rows ??= prepare()) {
      const { entry, title, path, details } = row
      if (!include(entry)) continue
      const inTitle = terms.every(term => title.includes(term))
      const inPath = terms.every(term => path.includes(term))
      const missing = terms.filter(term => !title.includes(term) && !path.includes(term) && !details.includes(term))
      let score = title === phrase ? 100 : title.startsWith(phrase) ? 94 : inTitle ? 90 : inPath ? 80 : 60
      let reason: RecallHit<T>['reason'] = inTitle ? 'Title' : inPath ? 'Path' : 'Details'
      let offset = -1
      let length = 0
      if (missing.length || entry.plainText) {
        if (!entry.body) continue
        const text = row.text ??= prose(entry).toLowerCase()
        if (!missing.every(term => text.includes(term))) continue
        const exact = text.indexOf(phrase)
        const anchor = missing[0] ?? terms[0]
        offset = exact >= 0 ? exact : text.indexOf(anchor)
        length = exact >= 0 ? phrase.length : anchor.length
        reason = entry.plainText ? 'Saved thought' : 'Passage'
        score = inTitle ? score : exact >= 0 ? 72 : 48
      }
      matches.push({ entry, score, reason, offset, length })
    }
    matches.sort((a, b) => b.score - a.score)
    const hits = matches.slice(0, limit).map(({ entry, reason, offset, length }): RecallHit<T> => {
      if (offset < 0) return { entry, reason, excerpt: '' }
      const text = prose(entry)
      // Lowercasing İ outside a Turkish locale adds a combining dot. Map the
      // match back to the original text before computing the excerpt/heading.
      let start = offset
      if (text.includes('İ')) {
        for (let i = text.indexOf('İ'); i >= 0 && i < start; i = text.indexOf('İ', i + 1)) start--
      }
      const fragment = entry.plainText || !/\.md$/i.test(entry.path) ? undefined : passageTitle(text, start)
      return { entry, reason, excerpt: snippet(text, start, length, entry.plainText), fragment }
    })
    return { hits, total: matches.length, terms }
  }
}
