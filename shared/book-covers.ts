import type { BookRecord } from './contracts.js'

export type CoverBook = Pick<BookRecord, 'title' | 'author'>

function fold(value: string) {
  return value.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function coverCacheKey(book: CoverBook) {
  return `${fold(book.title)}\0${fold(book.author)}`
}

export function coverLookupUrl(book: CoverBook) {
  const params = new URLSearchParams({ title: book.title.trim(), fields: 'title,author_name,cover_i', limit: '5' })
  if (book.author.trim()) params.set('author', book.author.trim())
  return `https://openlibrary.org/search.json?${params}`
}

export function coverImageUrl(value: unknown) {
  return Number.isSafeInteger(value) && (value as number) > 0 && (value as number) < 1_000_000_000
    ? `https://covers.openlibrary.org/b/id/${value as number}-M.jpg`
    : null
}

function titleMatches(result: string, wanted: string) {
  const found = fold(result)
  const title = fold(wanted)
  if (!found || !title) return false
  if (found === title) return true
  const [shorter, longer] = found.length < title.length ? [found, title] : [title, found]
  return shorter.length >= 4 && longer.includes(shorter)
}

function authorMatches(result: unknown, wanted: string) {
  // A missing author in the catalogue is not evidence against the title match.
  if (!wanted.trim() || !Array.isArray(result) || !result.length) return true
  const wantedTokens = new Set(fold(wanted).split(' ').filter(token => token.length >= 3))
  if (!wantedTokens.size) return true
  return result.some(author => typeof author === 'string'
    && fold(author).split(' ').some(token => wantedTokens.has(token)))
}

/** Returns a cover URL only when the catalogue result agrees on title and, when present, author. */
export function coverFromSearch(value: unknown, book: CoverBook): string | null {
  if (!value || typeof value !== 'object') return null
  const docs = (value as { docs?: unknown }).docs
  if (!Array.isArray(docs)) return null
  for (const doc of docs.slice(0, 5)) {
    if (!doc || typeof doc !== 'object') continue
    const { title, author_name, cover_i } = doc as { title?: unknown; author_name?: unknown; cover_i?: unknown }
    if (typeof title !== 'string' || !titleMatches(title, book.title) || !authorMatches(author_name, book.author)) continue
    const cover = coverImageUrl(cover_i)
    if (cover) return cover
  }
  return null
}
