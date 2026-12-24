import { EmptyState, ErrorMessage } from '@/components/shared/feedback'
import { SearchField } from '@/components/shared/search-field'
import { MarkdownReceipt } from '@/components/shared/markdown-receipt'
import { ViewSwitch } from '@/components/shared/view-switch'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { CheckCircle2, Circle, CircleAlert, Clock3, ExternalLink, FileText, GripVertical, ListChecks, Plus, Undo2 } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { taskStatuses, type PlannerProject, type TaskChange, type TaskReceipt, type TaskStatus, type VaultSnapshot, type VaultTask } from '../../../shared/contracts.js'
import { NewTask, type TaskDraft } from './new-task'
import { markdownProse } from '../../../shared/markdown.js'
import type { Selection } from '@/lib/workspace'

const statusIcons = { Next: Circle, Now: Clock3, Blocked: CircleAlert, Done: CheckCircle2 }

interface StatusProps {
  status: TaskStatus
}

export function Status({ status }: StatusProps) {
  const Icon = statusIcons[status]
  return <span className="status-label" data-status={status}><Icon size={15} aria-hidden="true" />{status}</span>
}

interface BoardProps {
  snapshot: VaultSnapshot
  project: string
  onOpenSource: (path: string) => void
  selectedPath: string | undefined
  onSelect: (selection: Selection) => void
  onChangeTask: (input: TaskChange) => Promise<TaskReceipt>
  onRefresh: () => Promise<VaultSnapshot | null | undefined>
  busy: boolean
}

function ProjectContext({ item, onOpenSource }: { item: PlannerProject; onOpenSource: BoardProps['onOpenSource'] }) {
  const { codingPath } = item
  return <details className="project-context">
    <summary>Project context · {item.name}</summary>
    <p>{item.purpose || 'No purpose recorded.'}</p>
    {codingPath && <p className="muted">
      <strong>{item.checkoutStatus === 'Blocked' ? 'Source blocked' : item.checkoutStatus === 'Ready' ? 'Registered checkout' : 'Context only'}</strong>
      {item.localFolderName && ` · ${item.localFolderName} on this Mac`}.
      {!item.checkoutStatus && ' Register the checkout in Engineering/Coding Projects.md before using OpenCode.'}
      {item.checkoutStatus === 'Blocked' && ' Confirm the source folder before requesting code changes.'}
    </p>}
    <div className="project-actions">
      {(['Context', 'Tasks', 'Activity', 'Decisions'] as const).map(label => {
        const path = item.paths?.[label]
        return path && <Button key={label} onClick={() => onOpenSource(path)}>
          <ExternalLink />{label}<span className="sr-only"> in Obsidian</span>
        </Button>
      })}
      {codingPath && <Button onClick={() => onOpenSource(codingPath)}><ExternalLink />Coding shortcut</Button>}
    </div>
  </details>
}

function Checklist({ prose, todos, onOpen }: { prose: string; todos: boolean; onOpen: () => void }) {
  const steps = [...prose.matchAll(/^[ \t]*[-+*][ \t]+\[([ xX])\][ \t]+(\S[^\r\n]*)/gm)]
  if (!steps.length) return null
  const progress = `${steps.filter(([, mark]) => mark !== ' ').length}/${steps.length}`
  if (!todos) return <span className="task-progress muted"><ListChecks aria-hidden="true" size={15} />
    <span className="sr-only">Checklist · </span>{progress}</span>
  return <details className="project-checklist">
    <summary>Checklist · {progress}</summary>
    <ul>{steps.map(([, mark, text], index) => <li key={index}>
      {mark === ' ' ? 'Open' : 'Checked'} · <Button variant="link" onClick={onOpen}>
        {text}<span className="sr-only"> · Open task in Obsidian</span>
      </Button>
    </li>)}</ul>
  </details>
}

function responsibleAgent({ properties }: VaultTask, prose: string) {
  const agent = properties?.responsible_agent ?? properties?.agent ?? properties?.responsible_role
  if (typeof agent === 'string' && agent.trim()) return agent.trim()
  return /^(?:- )?(?:\*\*)?(?:Responsible (?:agent|role)|Agent)(?:\*\*)?:(?:\*\*)?[ \t]+(.+)$/im.exec(prose)?.[1]?.trim()
}

const views = ['Kanban', 'To-dos'] as const
const todoOrder = ['Now', 'Next', 'Blocked', 'Done'] as const

