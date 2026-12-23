import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { PlannerProject, PlannerProjectTasks } from '../shared/contracts.js'

const fileLimit = 256 * 1024
const taskLimit = 50
const labelLimit = 160

function clipped(value: string) {
  return value.slice(0, fileLimit)
}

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
    if (label && tasks[current].length < taskLimit) tasks[current].push(label.slice(0, labelLimit))
  }
  return tasks
}

/** Lists Machine projects that have a Context.md, with read-only task context. */
export async function scanProjects(root: string): Promise<PlannerProject[]> {
  const base = join(root, '01 Machine', 'Projects')
  const entries = await readdir(base, { withFileTypes: true }).catch(() => [])
  const projects: PlannerProject[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const folder = join(base, entry.name)
    const context = await readFile(join(folder, 'Context.md'), 'utf8').catch(() => null)
    if (context === null) continue
    const taskFile = await readFile(join(folder, 'Tasks.md'), 'utf8').catch(() => '')
    projects.push({
      name: entry.name,
      purpose: projectPurpose(clipped(context)),
      tasks: projectTasks(clipped(taskFile)),
    })
  }
  return projects.sort((a, b) => a.name.localeCompare(b.name))
}
