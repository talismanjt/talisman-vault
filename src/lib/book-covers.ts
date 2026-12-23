import { coverCacheKey, coverFromSearch, coverLookupUrl, type CoverBook } from '../../shared/book-covers'

const cache = new Map<string, string | null>()
const pending = new Map<string, Promise<string | null>>()

async function lookup(book: CoverBook) {
  const key = coverCacheKey(book)
  if (cache.has(key)) return cache.get(key) ?? null
  const existing = pending.get(key)
  if (existing) return existing
  const task = (async () => {
    try {
      const response = await fetch(coverLookupUrl(book), { referrerPolicy: 'no-referrer' })
      if (!response.ok) return null
      const cover = coverFromSearch(await response.json(), book)
      // Successful answers, including "no cover", are cached for this session. Network errors are retried.
      cache.set(key, cover)
      return cover
    } catch {
      return null
    } finally {
      pending.delete(key)
    }
  })()
  pending.set(key, task)
  return task
}

/** Resolves an online cover URL without ever writing an image into the vault. */
export function findBookCover(book: CoverBook, signal?: AbortSignal): Promise<string | null> {
  const task = lookup(book)
  if (!signal) return task
  if (signal.aborted) return Promise.resolve(null)
  return new Promise(resolve => {
    const finish = (value: string | null) => {
      signal.removeEventListener('abort', abort)
      resolve(value)
    }
    const abort = () => finish(null)
    signal.addEventListener('abort', abort, { once: true })
    void task.then(finish)
  })
}
