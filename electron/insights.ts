import type { Dirent } from 'node:fs'
import type { DailyBrief, HealthCheck, ReviewCard, VaultNote, VideoRecord, WorkflowSummary } from '../shared/contracts.js'
import { markdownProse } from '../shared/markdown.js'
import { mergeTags, noteTags } from './note-tags.js'

const outputs = '01 Machine/Outputs'
const summaries = '01 Machine/Projects/Video Summary/Summaries'
const intelligence = '01 Machine/Projects/Machine Intelligence'
const videoId = /^[A-Za-z0-9_-]{11}$/
export const humanVideoFolder = '00 Human/2 - Source Material/Videos/YouTube'
const datePattern = /^\d{4}-\d{2}-\d{2}$/

export interface InsightNote {
  properties: Record<string, unknown>
  record: VaultNote
  invalid: boolean
}

interface InsightReader {
  entries(path: string, optional?: boolean): Promise<Dirent[]>
  note(path: string, optional?: boolean): Promise<InsightNote | null>
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !datePattern.test(value)) return false
  const day = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value
}

function section(body: string, name: string) {
  const lines = body.split(/\r?\n/)
  const start = lines.findIndex(line => line.trimEnd() === `## ${name}`)
  if (start === -1) return ''
  const end = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n').trim()
}

function baseVideo(id: string, title: string, watched: string, topics: string[]): VideoRecord {
  return { id, title, watched, topics, watchDates: [], url: `https://youtu.be/${id}`, creator: '', summary: '', insight: '', practice: '', coverage: '' }
}

function watchLog(body: string, watched: string, humanVideos: Map<string, VideoRecord>) {
  const rows: VideoRecord[] = []
  for (const line of body.split(/\r?\n/)) {
    const direct = /^- \[([^\]]+)\]\(https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})\) · #youtube\/([a-z0-9-]+)$/.exec(line)
    const linked = /^- \[\[01 Machine\/Outputs\/\d{4}-\d{2}-\d{2} YouTube\/[^|]+ - ([A-Za-z0-9_-]{11})(?:\.md)?\|([^\]]+)\]\] · #youtube\/([a-z0-9-]+)$/.exec(line)
    const human = /^- \[\[(00 Human\/2 - Source Material\/Videos\/YouTube\/[^/|\]]+)\|([^\]]+)\]\] · #youtube\/([a-z0-9-]+)$/.exec(line)
    if (direct) rows.push(baseVideo(direct[2], direct[1], watched, noteTags('', [direct[3]])))
    else if (linked) rows.push(baseVideo(linked[1], linked[2], watched, noteTags('', [linked[3]])))
    else if (human) {
      const path = human[1].endsWith('.md') ? human[1] : `${human[1]}.md`
      const video = humanVideos.get(path)
      if (video) rows.push(baseVideo(video.id, human[2], watched, noteTags('', [human[3]])))
    }
  }
  return rows
}

