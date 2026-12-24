import { ArrowRight, BookOpen, CalendarCheck, ChevronRight, FileText, History, ListChecks, NotebookPen, Plus, Search } from 'lucide-react'
import { useMemo } from 'react'
import { useCalendarDay } from '@/hooks/use-calendar-day'
import { dayLabel } from '@/lib/calendar'
import { recentLibraryPaths } from '@/modules/library'
import { Button } from '@/components/ui/button'
import type { PlanningRecord, PlanningWorkspace, VaultNote, VaultSnapshot, VaultTask } from '../../../shared/contracts'
import { Headland } from './headland'
import { cardDates, dailyPlan, nextStep } from './records'
import './human-dashboard.css'
import './simple-today.css'

interface Props {
  snapshot: VaultSnapshot
  workspace: PlanningWorkspace
  project: string
  reviewCount: number
  onReview: () => void
  onCapture: () => void
  onSearch: () => void
  onOpenCard: (id: string) => void
  onRead: (path: string) => void
  onTask: (path: string) => void
  onPlanner: () => void
  onLearning: (path: string) => void
}

interface Action {
  title: string
  reason: string
  source: string
  label: string
  icon: typeof FileText
  run: () => void
  detail?: string
}

export function SimpleToday({ snapshot, workspace, project, reviewCount, onCapture, onSearch,
  onReview, onOpenCard, onRead, onTask, onPlanner, onLearning }: Props) {
  const today = useCalendarDay()
  const human = workspace === 'Human'
  const cards = snapshot.planning[workspace]
  const { focus, upcoming } = useMemo(() => dailyPlan(cards, today), [cards, today])
  const recent = useMemo(() => {
    const notes = human ? snapshot.humanNotes : snapshot.machineNotes ?? []
    const index = new Map(notes.map(note => [note.path, note]))
    return recentLibraryPaths(snapshot.vaultId, workspace).flatMap(path => {
      const note = index.get(path)
      return note && !path.startsWith('01 Machine/Planner/Human/') ? [note] : []
    }).slice(0, 3)
  }, [snapshot, workspace, human])
  const actions: Action[] = []
  function offer(action: Action) {
    if (actions.length < 4 && !actions.some(item => item.source === action.source)) actions.push(action)
  }
  function planner(card: PlanningRecord, reason: string) {
    const dates = cardDates(card)
    offer({ title: card.title, reason: `${reason} · ${card.status}${dates ? ` · ${dates}` : ''}`,
      detail: card.planningDetails?.nextAction || nextStep(card.body), source: card.path,
      label: 'Open Planner card', icon: CalendarCheck, run: () => onOpenCard(card.id) })
  }
  function task(item: VaultTask) {
    const next = item.body.split(/^##[ \t]+Next action(?: or blocker)?[ \t]*\r?$/im)[1]?.split(/^##\s/m, 1)[0]
    offer({ title: item.title, reason: `${item.project} · ${item.status === 'Blocked' ? 'Blocked · needs review' : `Marked ${item.status} on Kanban`}`,
      detail: nextStep(next ?? item.body), source: item.path, label: 'View task on Kanban', icon: ListChecks, run: () => onTask(item.path) })
  }
  function read(note: VaultNote, reason: string) {
    offer({ title: note.title, reason, detail: nextStep(note.body), source: note.path,
      label: 'Read note', icon: FileText, run: () => onRead(note.path) })
  }
  const tasks = human ? [] : snapshot.tasks.filter(task => task.status !== 'Done')
  const byStatus = (status: VaultTask['status']) => tasks.find(task => task.status === status && task.project === project)
    ?? tasks.find(task => task.status === status)
  const now = byStatus('Now')
  const active = cards.find(card => card.status === 'Active' && !card.recurrence)
  const starting = human && snapshot.humanNotes.find(note => note.path === '00 Human/Start here.md')
  const book = human && snapshot.books.find(book => book.status === 'Reading')
  const blocked = !!snapshot.planningBlocked?.[workspace]
  if (!blocked && focus && focus.status !== 'Waiting') {
    planner(focus, focus.due && focus.due < today ? 'Overdue' : focus.goalDate && focus.goalDate < today ? 'Missed goal' : 'On today’s plan')
  }
  if (now) task(now)
  if (!blocked && active) planner(active, 'In progress')
  const next = byStatus('Next')
  if (!actions.length && next) task(next)
  if (reviewCount) offer({
    title: `Review ${reviewCount} ${reviewCount === 1 ? 'thought' : 'thoughts'}`, reason: 'New or due for review',
    source: `${workspace} Memory · This Mac`, label: 'Review thoughts', icon: NotebookPen, run: onReview,
  })
  if (starting && !recent.length) read(starting, 'A guide to this vault')
  if (recent[0]) read(recent[0], 'Recently opened in Library')
  if (book) offer({ title: book.title, reason: 'Reading in Learning', source: book.path,
    label: 'Continue reading', icon: BookOpen, run: () => onLearning(book.path) })
  if (!blocked && focus?.status === 'Waiting') planner(focus, 'Check what’s holding this up')
  const blocker = byStatus('Blocked')
  if (blocker) task(blocker)
  if (next) task(next)
  if (!blocked && upcoming[0]) planner(upcoming[0], 'Coming up')
  if (!human && snapshot.brief) read(snapshot.brief, `Latest brief · ${snapshot.brief.date}`)
  for (const note of recent.slice(1)) read(note, 'Recently opened in Library')
  if (human && !actions.length) {
    const open = snapshot.planningSources.find(item => item.detail.startsWith('Checklist in '))
    if (open) offer({ title: open.title, reason: open.detail.replace(/^Checklist/, 'Open checklist'),
      source: open.path, label: 'Read checklist', icon: ListChecks, run: () => onRead(open.path) })
  }
  const [first, ...resume] = actions
  return <div className="simple-today">
    <section className="daily-focus" aria-label="Next action">
      <div className="daily-banner">
        <Headland />
        <div className="daily-copy">
          <div className="daily-kicker"><span>Up next</span><time dateTime={today}>{dayLabel(today)}</time></div>
          <h2>{first?.title ?? 'Room to plan'}</h2>
          <p className="today-reason">{first?.reason ?? 'No open priorities for today. Choose a task or capture a thought.'}</p>
          {first?.detail && <p className="daily-excerpt">{first.detail}</p>}
          {first && <p className="today-origin mono">{first.source}</p>}
          <div className="today-buttons">
            {first ? <Button variant="primary" onClick={first.run}>{first.label} <ArrowRight /></Button>
              : <Button variant="primary" onClick={onPlanner}>Open Planner <ArrowRight /></Button>}
          </div>
        </div>
      </div>
      <div className="today-buttons simple-tools">
        <Button onClick={onCapture} aria-keyshortcuts="Meta+Shift+M Control+Shift+M"><Plus /> Capture thought <kbd>⌘⇧M</kbd></Button>
        <Button variant="ghost" onClick={onSearch}><Search /> Find a passage <kbd>⌘K</kbd></Button>
        <span className="muted">Thoughts stay on this Mac</span>
      </div>
    </section>
    {blocked && <p className="notice">{snapshot.planningBlocked?.[workspace]}</p>}
    {resume.length > 0 && <section aria-label="Resume" className="today-resume">
      <h2><History aria-hidden="true" /> Pick up where you left off</h2>
      <ul>
        {resume.map(({ title, reason, icon: Icon, source, run }) => <li key={source}>
          <Button variant="item" title={source} onClick={run}>
            <Icon aria-hidden="true" /><span><strong>{title}</strong><small>{reason}</small></span><ChevronRight aria-hidden="true" />
          </Button>
        </li>)}
      </ul>
    </section>}
  </div>
}