type Move = Extract<TaskChange, { kind: 'move' }>

function TaskMove({ task, move, locked, change }: {
  task: VaultTask
  move?: Move
  locked: boolean
  change: (input: Move) => void
}) {
  const id = useId()
  const [status, setStatus] = useState(task.status)
  const ready = status !== task.status && move && !locked
  return <form className="task-move" onSubmit={event => {
    event.preventDefault()
    if (ready && move) change({ ...move, status })
  }}>
    <span id={id} className="sr-only">{task.title} · {task.project} · {task.status} to {status}</span>
    <NativeSelect aria-label={`Status for ${task.title}`} data-status={status} disabled={!move || locked} value={status}
      title={move ? 'Choose a destination, then select Move' : 'Task or index revision unavailable. Refresh the vault.'}
      onChange={event => setStatus(event.target.value as TaskStatus)}>
      {taskStatuses.map(value => <option key={value}>{value}</option>)}
    </NativeSelect>
    <Button type="submit" aria-describedby={id} disabled={!ready} variant={ready ? 'primary' : 'ghost'}>Move</Button>
  </form>
}

export function ProjectBoard({ snapshot, project, selectedPath, onSelect, onOpenSource, busy, onChangeTask, onRefresh }: BoardProps) {
  const [view, setView] = useState<typeof views[number]>('Kanban')
  const [filter, setFilter] = useState({ project, query: '' })
  const [draft, setDraft] = useState<TaskDraft>()
  const [receipt, setReceipt] = useState<TaskReceipt>()
  const [reveal, setReveal] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [drag, setDrag] = useState<Move>()
  const [target, setTarget] = useState<TaskStatus>()
  const [choice, setChoice] = useState<{ project: string; query: string; status: TaskStatus }>()
  const board = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const showSaved = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<string | undefined>(undefined)
  const failedTrigger = useRef<Element | null>(null)
  const locked = busy || saving
  const todos = view === 'To-dos'
  const projects = snapshot.plannerProjects ?? []
  const byName = new Map(projects.map(row => [row.name, row]))
  const item = byName.get(project)
  const indexPath = item?.paths?.Tasks
  const writable = project ? !!item?.indexRevision : projects.some(row => row.indexRevision)
  const tasks = project ? snapshot.tasks.filter(task => task.project === project) : snapshot.tasks
  const query = filter.project === project ? filter.query : ''
  const term = query.trim().toLocaleLowerCase()
  const matches = term ? tasks.filter(task =>
    [task.title, task.project, task.body, responsibleAgent(task, task.body)].join('\n').toLocaleLowerCase().includes(term)) : tasks
  const saved = receipt && tasks.find(task => task.path === receipt.path && task.revision === receipt.revision)
  const hidden = saved && !matches.includes(saved)
  const visible = hidden && reveal ? [saved, ...matches] : matches
  const confirmation = saved ? `Saved “${saved.title}” · ${saved.status}` +
    (hidden ? reveal ? '. Shown outside your search.' : '. Hidden by your search.' : '') : ''
  const open = matches.filter(task => task.status !== 'Done').length
  const selected = visible.find(task => task.path === selectedPath)
  const lane = choice?.project === project && choice.query === query ? choice.status :
    selected?.status ?? todoOrder.find(status => visible.some(task => task.status === status)) ?? 'Next'

  function chooseLane(status: TaskStatus) {
    setChoice({ project, query, status })
  }

  function findCard(path: string) {
    return board.current?.querySelector<HTMLButtonElement>(`[data-task-path="${CSS.escape(path)}"]`)
  }

  function dismiss() {
    setReceipt(undefined)
    setReveal(false)
    const card = saved && !hidden && findCard(saved.path)
    if (card && card.getClientRects().length) card.focus()
    else search.current?.focus()
  }

  useLayoutEffect(() => {
    if (term) {
      const matches = board.current?.querySelector('details.lane:has(.task-card)')
      if (matches instanceof HTMLDetailsElement) matches.open = true
    }
    const path = pendingFocus.current ?? selectedPath
    if (!path) return
    const card = findCard(path)
    if (!card) {
      if (pendingFocus.current && showSaved.current) {
        pendingFocus.current = undefined
        showSaved.current.focus()
      }
      return
    }
    const done = card.closest('details')
    if (done) done.open = true
    if (pendingFocus.current && card.getClientRects().length) {
      pendingFocus.current = undefined
      card.focus()
    }
  }, [selectedPath, view, snapshot.tasks, receipt, term, lane, reveal])

  useLayoutEffect(() => {
    // A frame can run while React still has the submit button disabled.
    if (locked || !failedTrigger.current) return
    const trigger = failedTrigger.current
    failedTrigger.current = null
    if (document.activeElement !== document.body) return
    if (trigger instanceof HTMLElement && trigger !== document.body &&
      !trigger.matches(':disabled') && trigger.getClientRects().length) trigger.focus()
    else if (!draft) search.current?.focus()
  }, [locked, error, draft])

  function start(status: TaskStatus, trigger: HTMLButtonElement) {
    setError('')
    setDraft({ status, trigger, project, projects })
  }

  async function refreshDraft() {
    const updated = await onRefresh()
    if (updated?.vaultId !== snapshot.vaultId) {
      setError('Could not refresh this project. Check the vault and try again.')
      return
    }
    setDraft(current => current && { ...current, projects: updated.plannerProjects ?? [] })
    setError('')
  }

  async function change(input: TaskChange) {
    if (locked) return
    const trigger = document.activeElement
    setSaving(true)
    setError('')
    try {
      const result = await onChangeTask(input)
      pendingFocus.current = result.path
      if (receipt?.path !== result.path) setReveal(false)
      chooseLane(result.status)
      setReceipt(result)
      setDraft(undefined)
    } catch (cause) {
      failedTrigger.current = trigger
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        : 'Could not save the task. Refresh the vault and try again.')
    } finally {
      setSaving(false)
    }
  }

  function cancelDrag() {
    setDrag(undefined)
    setTarget(undefined)
  }

  function dropZone(status: TaskStatus) {
    const accepts = drag && drag.status !== status && !locked
    return {
      'data-drop-target': target === status,
      onDragOver(event: DragEvent) {
        if (!accepts || !event.dataTransfer.types.includes('application/x-vault-task')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setTarget(status)
      },
      onDragLeave(event: DragEvent) {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          setTarget(current => current === status ? undefined : current)
        }
      },
      onDrop(event: DragEvent) {
        if (!drag || !accepts || !event.dataTransfer.types.includes('application/x-vault-task')) return
        event.preventDefault()
        cancelDrag()
        void change({ ...drag, status })
      },
    }
  }

  function add(status: TaskStatus) {
    return <Button variant="ghost" size="icon" title={`Add task to ${status}`} aria-label={`Add task to ${status}`} disabled={locked || !writable}
      onClick={event => start(status, event.currentTarget)}><Plus /></Button>
  }

  return (
    <div className="project-overview" ref={board}>
      <div className="project-overview-toolbar">
        <ViewSwitch label="Project view" options={views} value={view} onChange={setView} />
        <SearchField ref={search} aria-label="Search tasks" placeholder="Search tasks…" value={query}
          onChange={event => { setFilter({ project, query: event.target.value }); setReveal(false) }} />
        <Button variant="primary" disabled={locked || !writable} onClick={event => start('Next', event.currentTarget)}>
          <Plus />New task
        </Button>
      </div>
      <div className="project-summary">
        {item && <ProjectContext key={item.name} item={item} onOpenSource={onOpenSource} />}
        {writable && !!tasks.length && <span className="board-move-help">Drag by the grip or choose a status and press Move.</span>}
        <p className="muted" role="status">{matches.length}{term && ` of ${tasks.length}`} {tasks.length === 1 ? 'task' : 'tasks'} · {open} open</p>
      </div>
      {!writable && <p className="muted">To edit tasks, choose a project with readable Context.md and Tasks.md files. Check vault scan issues, then refresh.</p>}
      <span className="sr-only" role="status" aria-atomic="true">{confirmation}</span>
      {receipt && saved && <MarkdownReceipt message={confirmation} path={receipt.path}
        kind="task" onOpen={onOpenSource} onDismiss={dismiss}>
        {hidden && <Button ref={showSaved} disabled={locked} onClick={() => {
          if (!reveal) {
            pendingFocus.current = saved.path
            chooseLane(saved.status)
          }
          setReveal(!reveal)
        }}>{reveal ? 'Hide again' : 'Show saved task'}</Button>}
        {receipt.undoToken && receipt.indexRevision === byName.get(saved.project)?.indexRevision &&
          <Button aria-disabled={locked || undefined} onClick={() => {
          if (!locked && receipt.undoToken) void change({ kind: 'undo', token: receipt.undoToken })
        }}><Undo2 />Undo move</Button>}
      </MarkdownReceipt>}
      {draft && <NewTask draft={draft} busy={locked} error={error} save={change} refresh={refreshDraft}
        close={() => { setDraft(undefined); setError('') }} />}
      {!draft && error && <ErrorMessage>{error}</ErrorMessage>}
      {!tasks.length && <div className="panel project-empty">
        <EmptyState>No task notes indexed for {project || 'this vault'}.{writable && ' Choose New task or add one in a lane.'}</EmptyState>
        {indexPath && <Button onClick={() => onOpenSource(indexPath)}><ExternalLink />Open Tasks in Obsidian</Button>}
      </div>}
      {!todos && <label className="project-lane-picker">Show lane
        <NativeSelect value={lane} onChange={event => chooseLane(event.target.value as TaskStatus)}>
          {taskStatuses.map(status => <option key={status} value={status}>
            {status} · {visible.filter(task => task.status === status).length}
          </option>)}
        </NativeSelect>
      </label>}
      {term && !visible.length ? <div className="project-actions">
        <EmptyState>No tasks match this search.</EmptyState>
        <Button onClick={() => { setFilter({ project, query: '' }); setReveal(false); search.current?.focus() }}>Clear search</Button>
      </div> : <div className={todos ? 'project-todos' : 'board'}>
        {(todos ? todoOrder : taskStatuses).map((status) => {
          const cards = visible.filter((task) => task.status === status)
          const count = <span className="count mono">{cards.length}</span>
          const list = cards.length ? <ul className="lane-cards">
            {cards.map(task => {
              const prose = markdownProse(task.body)
              const agent = responsibleAgent(task, prose)
              const indexRevision = byName.get(task.project)?.indexRevision
              const move: Move | undefined = task.revision && indexRevision
                ? { kind: 'move', path: task.path, status, revision: task.revision, indexRevision } : undefined
              return <li key={task.path} className="project-task" data-dragging={drag?.path === task.path}>
                <Button variant="item" className="task-card" aria-pressed={selectedPath === task.path} data-task-path={task.path}
                  aria-describedby={`lane-${status}`} onClick={() => onSelect({ kind: 'task', path: task.path })}>
                  <strong>{task.title}</strong>
                  {!project && <span className="project-tag">{task.project}</span>}
                  {agent && <span className="muted">Agent: {agent}</span>}
                  {!todos && <Checklist prose={prose} todos={false} onOpen={() => onOpenSource(task.path)} />}
                </Button>
                <div className="task-controls">
                  {move && !locked && <span className="task-grip" title="Drag to another lane" aria-hidden="true" draggable
                    onDragStart={event => {
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('application/x-vault-task', 'move')
                      setDrag(move)
                    }} onDragEnd={cancelDrag}><GripVertical size={16} /></span>}
                  <Button variant="ghost" className="task-file" title={`Open in Obsidian · ${task.path}`}
                    aria-label={`.md — Open ${task.title} task in Obsidian`} onClick={() => onOpenSource(task.path)}><FileText />.md</Button>
                  {todos && <Checklist prose={prose} todos onOpen={() => onOpenSource(task.path)} />}
                  <TaskMove key={`${task.revision}:${indexRevision}`} task={task} move={move} locked={locked} change={change} />
                </div>
              </li>
            })}
          </ul> : writable && !todos && !term
            ? <Button className="lane-empty" variant="ghost" disabled={locked} onClick={event => start(status, event.currentTarget)}><Plus />Add a task</Button>
            : <EmptyState className="lane-empty">No {status.toLowerCase()} tasks</EmptyState>
          return todos && status === 'Done'
            ? <details key={`${project}:${status}`} className="lane" {...dropZone(status)}>
              <summary id={`lane-${status}`}><Status status={status} /> {count}</summary>
              {add(status)}{list}
            </details>
            : <section className="lane" key={status} data-status={status} data-compact={status === lane}
                aria-labelledby={`lane-${status}`} {...dropZone(status)}>
              <div className="lane-header"><h2 id={`lane-${status}`}><Status status={status} /></h2>{count}{add(status)}</div>
              {list}
            </section>
        })}
      </div>}
    </div>
  )
}