function videoNote(item: InsightNote): VideoRecord | null {
  const { properties, record, invalid } = item
  const videoLink = /^\*\*Video link:\*\*\s*https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/m.exec(record.body)
  const id = properties.video_id ?? videoLink?.[1]
  if (invalid || typeof id !== 'string' || !videoId.test(id)) return null
  const { body, path, title } = record
  const prose = markdownProse(body)
  return {
    ...baseVideo(id, title, isDate(properties.watched) ? properties.watched : '', noteTags(body, properties.tags)),
    creator: /^(.+?) · \[Watch on YouTube\]\(/m.exec(body)?.[1].trim()
      ?? /^\*\*Creator:\*\*[ \t]*(.+)$/m.exec(body)?.[1].trim() ?? '',
    coverage: /^\*\*Source coverage:\*\*[ \t]*([^\r\n]+)/m.exec(body)?.[1].trim() ?? '',
    summary: section(prose, 'Summary') || section(prose, 'What stood out?').replace(/^Add a timestamp and explain the idea in your own words\.\s*/, '').trim(),
    insight: section(prose, 'Key insight'),
    practice: section(prose, 'What could I try?'),
    path,
  }
}

async function scanVideos({ entries, note }: InsightReader, humanNotes: InsightNote[]) {
  const known = new Map<string, VideoRecord>()
  const humanVideos = new Map<string, VideoRecord>()
  for (const item of humanNotes) {
    const video = videoNote(item)
    if (video) humanVideos.set(item.record.path, video)
  }
  const imports: VideoRecord[] = []
  const curated: VideoRecord[] = []
  for (const entry of (await entries(outputs, true)).reverse()) {
    const watched = /^(\d{4}-\d{2}-\d{2}) YouTube$/.exec(entry.name)?.[1]
    if (!entry.isDirectory() || !isDate(watched)) continue
    const folder = `${outputs}/${entry.name}`
    const log = await note(`${folder}/Watch Log.md`, true)
    for (const row of log ? watchLog(log.record.body, watched, humanVideos) : []) {
      const previous = known.get(row.id) ?? row
      known.set(row.id, {
        ...previous,
        watchDates: [...new Set([...previous.watchDates, watched])],
        topics: mergeTags(previous.topics, row.topics),
      })
    }
    for (const file of (await entries(folder)).reverse()) {
      if (!file.isFile() || !/ - [A-Za-z0-9_-]{11}\.md$/.test(file.name)) continue
      const item = await note(`${folder}/${file.name}`)
      const video = item && videoNote(item)
      if (video) imports.push(video)
    }
  }
  for (const file of (await entries(summaries, true)).reverse()) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue
    const item = await note(`${summaries}/${file.name}`)
    const video = item && videoNote(item)
    if (video) curated.push(video)
  }

  const content = [...curated, ...humanVideos.values(), ...imports]
  // Prefer a saved summary with actual content over a note that only has metadata.
  content.sort((a, b) => Number(Boolean(b.summary)) - Number(Boolean(a.summary)))
  for (const video of content) {
    const previous = known.get(video.id)
    const previousDate = previous?.watched ?? ''
    const paths = [...new Set([...(previous?.sourcePaths ?? []), ...(video.path ? [video.path] : [])])]
    const humanPath = paths.find(path => path.startsWith(`${humanVideoFolder}/`))
    const human = humanPath ? humanVideos.get(humanPath) : undefined
    const chosen = previous?.path ? previous : video
    known.set(video.id, {
      ...chosen,
      ...(paths.length ? { sourcePaths: paths } : {}),
      path: humanPath ?? chosen.path,
      ...(chosen.summary ? { summaryPath: chosen.summaryPath ?? chosen.path } : {}),
      title: human?.title ?? chosen.title,
      creator: human?.creator || chosen.creator || video.creator,
      watched: previous?.watchDates.length || previousDate > video.watched ? previousDate : video.watched,
      watchDates: previous?.watchDates ?? [],
      topics: mergeTags(human?.topics ?? [], previous?.topics ?? [], video.topics),
    })
  }
  return [...known.values()].sort((a, b) => b.watched.localeCompare(a.watched))
}

