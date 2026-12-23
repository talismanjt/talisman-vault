import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coverCacheKey, coverFromSearch, coverImageUrl, coverLookupUrl } from '../dist/main/shared/book-covers.js'

const book = { title: 'Meditations', author: 'Marcus Aurelius' }

test('cover lookups encode only the book title and author', () => {
  const url = new URL(coverLookupUrl(book))
  assert.equal(url.origin, 'https://openlibrary.org')
  assert.equal(url.pathname, '/search.json')
  assert.equal(url.searchParams.get('title'), 'Meditations')
  assert.equal(url.searchParams.get('author'), 'Marcus Aurelius')
  assert.equal(url.searchParams.get('fields'), 'title,author_name,cover_i')
  assert.equal(new URL(coverLookupUrl({ title: 'A & B', author: '' })).searchParams.get('author'), null)
})

test('cover URLs accept only plain positive identifiers', () => {
  assert.equal(coverImageUrl(12345), 'https://covers.openlibrary.org/b/id/12345-M.jpg')
  for (const value of [0, -1, 1.5, '123', null, undefined, 1_000_000_000]) assert.equal(coverImageUrl(value), null)
})

test('search results are matched by title and author before a cover is used', () => {
  const docs = (entries) => ({ docs: entries })
  assert.equal(coverFromSearch(docs([{ title: 'Meditations', author_name: ['Marcus Aurelius'], cover_i: 7 }]), book),
    'https://covers.openlibrary.org/b/id/7-M.jpg')
  assert.equal(coverFromSearch(docs([{ title: 'Meditations', author_name: ['Someone Else'], cover_i: 7 }]), book), null)
  assert.equal(coverFromSearch(docs([{ title: 'A Different Book', author_name: ['Marcus Aurelius'], cover_i: 7 }]), book), null)
  assert.equal(coverFromSearch(docs([{ title: 'Meditations', author_name: ['Marcus Aurelius'] }]), book), null)
  assert.equal(coverFromSearch(docs([{ title: 'Meditations', cover_i: 7 }]), book), 'https://covers.openlibrary.org/b/id/7-M.jpg')
  assert.equal(coverFromSearch(docs([
    { title: 'Meditations of the mind', author_name: ['Marcus Aurelius'], cover_i: 8 },
    { title: 'Meditations', author_name: ['Marcus Aurelius'], cover_i: 9 },
  ]), book), 'https://covers.openlibrary.org/b/id/8-M.jpg')
  assert.equal(coverFromSearch({ docs: 'nope' }, book), null)
  assert.equal(coverFromSearch(null, book), null)
})

test('cache keys ignore case, accents and punctuation', () => {
  assert.equal(coverCacheKey({ title: 'Café  Society', author: 'Émile Zola' }), coverCacheKey({ title: 'cafe society', author: 'emile zola' }))
  assert.notEqual(coverCacheKey(book), coverCacheKey({ ...book, author: 'Seneca' }))
})
