import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { conflict, digest, folder, invalid, read, recovery } from './watch-files.js'

type Row = { title?: string; topic: string; note?: string; id?: string; video_id?: string; day?: string }
type Rows = Record<string, Row>
export type Selection = { day: string; id: string; revision: string }
type Entry = { day: string; id: string; position: number; row: Row }
export type Archive = { version: 1; at: number; nonce: string; entries: Entry[] }
export type Snapshot = Map<string, string | null>
export type Removed = Map<string, Archive>
export const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const video = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{11}$/.test(value)
export const date = (value: unknown): value is string => typeof value === 'string' && /^(?!0000)\d{4}-\d\d-\d\d$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
export const maxBatch = 1000
const maxBytes = 8 * 1024 * 1024
const maxTotal = 96 * 1024 * 1024
const maxRecords = 100_000
const outputs = '01 Machine/Outputs'
const index = '01 Machine/Projects/YouTube Import/YouTube Index.md'
const notes = '00 Human/2 - Source Material/Videos/YouTube/'
const record = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value)
const safeText = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()
const title = (id: string, row: Row) => (row.title && safeText(row.title)) || `Pending lookup · ${id}`
export const summary = ({ day, id, row }: Entry) => ({ day, id, title: title(id, row) })
const revision = (day: string, id: string, source: string) => digest(`${day}:${id}:${source}`)
function labelFor(title: string, id: string) {
  // Strip one trailing hashtag per pass, as in Python. Avoid nested
  // quantifiers over untrusted titles containing a long run of '#'.
  let label = title
  while (/\s*#\S+\s*$/.test(label)) label = label.replace(/\s*#\S+\s*$/, '')
  return label.replace(/[[\]|<>*`\\\r\n]/g, '').trim() || id
}

function validate(day: string, id: string, row: Row) {
  if (!video(id) || !record(row) || typeof row.topic !== 'string' || !/^[a-z][a-z0-9-]{0,45}$/.test(row.topic)
    || (row.title !== undefined && (typeof row.title !== 'string' || row.title.length > 1024))
    || (row.id !== undefined && row.id !== id) || (row.video_id !== undefined && row.video_id !== id)
    || (row.day !== undefined && row.day !== day)
    || (row.note !== undefined && (typeof row.note !== 'string' || row.note.length > 512 ||
      !/^[^./\\[\]|#<>`:\p{Cc}][^/\\[\]|#<>`:\p{Cc}]*\.md$/u.test(row.note)))) throw invalid()
}

// JSON.parse silently drops duplicate IDs and rounds large integers. Reject
// lossy rewrites, allowing arbitrary whitespace and Python's Unicode escapes.
function rowsOf(day: string, text: string) {
  const rows: Rows = JSON.parse(text)
  const compact = text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, token => token[0] === '"' ? JSON.stringify(JSON.parse(token)) : '')
  if (!record(rows) || compact !== JSON.stringify(rows)) throw invalid()
  for (const [id, row] of Object.entries(rows)) validate(day, id, row)
  return rows
}

export function validateArchive(archive: Archive) {
  if (archive?.version !== 1 || !Number.isSafeInteger(archive.at) || archive.at < 0
    || typeof archive.nonce !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(archive.nonce)
    || !Array.isArray(archive.entries) || !archive.entries.length || archive.entries.length > maxBatch
    || Buffer.byteLength(JSON.stringify(archive)) > maxBytes) throw invalid()
  const seen = new Set<string>()
  for (const { day, id, position, row } of archive.entries) {
    if (!date(day) || !Number.isSafeInteger(position) || position < 0 || seen.has(day + id)) throw invalid()
    validate(day, id, row)
    seen.add(day + id)
  }
}

export async function archives(root: string) {
  const dir = join(root, recovery)
  const removed: Removed = new Map()
  if (!await folder(dir, true)) return removed
  let size = 0
  const files = new Set(await readdir(dir))
  let records = 0
  for (const name of files) {
    if (name === 'pending.json' || name === '.DS_Store' || /^\.watch-[a-f0-9-]+\.tmp$/.test(name)
      || /^[a-f0-9]{64}\.restored\.json$/.test(name)) continue
    if (!/^[a-f0-9]{64}\.removed\.json$/.test(name) || files.has(name.replace('.removed.', '.restored.'))) throw invalid()
    const text = await read(join(dir, name))
    if (!text || name !== `${digest(text)}.removed.json` || (size += Buffer.byteLength(text)) > maxTotal) throw invalid()
    const archive = JSON.parse(text)
    if (JSON.stringify(archive) !== text) throw invalid()
    validateArchive(archive)
    if ((records += archive.entries.length) > maxRecords) throw invalid()
    removed.set(digest(text), archive)
  }
  return removed
}

export function location(root: string, key: string) {
  if (key === 'index') return join(root, index)
  const day = key.slice(0, 10)
  if (!date(day) || (key !== day && key !== `${day}/log`)) throw invalid()
  return join(root, outputs, `${day} YouTube`, key === day ? 'history.json' : 'Watch Log.md')
}

export async function snapshot(root: string, derived: boolean) {
  const data: Snapshot = new Map()
  const dir = join(root, outputs)
  await folder(dir)
  let size = 0
  async function load(key: string) {
    const text = await read(location(root, key))
    if ((size += Buffer.byteLength(text ?? '')) > maxTotal || data.size >= 10_000) throw invalid()
    data.set(key, text)
  }
  for (const name of (await readdir(dir)).sort().reverse()) {
    if (!/^\d{4}-\d\d-\d\d YouTube$/.test(name)) continue
    const day = name.slice(0, 10)
    await load(day)
    if (derived || !data.get(day)) await load(`${day}/log`)
    if (data.get(day) === null) {
      if (data.get(`${day}/log`) !== null) throw invalid()
      data.delete(day)
      data.delete(`${day}/log`)
    }
  }
  if (derived) await load('index')
  return data
}

function histories(data: Snapshot) {
  const days = new Map<string, Rows>()
  let count = 0
  for (const [day, text] of data) {
    if (!date(day)) continue
    if (!text || Buffer.byteLength(text) > maxBytes) throw invalid()
    const rows = rowsOf(day, text)
    if ((count += Object.keys(rows).length) > maxRecords) throw invalid()
    days.set(day, rows)
  }
  return days
}

function noteNames(days: Map<string, Rows>, removed: Removed) {
  const names = new Map<string, string>()
  const suppressed = new Set<string>()
  for (const rows of days.values()) {
    for (const [id, row] of Object.entries(rows)) if (row.note && !names.has(id)) names.set(id, row.note)
  }
  // The only pointer to a Human note may be on a removed day's row.
  // Prefer live links, then the newest archived day (same rule in Python).
  const entries = [...removed.values()].flatMap(a => a.entries).sort((a, b) => b.day.localeCompare(a.day))
  for (const { day, id, row } of entries) {
    if (suppressed.has(day + id) || !days.has(day) || Object.hasOwn(days.get(day)!, id)) throw conflict()
    suppressed.add(day + id)
    if (row.note && !names.has(id)) names.set(id, row.note)
  }
  return names
}

export function state(data: Snapshot, removed: Removed) {
  const days = histories(data)
  noteNames(days, removed)
  const entries = []
  for (const [day, rows] of days) {
    const source = digest(data.get(day)!)
    for (const [id, row] of Object.entries(rows)) {
      entries.push({ day, id, title: title(id, row), revision: revision(day, id, source) })
    }
  }
  return {
    entries,
    removed: [...removed].sort((a, b) => b[1].at - a[1].at)
      .map(([archiveId, archive]) => ({ archiveId, entries: archive.entries.map(summary) })),
  }
}

export function select(data: Snapshot, requested: Selection[]) {
  const wanted = new Map(requested.map(item => [item.day + item.id, item.revision]))
  const entries: Entry[] = []
  for (const [day, rows] of histories(data)) {
    const source = digest(data.get(day)!)
    Object.entries(rows).forEach(([id, row], position) => {
      if (!wanted.has(day + id)) return
      if (wanted.get(day + id) !== revision(day, id, source)) throw conflict()
      entries.push({ day, id, row, position })
    })
  }
  if (entries.length !== requested.length) throw conflict()
  return entries
}

// Do not overwrite unrelated files or hand-written prose that happen to
// have the generated names. Stale generated links are allowed between runs.
function generatedLink(link: string) {
  return /^\[[^[\]|<>*`\\\r\n]+\]\(https:\/\/youtu\.be\/[\w-]{11}\)$/.test(link)
    || /^\[\[00 Human\/2 - Source Material\/Videos\/YouTube\/[^./\\[\]|#<>`:\p{Cc}][^/\\[\]|#<>`:\p{Cc}]*\|[^[\]|<>*`\\\r\n]+\]\]$/u.test(link)
}

function validateLog(text: string | null | undefined, header: string[]) {
  if (text === null) return
  if (!text || !text.startsWith(header.join('\n') + '\n')) throw invalid()
  for (const line of text.split('\n').slice(4)) {
    if (!line || /^- \[Pending lookup\]\(https:\/\/youtu\.be\/[\w-]{11}\)$/.test(line)) continue
    const suffix = / · #youtube\/[a-z][a-z0-9-]{0,45}$/.exec(line)
    if (!suffix || !line.startsWith('- ') || !generatedLink(line.slice(2, suffix.index))) throw invalid()
  }
}

function budgetLine(prior: string | null | undefined, days: Map<string, Rows>) {
  if (prior === null) return 'No API usage recorded yet.'
  if (!prior?.startsWith('# YouTube Index\n\n#youtube/index\n\n')) throw invalid()
  const lines = prior.split('\n')
  const usage = lines[4]
  if (!/^(?:No API usage recorded yet\.|Latest API usage · \d{4}-\d\d-\d\d Pacific · \d+ \/ \d+ local units)$/.test(usage)) throw invalid()
  for (const line of lines.slice(5)) {
    if (!line || line === `Notes live in \`${notes}\`.` || line === '## Watch logs' ||
      /^## [a-zA-Z0-9 ]{1,46}$/.test(line) || /^#youtube\/[a-z][a-z0-9-]{0,45}$/.test(line)) continue
    const log = /^- \[\[01 Machine\/Outputs\/(\d{4}-\d\d-\d\d) YouTube\/Watch Log\|\1\]\] · \d+ videos$/.exec(line)
    if (log && days.has(log[1])) continue
    if (!line.startsWith('- ') || !generatedLink(line.slice(2))) throw invalid()
  }
  return usage
}

// Mirror youtube_import.py without reading sqlite, contacting YouTube or
// executing any code from the selected vault. Keep the last quota evidence.
function regenerate(data: Snapshot, days: Map<string, Rows>, removed: Removed) {
  const names = noteNames(days, removed)
  const usage = budgetLine(data.get('index'), days)
  const lines = ['# YouTube Index', '', '#youtube/index', '', usage, '', `Notes live in \`${notes}\`.`, '', '## Watch logs']
  const topics = new Map<string, string[]>()
  const listed = new Set<string>()
  for (const [day, rows] of days) {
    const log = [`# YouTube · ${day}`, '', '[[YouTube Index]] · #youtube/history', '']
    validateLog(data.get(`${day}/log`), log)
    for (const [id, row] of Object.entries(rows)) {
      if (row.title === undefined) {
        log.push(`- [Pending lookup](https://youtu.be/${id})`)
        continue
      }
      const label = labelFor(row.title, id)
      let link = `[${label}](https://youtu.be/${id})`
      if (row.topic !== 'log') {
        const note = names.get(id)
        if (note) link = `[[${notes}${note.slice(0, -3)}|${label}]]`
        if (!listed.has(id)) {
          listed.add(id)
          const links = topics.get(row.topic) ?? []
          links.push(link)
          topics.set(row.topic, links)
        }
      }
      log.push(`- ${link} · #youtube/${row.topic}`)
    }
    data.set(`${day}/log`, log.join('\n') + '\n')
    lines.push(`- [[${outputs}/${day} YouTube/Watch Log|${day}]] · ${log.length - 4} videos`)
  }
  for (const topic of [...topics.keys()].sort()) {
    const heading = topic.replaceAll('-', ' ').replace(/(^|[^a-z])[a-z]/g, part => part.toUpperCase())
    lines.push('', `## ${heading}`, `#youtube/${topic}`, '')
    for (const link of topics.get(topic)!) lines.push(`- ${link}`)
  }
  data.set('index', lines.join('\n') + '\n')
}

export function transform(before: Snapshot, removed: Removed, archive: Archive, undo: boolean) {
  const days = histories(before)
  noteNames(days, removed)
  const after = new Map(before)
  const active = new Map(removed)
  const id = digest(JSON.stringify(archive))
  if (active.has(id) !== undo) throw conflict()
  if (undo) active.delete(id)
  else active.set(id, archive)
  const affected = new Set(archive.entries.map(item => item.day))
  for (const day of affected) {
    const rows = days.get(day)
    if (!rows) throw conflict()
    const list = Object.entries(rows)
    for (const { id, position, row } of archive.entries.filter(item => item.day === day)) {
      if (undo) {
        if (Object.hasOwn(rows, id)) throw conflict()
        list.splice(position, 0, [id, row])
      } else {
        if (list[position]?.[0] !== id || JSON.stringify(rows[id]) !== JSON.stringify(row)) throw conflict()
        delete rows[id]
      }
    }
    if (undo) days.set(day, Object.fromEntries(list))
    after.set(day, JSON.stringify(days.get(day), null, 2))
  }
  regenerate(after, days, active)
  let total = 0
  for (const value of after.values()) {
    const bytes = Buffer.byteLength(value ?? '')
    if (bytes > maxBytes || (total += bytes) > maxTotal) throw invalid()
  }
  total = 0
  let records = 0
  for (const rows of days.values()) if ((records += Object.keys(rows).length) > maxRecords) throw invalid()
  records = 0
  for (const archived of active.values()) {
    if ((total += Buffer.byteLength(JSON.stringify(archived))) > maxTotal ||
        (records += archived.entries.length) > maxRecords) throw invalid()
  }
  return after
}