function reportChecks(record: VaultNote, date: string) {
  const checks: HealthCheck[] = []
  const add = (name: string, status: HealthCheck['status'], detail: string) => {
    checks.push({ name, status, detail, path: record.path, date })
  }
  for (const line of record.body.split(/\r?\n/)) {
    if (!line.startsWith('- ')) continue
    const detail = line.slice(2).trim()
    const baseline = /^Human baseline: (matches|check failed)\.(?:\s+.*)?$/.exec(detail)
    const recovery = /^Recovery archive `[^`]+`: checksum and ZIP contents verified; restore not attempted\.$/.test(detail)
    const graph = /^(.+): (project graph verified|graph verification failed or is stale)\.$/.exec(detail)
    const links = /^Link scan: (\d+) missing explicit Machine targets in project notes\b/.exec(detail)
    if (baseline) add('Human baseline', baseline[1] === 'matches' ? 'passed' : 'failed', detail)
    else if (recovery) add('Recovery archive', 'passed', detail)
    else if (detail === 'Migration recovery archive missing or invalid.') add('Recovery archive', 'failed', detail)
    else if (graph) add(`${graph[1]} project graph`, graph[2] === 'project graph verified' ? 'passed' : 'failed', detail)
    else if (links) add('Link scan', Number(links[1]) === 0 ? 'passed' : 'warning', detail)
    else if (detail.startsWith('Missing link: ')) add('Missing link', 'warning', detail)
    else if (detail.startsWith('Claim needs valid evidence: ')) add('Claim evidence', 'warning', detail)
  }
  return checks
}

async function datedNotes({ entries, note }: InsightReader, folder: string, parse: (item: InsightNote, date: string) => HealthCheck[]) {
  const path = `${intelligence}/${folder}`
  for (const file of (await entries(path, true)).reverse()) {
    const date = file.name.slice(0, -3)
    if (!file.isFile() || !file.name.endsWith('.md') || !isDate(date)) continue
    const item = await note(`${path}/${file.name}`)
    if (!item || item.invalid || item.properties.project !== 'Machine Intelligence' || item.properties.date !== date) continue
    const checks = parse(item, date)
    if (checks.length) return checks
  }
  return []
}

async function scanHealth(reader: InsightReader, workflows: WorkflowSummary[]) {
  const report = await datedNotes(reader, 'Health', (item, date) =>
    item.properties.kind === 'health' ? reportChecks(item.record, date) : [])
  const runs = await datedNotes(reader, 'Runs', ({ record }, date) => {
    if (record.title !== `Machine Intelligence run — ${date}`) return []
    const detail = record.body.split(/\r?\n/).find(line => (
      /^Local run completed\. Graphify (?:verified\.|failed; see health checks\.)$/.test(line) ||
      /^Run failed \([A-Za-z]+\); the daily brief may be missing or from an earlier run\./.test(line)
    ))
    if (!detail) return []
    return [{ name: 'Machine Intelligence', status: detail.endsWith('Graphify verified.') ? 'passed' : 'failed', detail, path: record.path, date }]
  })
  for (const workflow of workflows) {
    const match = /^(\d{4}-\d{2}-\d{2})(?:\s+[—–-]\s+(.+)|\s+(\(.+\)))$/.exec(workflow.lastRun ?? '')
    if (!match || !isDate(match[1])) continue
    const date = match[1]
    const previous = runs.findIndex(run => run.name === workflow.title)
    if (previous >= 0 && runs[previous].date >= date) continue
    const detail = match[2] ?? match[3]
    const status = /\bRESULT: OK\b/.test(detail) ? 'passed'
      : /\b(?:stopped at|dry run|test run)\b/i.test(detail) ? 'warning'
      : /^(?:run )?failed\b/i.test(detail) ? 'failed'
      : 'unknown'
    const check = { name: workflow.title, status, detail, path: workflow.path, date } satisfies HealthCheck
    if (previous < 0) runs.push(check)
    else runs[previous] = check
  }
  return [...report, ...runs]
}

function reviewCard(record: VaultNote): ReviewCard | null {
  const { path, title: question, body } = record
  const lines = body.split(/\r?\n/)
  const start = lines.findIndex(line => /^>\s*\[!question\][+-]?\s+Reveal answer\s*$/i.test(line))
  if (start < 0) return null
  const quoted = []
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('>')) break
    quoted.push(line.replace(/^> ?/, ''))
  }
  const answer = quoted.join('\n').trim()
  if (!answer) return null
  const source = lines.map(line => /(?:^| · )Source:\s+(.+)$/.exec(line)?.[1]).find(Boolean) ?? ''
  // Generated cards link to whole notes; a literal # can be part of the filename.
  const evidence = [...new Set([...source.matchAll(/\[\[((?:00 Human|01 Machine)\/[^|\]]+)(?:\|[^\]]+)?\]\]/g)]
    .map(match => match[1].trim())
    .filter(target => !target.split('/').some(segment => !segment || segment === '.' || segment === '..'))
    .map(target => target.endsWith('.md') ? target : `${target}.md`))]
  return { path, question, answer, evidence }
}

export async function scanInsights(reader: InsightReader, workflows: WorkflowSummary[], brief: DailyBrief | null, humanVideoNotes: InsightNote[]) {
  const videos = await scanVideos(reader, humanVideoNotes)
  const health = await scanHealth(reader, workflows)
  const reviews = (brief?.reviews ?? []).map(reviewCard).filter(card => card !== null)
  return { videos, health, reviews }
}
