import type { HealthCheck, VaultSnapshot } from '../../../shared/contracts.js'
import { markdownProse } from '../../../shared/markdown.js'
import { validDay } from '../today/records'

export type RecordView = 'scripts' | 'schedules' | 'history'

export interface OperationRecord {
  path: string
  title: string
  source: string
  detail: string
  date?: string
  status?: HealthCheck['status']
  references?: string[]
}

export function noteField(value: string | null) {
  return value?.trim().replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1') || undefined
}

const runFolder = '01 Machine/Projects/Machine Intelligence/Runs/'

export function isRunReport(check: HealthCheck) {
  return check.name === 'Machine Intelligence' && validDay(check.date) && check.path === `${runFolder}${check.date}.md`
}

function history({ workflows, health, machineNotes }: VaultSnapshot) {
  // Health also includes unrelated system checks and copies of README results.
  // Keep one entry per source, not one entry per presumed execution.
  const records = new Map<string, OperationRecord>()
  const checks = new Map(health.map(check => [check.path, check]))
  for (const workflow of workflows) {
    const lastRun = noteField(workflow.lastRun)
    if (!lastRun) continue
    const check = checks.get(workflow.path)
    const day = /^(\d{4}-\d{2}-\d{2})(?=$|[T\s])/.exec(lastRun)?.[1]
    records.set(workflow.path, {
      path: workflow.path, title: workflow.title, source: 'Workflow note · Last run',
      date: validDay(day) ? day : undefined, detail: lastRun,
      status: check?.name === workflow.title && check.date === day ? check.status : undefined,
    })
  }
  for (const check of health) {
    if (!isRunReport(check)) continue
    records.set(check.path, {
      path: check.path, title: check.name, source: 'Run report', date: check.date,
      detail: check.detail, status: check.status,
    })
  }
  // Only the latest validated result is available in health. Older indexed
  // notes have a document date, but no verified outcome or start time.
  for (const note of machineNotes ?? []) {
    if (!note.path.startsWith(runFolder) || records.has(note.path)) continue
    const date = note.path.slice(runFolder.length, -3)
    if (!note.path.endsWith('.md') || !validDay(date) || note.properties?.project !== 'Machine Intelligence'
      || note.title !== `Machine Intelligence run — ${date}`) continue
    records.set(note.path, {
      path: note.path, title: 'Machine Intelligence', source: 'Run note · Document date', date,
      detail: 'No indexed result for this note. Open the source to check it.',
    })
  }
  return [...records.values()].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.path.localeCompare(b.path))
}

function scriptReferences(body: string) {
  // Only standalone, inline-code filenames. Never interpret a command, expand
  // an argument, resolve a file or treat a mention as a runnable mapping.
  const references = new Set<string>()
  for (const [, name] of markdownProse(body).matchAll(/`([^`\r\n]+)`/g)) {
    if (/^(?:01 Machine\/Scripts\/)?(?:[\w-]+\/)*[\w-][\w.-]*\.(?:py|sh|zsh|js|mjs|cjs|ts|rb|ps1)$/i.test(name)) {
      references.add(name)
    }
  }
  return [...references]
}

export function operationRecords(snapshot: VaultSnapshot, view: RecordView): OperationRecord[] {
  if (view === 'history') return history(snapshot)
  if (view === 'schedules') return snapshot.workflows.map(workflow => ({
    path: workflow.path, title: workflow.title, source: workflow.project,
    detail: noteField(workflow.schedule) ?? 'No schedule indexed.',
  }))
  const notes = new Map(snapshot.machineNotes?.filter(note => note.path.startsWith('01 Machine/Workflows/'))
    .map(note => [note.path, note.body]))
  return snapshot.workflows.map(workflow => {
    const references = scriptReferences(notes.get(workflow.path) ?? workflow.steps?.join('\n') ?? '')
    return {
      path: workflow.path, title: workflow.title, source: workflow.project, references,
      detail: references.length ? 'Mentioned in the workflow note' : 'No standalone script filename indexed.',
    }
  })
}
