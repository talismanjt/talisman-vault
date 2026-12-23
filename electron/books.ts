import { posix } from 'node:path'
import { bookStatuses, type BookRecord } from '../shared/contracts.js'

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
