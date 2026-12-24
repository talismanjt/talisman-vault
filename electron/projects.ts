import { realpath } from 'node:fs/promises'
import { posix } from 'node:path'
import { taskStatuses, type PlannerProject, type PlannerProjectTasks, type TaskStatus, type VaultDiagnostic, type VaultTask, type WorkflowSummary } from '../shared/contracts.js'
import { markdownProse } from '../shared/markdown.js'
import { buildInventory, type IndexedNote } from './inventory.js'

const labelLimit = 160
const projectRoot = '01 Machine/Projects'

/** The first real paragraph after frontmatter and headings. */
export function projectPurpose(content: string) {
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || /^(project|status|updated|kind|tags):/.test(line)) continue
    const sentence = /^(.+?[.!?])(?:\s|$)/.exec(line)?.[1] ?? line
    return sentence.slice(0, labelLimit)
  }
  return ''
}

const sections: [keyof PlannerProjectTasks, RegExp][] = [
  ['now', /^##\s+Now\s*$/i],
  ['next', /^##\s+Next\s*$/i],
  ['blocked', /^##\s+Blocked(?:\s*\/\s*needs owner)?\s*$/i],
  ['done', /^##\s+Done\s*$/i],
]

/** Parses the Tasks.md index groups into display labels. */
export function projectTasks(content: string): PlannerProjectTasks {
  const tasks: PlannerProjectTasks = { now: [], next: [], blocked: [], done: [] }
  let current: keyof PlannerProjectTasks | null = null
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (/^##\s/.test(line)) {
      current = sections.find(([, pattern]) => pattern.test(line))?.[0] ?? null
      continue
    }
    if (!current || !/^[-*]\s+/.test(line)) continue
    const item = line.replace(/^[-*]\s+/, '')
    const link = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(item)
    const label = (link?.[2] ?? link?.[1] ?? item).split('/').at(-1)?.trim() ?? ''
    if (label) tasks[current].push(label)
  }
  return tasks
}

const groupFor = { Now: 'now', Next: 'next', Blocked: 'blocked', Done: 'done' } as const
type IndexEntry = { status?: TaskStatus; alias?: string }

export function indexStatus(line: string) {
  const group = sections.find(([, pattern]) => pattern.test(line.trim()))?.[0]
  return taskStatuses.find(value => groupFor[value] === group)
}

// Only move complete, single-line links. A link we cannot parse may already
// point at the task, so the writer must not insert a second entry by default.
const indexLink = /(?<!\\)\[\[([^[\]|]+)(?:\|([^[\]]*))?\]\]|(?<![\\[])\[([^[\]]*)\]\([ \t]*(?:<([^<>]+)>|((?:[^\s<>\\()]|\([^\s<>\\()]*\))+))(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*\)/g
const unsupportedLink = /(?<!\\)\[\[|\]\(|\[[^[\]]+\]:[ \t]*/

/** Use exactly the reader's resolution rules when relocating an index entry. */
export function taskLinks(base: string, body: string, candidates: ReadonlySet<string>) {
  const links: Array<IndexEntry & { line: number; path?: string; target: string; raw: string }> = []
  const names = new Map<string, string | null>()
  for (const path of candidates) {
    const file = posix.basename(path)
    names.set(file, names.has(file) ? null : path)
  }
  function resolve(target: string, wiki: boolean) {
    const file = target.endsWith('.md') ? target : `${target}.md`
    // A bare Markdown URL is relative to Tasks.md. Only a wikilink can
    // identify a nested task by its short name.
    if (!file.includes('/')) return wiki ? names.get(file) : undefined
    const path = file.startsWith(`${base}/`) ? file : `${base}/${file.replace(/^\.\//, '')}`
    return candidates.has(path) ? path : undefined
  }
  let uncertain = false
  let status: TaskStatus | undefined
  const lines = markdownProse(body, true).split(/\r?\n/)
  for (const [number, raw] of lines.entries()) {
    const line = raw.trim().replace(/`[^`]*`/g, '')
    if (/^##?\s/.test(line)) status = indexStatus(line)
    let end = 0
    for (const link of line.matchAll(indexLink)) {
      if (unsupportedLink.test(line.slice(end, link.index))) uncertain = true
      end = link.index + link[0].length
      const wiki = link[1] !== undefined
      let target = link[1]?.trim()
      if (!wiki) {
        const url = (link[4] ?? link[5]).trim()
        if (/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(url)) continue
        const file = url.split(/[?#]/, 1)[0]
        try { target = decodeURIComponent(file) } catch { uncertain = true; continue }
        if (!/\.md$/i.test(target) && !/tasks\//i.test(target)) continue
      }
      if (!target || target.startsWith('#')) continue
      if (!target.includes('Tasks/') && /^(?:Context|Activity|Decisions|Tasks)(?:\.md)?(?:#.*)?$/i.test(posix.basename(target))) continue
      const fragment = wiki ? target.indexOf('#') : -1
      const taskPath = resolve(target, wiki) ?? (fragment > 0 ? resolve(target.slice(0, fragment).trim(), wiki) : undefined)
      links.push({ path: taskPath ?? undefined, target, line: number, status,
        alias: (link[2] ?? link[3])?.trim(), raw: link[0] })
    }
    if (unsupportedLink.test(line.slice(end))) uncertain = true
  }
  return { links, lines, uncertain }
}

function taskOrder(base: string, body: string, candidates: Map<string, IndexedNote>, issues: VaultDiagnostic[]) {
  const ordered = new Map<string, IndexEntry>()
  let unresolved = 0
  let duplicates = 0
  const path = `${base}/Tasks.md`
  for (const { path: taskPath, target, status, alias } of taskLinks(base, body, new Set(candidates.keys())).links) {
    if (!taskPath) {
      if (status || target.includes('Tasks/')) unresolved++
    } else if (ordered.has(taskPath)) {
      duplicates++
    } else ordered.set(taskPath, { status, alias })
  }
  if (unresolved) issues.push({ path, kind: 'unresolved', reason: `Missing, ambiguous or out-of-project task links: ${unresolved}.` })
  if (duplicates) issues.push({ path, kind: 'conflict', reason: `Duplicate task links: ${duplicates}. Using the first position.` })
  return ordered
}

/** Resolve once so Planner, Kanban and the project list share order and authority. */
export async function resolveProjects(inventory: Awaited<ReturnType<typeof buildInventory>>, workflows: WorkflowSummary[]) {
  const { documents, diagnostics } = inventory
  const byProject = new Map<string, Map<string, IndexedNote>>()
  for (const [path, item] of documents) {
    const name = /^01 Machine\/Projects\/([^/]+)\/Tasks\/.+\.md$/.exec(path)?.[1]
    if (!name) continue
    const candidates = byProject.get(name) ?? new Map<string, IndexedNote>()
    candidates.set(path, item)
    byProject.set(name, candidates)
  }
  const plannerProjects: PlannerProject[] = []
  const tasks: VaultTask[] = []
  for (const entry of await inventory.entries(projectRoot)) {
    if (!entry.isDirectory()) continue
    const name = entry.name
    const base = `${projectRoot}/${name}`
    const paths: NonNullable<PlannerProject['paths']> = {}
    for (const key of ['Context', 'Activity', 'Decisions', 'Tasks'] as const) {
      const path = `${base}/${key}.md`
      if (documents.has(path)) paths[key] = path
    }
    const candidates = byProject.get(name) ?? new Map<string, IndexedNote>()
    const issues: VaultDiagnostic[] = []
    if (!paths.Context) issues.push({ path: `${base}/Context.md`, kind: 'missing-context', reason: `${name} has no readable Context.md.` })
    if (!Object.keys(paths).length && !candidates.size) {
      diagnostics.push(...issues)
      continue
    }
    const indexNote = documents.get(`${base}/Tasks.md`)
    const index = indexNote?.record.body ?? ''
    const context = documents.get(`${base}/Context.md`)
    const writable = context && !context.invalid && (context.properties.project ?? name) === name && !indexNote?.invalid
    const indexRevision = writable ? indexNote?.taskRevision : undefined
    const ordered = taskOrder(base, index, candidates, issues)
    const grouped: PlannerProjectTasks = { now: [], next: [], blocked: [], done: [] }
    const taskPaths: string[] = []
    const matching = workflows.filter(item => item.project === name)
    const workflow = matching.length === 1 ? matching[0].path : undefined
    for (const path of new Set([...ordered.keys(), ...candidates.keys()])) {
      const { record, properties, invalid, taskRevision } = candidates.get(path)!
      const status = properties.status === 'Blocked / needs owner' ? 'Blocked' : taskStatuses.find(value => value === properties.status)
      if (invalid || properties.kind !== 'task' || properties.project !== name || !status) {
        if (!invalid) issues.push({ path, kind: 'invalid-metadata', reason: 'Expected kind: task, a matching project and a supported task status. Open as a note to review.' })
        continue
      }
      const source = ordered.get(path)
      if (source?.status && source.status !== status) {
        issues.push({ path, kind: 'conflict', reason: `Tasks.md lists ${source.status}. Using ${status} from the task note.` })
      }
      if (source?.alias && source.alias !== record.title) {
        issues.push({ path, kind: 'conflict', reason: 'The Tasks.md alias differs from the task heading. Using the task heading.' })
      }
      grouped[groupFor[status]].push(record.title)
      taskPaths.push(path)
      tasks.push({ ...record, project: name, status, workflow, revision: taskRevision,
        ...(source?.status ? { indexStatus: source.status } : {}),
        ...(source?.alias ? { indexAlias: source.alias } : {}),
        ...(!source ? { unlisted: true } : {}),
      })
    }
    diagnostics.push(...issues)
    const purpose = projectPurpose(documents.get(`${base}/Context.md`)?.record.body ?? '')
    plannerProjects.push({ name, purpose, tasks: grouped, paths, taskPaths, issues, indexRevision })
  }
  // Only indexed project folders can become context. Never open a shortcut-supplied path.
  const indexed = new Map(plannerProjects.map(project => [project.name, project]))
  for (const [path, { properties, record, invalid }] of documents) {
    if (!/^01 Machine\/Coding Projects\/[^/]+\.md$/.test(path) || invalid) continue
    const name = properties.project
    if (properties.kind !== 'coding-project' || typeof name !== 'string' || !name || /[/\\|[\]#]/.test(name)) {
      diagnostics.push({ kind: 'invalid-metadata', path, reason: 'Expected a coding-project shortcut and one project name.' })
      continue
    }
    const target = `${projectRoot}/${name}/Context`
    const links = markdownProse(record.body).replace(/`[^`\n]*`/g, '').matchAll(/(?<!\\)\[\[([^[\]|\n]+)(?:\|[^[\]\n]*)?\]\]/g)
    const matches = [...links].some(([, link]) => link === target || link === `${target}.md`)
    const project = indexed.get(name)
    if (!matches || (properties.context !== undefined && properties.context !== `[[${target}]]`)) {
      diagnostics.push({ kind: 'invalid-metadata', path, reason: 'The shortcut must link to its own full project Context path.' })
    } else if (!project?.paths?.Context) {
      diagnostics.push({ kind: 'missing-project', path, reason: 'The linked project has no available Context.md.' })
    } else if (path !== `01 Machine/Coding Projects/${name}.md`) {
      diagnostics.push({ kind: 'conflict', path, reason: 'Use one shortcut named exactly after the project. This copy was ignored.' })
    } else if (documents.get(project.paths.Context)?.invalid ||
        (documents.get(project.paths.Context)?.properties.project ?? name) !== name) {
      diagnostics.push({ kind: 'invalid-metadata', path, reason: 'Review the project name in Context.md. It must match its folder.' })
    } else project.codingPath = path
  }
  return { plannerProjects, tasks }
}

/** Standalone compatibility entry point; the desktop app uses the current scan instead. */
export async function scanProjects(root: string): Promise<PlannerProject[]> {
  const inventory = await buildInventory(await realpath(root), true)
  return (await resolveProjects(inventory, [])).plannerProjects
}
