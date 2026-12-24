import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { basename, join, posix, resolve } from 'node:path'
import type { DailyBrief, PlanningKind, PlanningSource, ProjectGraph, VaultNote, VaultSnapshot, WorkflowSummary } from '../shared/contracts.js'
import { booksFolder, readBooks, readReadingLogs, type BookSource } from './books.js'
import { humanVideoFolder, scanInsights, type InsightNote } from './insights.js'
import { buildInventory, readBoundedFile, readPlanningFile } from './inventory.js'
import { parsePlanningDraft, planningBody, planningId, planningRevision, planningRoot, planningWorkspaces } from './planning.js'
import { compareManifest, readProjectGraph } from './project-graphs.js'
import { resolveProjects } from './projects.js'

export { knownNoteUri } from './inventory.js'

const projects = '01 Machine/Projects'
const intelligence = `${projects}/Machine Intelligence`
const briefs = `${intelligence}/Briefs`
const workflows = '01 Machine/Workflows'

async function lastIntake(root: string): Promise<VaultSnapshot['lastIntake']> {
  try {
    const bytes = await readBoundedFile(root, `${workflows}/YouTube Import/.last-intake.json`, 1024)
    const { version, at, day, entries, pending } = JSON.parse(bytes.toString('utf8'))
    if (version !== 1 || typeof at !== 'string' || new Date(at).toISOString() !== at || Date.parse(at) > Date.now()
      || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(day).toISOString().slice(0, 10) !== day
      || !Number.isSafeInteger(entries) || entries < 0 || !Number.isSafeInteger(pending) || pending < 0 || pending > entries) return
    return { at, day, entries, pending }
  } catch { return undefined }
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

export async function scanVault(chosenRoot: string) {
  const root = await validateVault(chosenRoot)
  const inventory = await buildInventory(root)
  const { entries, note, documents, diagnostics } = inventory

  const workflowRecords: WorkflowSummary[] = []
  for (const entry of await entries(workflows)) {
    if (!entry.isDirectory()) continue
    const path = `${workflows}/${entry.name}/README.md`
    const info = await note(path)
    if (!info) continue
    const { body } = info.record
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

  const { plannerProjects, tasks } = await resolveProjects(inventory, workflowRecords)
  // Registration is separate from shortcut membership. Never follow checkout paths.
  const register = documents.get('01 Machine/Engineering/Coding Projects.md')?.record.body ?? ''
  const coding = new Map(plannerProjects.filter(item => item.codingPath).map(item => [item.name, item]))
  for (const line of register.split(/\r?\n/)) {
    const row = /^\| `[^`]+` \| \[\[01 Machine\/Projects\/([^/|]+)\/Context\|\1\]\] \| (Ready|Blocked) \|$/.exec(line)
    if (!row) continue
    const item = coding.get(row[1])
    if (item && item.checkoutStatus !== 'Blocked') item.checkoutStatus = row[2] === 'Ready' ? 'Ready' : 'Blocked'
  }
  const projectGraphs: ProjectGraph[] = []
  const checksums = new Map<string, Map<string, string>>()
  for (const [path, note] of documents) {
    if (!note.graphChecksum) continue
    const name = path.split('/')[2]
    const files = checksums.get(name) ?? new Map<string, string>()
    files.set(path.slice(projects.length + name.length + 2), note.graphChecksum)
    checksums.set(name, files)
  }
  let graphBudget = 16 * 1024 * 1024
  for (const project of plannerProjects) {
    if (!project.paths?.Context) continue
    const base = `${projects}/${project.name}`
    if (graphBudget <= 0) {
      diagnostics.push({ path: base, kind: 'limit', reason: 'Optional graph data reached the 16 MiB limit. Notes remain indexed.' })
      break
    }
    try {
      const graph = await readProjectGraph(project.name, base, async (path, limit) => {
        const bytes = await readBoundedFile(root, path, Math.min(limit, graphBudget))
        graphBudget -= bytes.length
        return bytes
      }, async path => {
        if (!documents.has(path)) throw new Error('Not indexed')
      })
      if (graph) projectGraphs.push(graph)
      else diagnostics.push({ path: base, kind: 'unavailable', reason: 'No indexed notes matched this project graph.' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        diagnostics.push({ path: base, kind: 'unavailable', reason: 'Optional project graph could not be read. Notes remain indexed.' })
      }
    }
  }

  // Optional comparisons use only the remaining budget after loading graph evidence.
  for (const graph of projectGraphs) {
    const files = checksums.get(graph.project)
    if (!files || !graphBudget) continue
    try {
      const path = `${projects}/${graph.project}/graphify-out/manifest.json`
      const bytes = await readBoundedFile(root, path, Math.min(512 * 1024, graphBudget))
      graphBudget -= bytes.length
      graph.manifest = compareManifest(bytes, files)
    } catch { graph.manifest = 'unknown' }
  }

  const humanNotes: VaultNote[] = []
  const machineNotes: VaultNote[] = []
  const bookSources: BookSource[] = []
  const humanVideoNotes: InsightNote[] = []
  const planningSources: PlanningSource[] = []
  for (const [path, item] of documents) {
    if (path.startsWith('01 Machine/')) {
      machineNotes.push(item.record)
      continue
    }
    humanNotes.push(item.record)
    if (!/\.md$/i.test(path)) continue
    const { body, tags = [] } = item.record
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
      ?? (/^Tags:.*\[\[(?:Software Projects|Projects)\]\]/m.test(body) ? 'Project' : undefined)
    if (kind) {
      planningSources.push({
        path, kind, title: item.record.title, detail: item.record.title,
        status: property('status'), due: property('due'), priority: property('priority'), cost: property('estimated_cost'),
      })
    }
    const checklist = body.replace(/^[ \t]*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, '')
    for (const checkbox of checklist.matchAll(/^[ \t]*[-*+] \[([ xX])\] (\S[^\r\n]*)/gm)) {
      if (checkbox[1] !== ' ') continue
      planningSources.push({ path, kind: 'Task', title: checkbox[2].trim(), detail: `Checklist in ${item.record.title}` })
    }
  }

  const planning: VaultSnapshot['planning'] = { Human: [], Machine: [] }
  const projectPaths = new Set(plannerProjects.map(project => `${projects}/${project.name}`))
  for (const workspace of planningWorkspaces) {
    const directory = `${planningRoot}/${workspace}`
    for (const entry of await entries(directory)) {
      const id = basename(entry.name, '.md')
      if (!entry.isFile() || !entry.name.endsWith('.md') || !planningId.test(id)) continue
      const path = `${directory}/${entry.name}`
      const parsed = documents.get(path)
      if (!parsed || parsed.invalid || parsed.plannerText === undefined) continue
      const text = parsed.plannerText
      try {
        if (parsed.properties.planner !== true) throw new Error()
        const { horizon, goalDate, topicTags, scheduledDay } = parsed.properties
        const draft = parsePlanningDraft({
          ...parsed.properties, body: planningBody(text),
          horizon: horizon === '' ? undefined : horizon ?? undefined,
          goalDate: goalDate === '' ? undefined : goalDate ?? undefined,
          scheduledDay: scheduledDay === '' ? undefined : scheduledDay ?? undefined,
          topicTags: topicTags === '' ? undefined : topicTags ?? undefined,
        })
        planning[workspace].push({ ...draft, id, path, revision: planningRevision(text) })
        if (draft.linkedProject && !projectPaths.has(draft.linkedProject)) {
          diagnostics.push({ path, kind: 'unresolved', reason: 'Linked project is unavailable. Edit the card to relink it.' })
        }
        if (draft.source && !documents.has(draft.source)) {
          diagnostics.push({ path, kind: 'unresolved', reason: 'Linked planner source is missing or unavailable.' })
        }
      } catch {
        diagnostics.push({ path, kind: 'invalid-metadata', reason: 'Invalid planner fields. The document is still readable.' })
      }
    }
  }

  let brief: DailyBrief | null = null
  for (const entry of (await entries(briefs)).reverse()) {
    if (!entry.isFile() || !/^\d{4}-\d{2}-\d{2}\.md$/.test(entry.name)) continue
    const item = await note(`${briefs}/${entry.name}`)
    if (!item || item.properties.date !== basename(entry.name, '.md')) continue
    const section = async (heading: RegExp, folder: string) => {
      const lines = item.record.body.split(/\r?\n/)
      const start = lines.findIndex(line => heading.test(line))
      const results: VaultNote[] = []
      const seen = new Set<string>()
      if (start === -1) return results
      for (const line of lines.slice(start + 1)) {
        if (line.startsWith('## ')) break
        for (const link of linkTargets(line)) {
          const exact = resolveLink(item.record.path, link)
          const path = documents.has(exact) ? exact : resolveLink(item.record.path, link.split('#')[0])
          if (seen.has(path) || !path.startsWith(`${intelligence}/${folder}/`) || path.endsWith('/Index.md')) continue
          seen.add(path)
          const linked = await note(path)
          if (linked) results.push(linked.record)
          else if (!link.startsWith('01 Machine/')) {
            diagnostics.push({ path: item.record.path, kind: 'unresolved', reason: `Missing ${folder} reference in the daily brief.` })
          }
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
  const books = readBooks(bookSources)
  const snapshot: VaultSnapshot = {
    lastIntake: await lastIntake(root),
    vaultId: createHash('sha256').update(root).digest('hex'),
    vaultName: basename(resolve(root)),
    scannedAt: new Date().toISOString(),
    unavailable: diagnostics.filter(issue => ['unavailable', 'oversized', 'invalid-metadata', 'limit'].includes(issue.kind)).length,
    diagnostics,
    tasks,
    humanNotes,
    machineNotes,
    plannerProjects,
    workflows: workflowRecords,
    brief,
    books,
    readingLogs: readReadingLogs(bookSources, books, [...humanNotes, ...machineNotes]),
    planning,
    planningSources,
    projectGraphs,
    ...insights,
  }
  const notes = new Set(documents.keys())
  return { root, snapshot, notes, plannerProjects, readPlanning: (path: string) => readPlanningFile(root, path) }
}
