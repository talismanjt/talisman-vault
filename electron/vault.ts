import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, join, posix, resolve, sep } from 'node:path'
import { parseDocument } from 'yaml'
import { taskStatuses, type DailyBrief, type PlanningKind, type PlanningSource, type ProjectGraph, type TaskStatus, type VaultNote, type VaultSnapshot, type VaultTask, type WorkflowSummary } from '../shared/contracts.js'
import { booksFolder, readBooks, type BookSource } from './books.js'
import { humanVideoFolder, scanInsights, type InsightNote } from './insights.js'
import { noteTags } from './note-tags.js'
import { parsePlanningDraft, planningBody, planningId, planningRevision, planningRoot, planningWorkspaces } from './planning.js'
import { maxProjectGraphs, readProjectGraph } from './project-graphs.js'

const projects = '01 Machine/Projects'
const intelligence = `${projects}/Machine Intelligence`
const briefs = `${intelligence}/Briefs`
const workflows = '01 Machine/Workflows'
const maxNoteBytes = 512 * 1024
const ignored = /^(?:\.|graphify-out$|(?:\d+ - )?templates$|automation$|AGENTS\.md$|GRAPH_REPORT\.md$|(?:api[-_ ]?keys?|credentials?|secrets?|tokens?)(?:\.md)?$)/i

function frontmatter(text: string) {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!match) return { properties: {}, body: text.trim(), invalid: text.startsWith('---\n') }
  const document = parseDocument(match[1], { schema: 'core' })
  try {
    const data: unknown = document.errors.length ? null : document.toJS({ maxAliasCount: 0 })
    const valid = data !== null && typeof data === 'object' && !Array.isArray(data)
    return {
      properties: valid ? data as Record<string, unknown> : {},
      body: text.slice(match[0].length).trim(),
      invalid: !valid,
    }
  } catch {
    return { properties: {}, body: text.slice(match[0].length).trim(), invalid: true }
  }
}

function titleFrom(path: string, body: string) {
  return /^# (.+)$/m.exec(body)?.[1].trim() ?? posix.basename(path, '.md')
}

function normalStatus(status: unknown): TaskStatus | undefined {
  if (status === 'Blocked / needs owner') return 'Blocked'
  return taskStatuses.find(value => value === status)
}

function linkTargets(text: string) {
  return [...text.matchAll(/\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/g)].map(match => match[1].trim())
}

function resolveLink(from: string, target: string) {
  const path = /^(00 Human|01 Machine)\//.test(target)
    ? target
    : posix.normalize(posix.join(posix.dirname(from), target))
  return path.endsWith('.md') ? path : `${path}.md`
}

export async function validateVault(path: string) {
  const root = await realpath(path)
  for (const side of ['00 Human', '01 Machine']) {
    const entry = await lstat(join(root, side))
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Choose a TalismanTimpac vault with 00 Human and 01 Machine folders.')
  }
  return root
}

export async function knownNoteUri(root: string, path: string) {
  const absolute = join(root, path)
  if (!/^(00 Human|01 Machine)\//.test(path) || !path.endsWith('.md') ||
      path.split('/').some(segment => !segment || ignored.test(segment)) ||
      !absolute.startsWith(`${root}${sep}`) || await realpath(absolute) !== absolute ||
      !(await lstat(absolute)).isFile()) {
    throw new Error('That note is outside the vault or moved. Refresh the vault and try again.')
  }
  return `obsidian://open?path=${encodeURIComponent(absolute)}`
}

async function readBoundedFile(root: string, path: string, maxBytes: number) {
  const absolute = join(root, path)
  if (!absolute.startsWith(`${root}${sep}`) || await realpath(absolute) !== absolute) throw new Error('Untrusted file')
  const file = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    const byPath = await lstat(absolute)
    if (!stat.isFile() || stat.size > maxBytes || stat.dev !== byPath.dev || stat.ino !== byPath.ino ||
        await realpath(absolute) !== absolute) throw new Error('Unsupported or moved file')
    const bytes = Buffer.allocUnsafe(maxBytes + 1)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset > maxBytes) throw new Error('File exceeds size limit')
    return bytes.subarray(0, offset)
  } finally {
    await file.close()
  }
}

