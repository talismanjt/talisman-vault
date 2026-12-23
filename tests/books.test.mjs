import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bookAuthor, bookGenre, bookStatus, bookTitle, readBooks, sortBooks } from '../dist/main/electron/books.js'

const source = (path, extra = {}) => ({
  path,
  title: path.split('/').at(-1).replace(/\.md$/, ''),
  body: '**Author:** Someone',
  properties: { status: 'Unread' },
  tags: [],
  ...extra,
})

test('book metadata is read tolerantly and unknown statuses stay visible', () => {
  assert.equal(bookStatus('Reading'), 'Reading')
  assert.equal(bookStatus(' finished '), 'Finished')
  assert.equal(bookStatus('Want to read'), 'Unknown')
  assert.equal(bookStatus(undefined), 'Unknown')
  assert.equal(bookAuthor('**Author:** [[Tony Robbins]]'), 'Tony Robbins')
  assert.equal(bookAuthor('**Author:** [[Marcus Aurelius|Aurelius]] *and* someone'), 'Aurelius and someone')
  assert.equal(bookAuthor('No author line'), '')
  assert.equal(bookGenre('[[Self-education]]'), 'Self-education')
  assert.equal(bookGenre(''), '')
  assert.equal(bookTitle('001 - Awaken the Giant Within'), 'Awaken the Giant Within')
  assert.equal(bookTitle('Untitled'), 'Untitled')
})

test('readBooks keeps only book notes, excludes reading logs and sorts by status then title', () => {
  const books = readBooks([
    source('00 Human/2 - Source Material/Books/Non-fiction/002 - Up next.md'),
    source('00 Human/2 - Source Material/Books/Reading Logs/Meditations/001 - Reading log.md', { properties: { status: 'Reading' } }),
    source('00 Human/6 - Main Notes/Books/Reading List.md', { properties: { status: 'Reading' } }),
    source('00 Human/2 - Source Material/Books/Finance/001 - Reading now.md', {
      properties: { status: 'reading', genre: '[[Finance]]' }, tags: ['Money'], body: '**Author:** [[Morgan Housel|Housel]]',
    }),
    source('00 Human/2 - Source Material/Books/Christian/003 - Finished one.md', { properties: { status: 'Finished' } }),
    source('00 Human/2 - Source Material/Books/Christian/004 - Malformed.md', { properties: {} }),
  ])
  assert.deepEqual(books.map((book) => [book.title, book.status]), [
    ['Reading now', 'Reading'],
    ['Up next', 'Unread'],
    ['Finished one', 'Finished'],
    ['Malformed', 'Unknown'],
  ])
  assert.equal(books[0].author, 'Housel')
  assert.equal(books[0].genre, 'Finance')
  assert.deepEqual(books[0].topics, ['Money'])
  assert.equal(books[1].genre, undefined)
})

test('sortBooks orders every status group deterministically', () => {
  const record = (title, status) => ({ path: `p/${title}.md`, title, author: '', status, topics: [] })
  const sorted = sortBooks([record('B', 'Unknown'), record('B', 'Reading'), record('A', 'Unread'), record('A', 'Reading'), record('Z', 'Finished')])
  assert.deepEqual(sorted.map((book) => `${book.status}:${book.title}`),
    ['Reading:A', 'Reading:B', 'Unread:A', 'Finished:Z', 'Unknown:B'])
})
