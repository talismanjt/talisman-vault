import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bookAuthor, bookGenre, booksFolder, bookStatus, bookTitle, readBooks, readingLogsFolder, readReadingLogs, sortBooks,
} from '../dist/main/electron/books.js'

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

const atlas = source(`${booksFolder}/Maps/001 - Atlas.md`, { title: 'A different heading', aliases: ['Map book'] })
const tides = source(`${booksFolder}/Sea/002 - Tides.md`)
const log = (file, body = '', properties = {}) => source(`${readingLogsFolder}/${file}.md`, { body, properties })
function history(...indexed) {
  const sources = indexed.filter(note => note.path.startsWith(`${booksFolder}/`) && note.path.endsWith('.md'))
  return readReadingLogs(sources, readBooks(sources), indexed)
}

test('the generated book link wins over the folder and references inside reflections', () => {
  const session = log('Tides/001 - Tides (reading log)',
    '\n[[001 - Atlas|Atlas]] · 2024-02-29 · 9:15 PM\r\n\r\n## My take\r\nCompare [[002 - Tides]]',
    { date: '2024-02-29', pages: 'iv–ix, 12-19' })
  assert.deepEqual(history(atlas, tides, session), [
    { path: session.path, match: 'link', bookPath: atlas.path, date: '2024-02-29', pages: 'iv–ix, 12-19' },
  ])
  assert.deepEqual(history(atlas, tides), [])
})

test('duplicate basenames and cross-workspace aliases require disambiguation; only indexed books can match', () => {
  const other = source(`${booksFolder}/History/001 - Atlas.md`)
  const machine = source('01 Machine/Projects/Study/Context.md', { aliases: ['Map book'] })
  const match = target => history(atlas, other, tides, machine,
    log('Tides/001', `[[${target}]] · 2026-07-01 · 8:00 AM\n\nI also read [[002 - Tides]]`))[0]
  for (const target of ['001 - Atlas|Atlas', 'Map book']) {
    assert.equal(match(target).match, 'ambiguous')
    assert.equal(match(target).bookPath, undefined)
  }
  assert.equal(match(`${other.path}#Notes|Atlas`).bookPath, other.path)
  for (const target of ['Gone', machine.path, '../../../../../../outside', '|bad']) {
    assert.equal(match(target).match, 'unresolved')
    assert.equal(match(target).bookPath, undefined)
  }
  const broken = log('Tides/002', '[[Gone · 2026-07-01\n\nCompare [[002 - Tides]]')
  assert.deepEqual(history(atlas, tides, broken), [{ path: broken.path, match: 'unresolved' }])
  const wrong = log('Tides/003', `[[${machine.path}]] — before dinner\n\nCompare [[002 - Tides]]`)
  assert.deepEqual(history(atlas, tides, machine, wrong), [{ path: wrong.path, match: 'unresolved' }])
})

test('legacy links resolve once per log and conflicting evidence never falls back to a folder', () => {
  const repeated = log('Tides/001', 'Read [[Map book]] and [the map](../../Maps/001%20-%20Atlas.md).')
  const conflict = log('Atlas/002', 'Read [[001 - Atlas]] and [[002 - Tides]].')
  const missing = log('Atlas/003', 'Read [[Missing]] and [[001 - Atlas]].')
  assert.deepEqual(history(atlas, tides, repeated, conflict, missing), [
    { path: missing.path, match: 'unresolved' },
    { path: conflict.path, match: 'ambiguous' },
    { path: repeated.path, match: 'link', bookPath: atlas.path },
  ])
})

test('folder-only matches follow the automation filename rule, not a heading or a guessed title', () => {
  const legacy = log('Atlas/001', '```\n[[002 - Tides]]\n```\n`[[002 - Tides]]`')
  const short = source(`${booksFolder}/1 - Pocket.md`)
  assert.deepEqual(history(atlas, tides, legacy), [{ path: legacy.path, match: 'folder', bookPath: atlas.path }])
  assert.deepEqual(history(atlas, source(`${booksFolder}/003 - Atlas.md`), legacy),
    [{ path: legacy.path, match: 'ambiguous' }])
  assert.equal(history(short, log('1 - Pocket/001'))[0].bookPath, short.path)
  for (const file of ['Pocket/001', 'A different heading/001', 'Other/Atlas/001', '001']) {
    assert.equal(history(atlas, short, log(file))[0].match, 'unresolved')
  }
})

test('newest calendar day then descending session number; no invented dates or pages', () => {
  const sessions = [
    log('A/2 - session', '', { date: '2026-12-22', pages: 14 }),
    log('B/10 - session', '', { date: '2026-12-22', pages: '001–008' }),
    log('C/1 - session', '', { date: '2026-12-23', pages: '  ' }),
    log('D/999', '', { date: '2026-02-29', pages: true }),
    log('E/998', '', { date: '2026-2-03', pages: ['4'] }),
    log('F/997', '', { date: '2026-13-01' }),
    log('G/996', '[[Map book]] · 2026-12-24 · 7:00 AM'),
  ]
  assert.deepEqual(history(atlas, ...sessions).map(({ path, date, pages }) => [path, date, pages]), [
    [sessions[2].path, '2026-12-23', undefined],
    [sessions[1].path, '2026-12-22', '001–008'],
    [sessions[0].path, '2026-12-22', '14'],
    ...sessions.slice(3).map(session => [session.path, undefined, undefined]),
  ])
})