export async function scanVault(chosenRoot: string) {
  const root = await validateVault(chosenRoot)
  let unavailable = 0

  async function entries(path: string, optional = false) {
    try {
      const absolute = join(root, path)
      if (await realpath(absolute) !== absolute) throw new Error('Untrusted directory')
      return (await readdir(absolute, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
    } catch (error) {
      if (!optional || (error as NodeJS.ErrnoException).code !== 'ENOENT') unavailable++
      return []
    }
  }

  async function read(path: string, optional = false): Promise<string | null> {
    if (!path.endsWith('.md') || !/^(00 Human|01 Machine)\//.test(path) ||
        path.split('/').some(segment => !segment || ignored.test(segment))) return null
    try {
      return (await readBoundedFile(root, path, maxNoteBytes)).toString('utf8')
    } catch (error) {
      if (!optional || (error as NodeJS.ErrnoException).code !== 'ENOENT') unavailable++
      return null
    }
  }

  async function note(path: string, optional = false) {
    const text = await read(path, optional)
    if (text === null) return null
    const parsed = frontmatter(text)
    const record = { path, title: titleFrom(path, parsed.body), body: parsed.body }
    return { ...parsed, record }
  }

  async function markdownPaths(dir: string, optional = false): Promise<string[]> {
    const paths: string[] = []
    for (const entry of await entries(dir, optional)) {
      if (ignored.test(entry.name)) continue
      const path = `${dir}/${entry.name}`
      if (entry.isDirectory()) paths.push(...await markdownPaths(path))
      if (entry.isFile() && entry.name.endsWith('.md')) paths.push(path)
    }
    return paths
  }

  const workflowRecords: WorkflowSummary[] = []
  for (const entry of await entries(workflows, true)) {
    if (!entry.isDirectory() || ignored.test(entry.name)) continue
    const path = `${workflows}/${entry.name}/README.md`
    const info = await note(path, true)
    if (!info) continue
    const body = info.body
    const project = /\*\*Owning project:\*\* \[\[01 Machine\/Projects\/([^/]+)\/Context(?:[|\]])/.exec(body)?.[1]
      ?? entry.name
    const field = (name: string) => new RegExp(`^- \\*\\*${name}:\\*\\* (.+)$`, 'm').exec(body)?.[1].trim() ?? null
    const schedule = body.split(/\r?\n/).find(line => (
      /^Run at the top of each hour /.test(line) || /^The OpenCode automation .+ is active for /.test(line)
    ))?.trim() ?? null
    const procedure = body.split(/^## Steps[ \t]*$/m)[1]?.split(/^## /m)[0] ?? ''
    const steps = [...procedure.matchAll(/^\d+\. (.+)$/gm)].map(match => match[1].trim())
    workflowRecords.push({ path, project, title: info.record.title, status: field('Status'), lastRun: field('Last run'), schedule, steps })
  }

  const tasks: VaultTask[] = []
  const projectGraphs: ProjectGraph[] = []
  let graphAttempts = 0
  for (const entry of await entries(projects, true)) {
    if (!entry.isDirectory() || ignored.test(entry.name)) continue
    const base = `${projects}/${entry.name}`
    if (!await note(`${base}/Context.md`, true)) continue
    if (graphAttempts++ < maxProjectGraphs) {
      try {
        const graph = await readProjectGraph(entry.name, base,
          (path, limit) => readBoundedFile(root, path, limit),
          path => knownNoteUri(root, path))
        if (graph) projectGraphs.push(graph)
        else unavailable++
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') unavailable++
      }
    }
    const indexPath = `${base}/Tasks.md`
    const index = await read(indexPath, true)
    const paths = await markdownPaths(`${base}/Tasks`, true)
    const available = new Set(paths)
    const ordered = new Set((index ? linkTargets(index) : []).flatMap(link => {
      const exact = resolveLink(indexPath, link)
      const withoutHeading = resolveLink(indexPath, link.split('#')[0])
      if (available.has(exact)) return [exact]
      return available.has(withoutHeading) ? [withoutHeading] : []
    }))
    for (const path of paths) ordered.add(path)
    const taskWorkflow = workflowRecords.filter(item => item.project === entry.name)
    for (const path of ordered) {
      const entryNote = await note(path)
      if (!entryNote) continue
      const { properties, invalid, record } = entryNote
      const status = normalStatus(properties.status)
      if (invalid || properties.kind !== 'task' || !status || properties.project !== entry.name) {
        unavailable++
        continue
      }
      const workflow = taskWorkflow.length === 1 ? taskWorkflow[0].path : undefined
      tasks.push({ ...record, project: entry.name, status, workflow })
    }
  }

  const humanNotes: VaultNote[] = []
  const bookSources: BookSource[] = []
  const humanVideoNotes: InsightNote[] = []
  const planningSources: PlanningSource[] = []
  for (const path of await markdownPaths('00 Human')) {
    const item = await note(path)
    if (!item) continue
    const tags = noteTags(item.body, item.properties.tags)
    humanNotes.push(tags.length ? { ...item.record, tags } : item.record)
    if (path.startsWith(`${booksFolder}/`)) bookSources.push({ ...item.record, properties: item.properties, tags })
    if (path.startsWith(`${humanVideoFolder}/`)) humanVideoNotes.push(item)
    if (/^00 Human\/\d+ - (?:Tags|Indexes|Source Material)\//.test(path)) continue
    const property = (name: string) => {
      const value = item.properties[name]
      if (typeof value === 'string') return value
      return typeof value === 'number' ? String(value) : ''
    }
    const folder = /^00 Human\/6 - Main Notes\/(Needs|Wants|Goals|Projects|Things)\//.exec(path)?.[1]
    const category = /^\[\[(Needs|Wants|Goals|Projects|Things)\]\]$/.exec(property('category'))?.[1]
    const kinds: Record<string, PlanningKind> = { Needs: 'Need', Wants: 'Want', Goals: 'Goal', Projects: 'Project', Things: 'Thing' }
    const kind = kinds[folder ?? category ?? '']
      ?? (/^Tags:.*\[\[(?:Software Projects|Projects)\]\]/m.test(item.body) ? 'Project' : undefined)
    if (kind) {
      planningSources.push({
        path, kind, title: item.record.title, detail: item.record.title,
        status: property('status'), due: property('due'), priority: property('priority'), cost: property('estimated_cost'),
      })
    }
    const checklist = item.body.replace(/^[ \t]*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, '')
    for (const checkbox of checklist.matchAll(/^[ \t]*[-*+] \[([ xX])\] (\S[^\r\n]*)/gm)) {
      if (checkbox[1] !== ' ') continue
      planningSources.push({ path, kind: 'Task', title: checkbox[2].trim(), detail: `Checklist in ${item.record.title}` })
    }
  }

  const planning: VaultSnapshot['planning'] = { Human: [], Machine: [] }
  for (const workspace of planningWorkspaces) {
    const directory = `${planningRoot}/${workspace}`
    for (const entry of await entries(directory, true)) {
      const id = basename(entry.name, '.md')
      if (!entry.isFile() || !entry.name.endsWith('.md') || !planningId.test(id)) continue
      const path = `${directory}/${entry.name}`
      const text = await read(path)
      if (text === null) continue
      const parsed = frontmatter(text)
      try {
        if (parsed.invalid || parsed.properties.planner !== true) throw new Error()
        const { horizon, goalDate, topicTags } = parsed.properties
        const draft = parsePlanningDraft({
          ...parsed.properties, body: planningBody(text),
          horizon: horizon === '' ? undefined : horizon ?? undefined,
          goalDate: goalDate === '' ? undefined : goalDate ?? undefined,
          topicTags: topicTags === '' ? undefined : topicTags ?? undefined,
        })
        planning[workspace].push({ ...draft, id, path, revision: planningRevision(text) })
      } catch {
        unavailable++
      }
    }
  }

  let brief: DailyBrief | null = null
  for (const entry of (await entries(briefs, true)).reverse()) {
    if (!entry.isFile() || !/^\d{4}-\d{2}-\d{2}\.md$/.test(entry.name)) continue
    const item = await note(`${briefs}/${entry.name}`)
    if (!item || item.properties.date !== basename(entry.name, '.md')) continue
    const section = async (heading: RegExp, folder: string) => {
      const lines = item.body.split(/\r?\n/)
      const start = lines.findIndex(line => heading.test(line))
      const results: VaultNote[] = []
      const seen = new Set<string>()
      if (start === -1) return results
      for (const line of lines.slice(start + 1)) {
        if (line.startsWith('## ')) break
        for (const link of linkTargets(line)) {
          const path = resolveLink(item.record.path, link.split('#')[0])
          if (seen.has(path) || !path.startsWith(`${intelligence}/${folder}/`) || path.endsWith('/Index.md')) continue
          seen.add(path)
          const linked = await note(path)
          if (linked) results.push(linked.record)
        }
      }
      return results
    }
    brief = {
      ...item.record,
      date: item.properties.date as string,
      reviews: await section(/^## Review due\s*$/, 'Cards'),
      connections: await section(/^## Connections\b/, 'Connections'),
    }
    break
  }

  const insights = await scanInsights({ entries, note }, workflowRecords, brief, humanVideoNotes)
  const snapshot: VaultSnapshot = {
    vaultId: createHash('sha256').update(root).digest('hex'),
    vaultName: basename(resolve(root)),
    scannedAt: new Date().toISOString(),
    unavailable,
    tasks,
    humanNotes,
    workflows: workflowRecords,
    brief,
    books: readBooks(bookSources),
    planning,
    planningSources,
    projectGraphs,
    ...insights,
  }
  const published = [...tasks, ...humanNotes, ...workflowRecords]
  const notes = new Set(published.map(item => item.path))
  if (brief) {
    for (const item of [brief, ...brief.reviews, ...brief.connections]) notes.add(item.path)
  }
  for (const item of insights.health) notes.add(item.path)
  for (const item of insights.videos) for (const path of item.sourcePaths ?? []) notes.add(path)
  for (const item of [...planning.Human, ...planning.Machine]) notes.add(item.path)
  for (const graph of projectGraphs) {
    for (const node of graph.nodes) notes.add(node.path)
    for (const edge of graph.edges) notes.add(edge.path)
  }
  return { root, snapshot, notes, readPlanning: (path: string) => read(path, true) }
}
