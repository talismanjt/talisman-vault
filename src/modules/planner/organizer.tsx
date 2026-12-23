import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { EmptyState } from '@/components/shared/feedback'
import { ArrowDown, ArrowUp, CalendarDays, Columns3, Folder, ListChecks } from 'lucide-react'
import { useMemo, useState } from 'react'
import type {
  PlanningBatchChange, PlanningBatchItem, PlanningBatchReceipt, PlanningRecord,
} from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { durationLabel } from './schedule'
import { BatchActions, selectionLimit } from './organizer-batch'
import {
  columns, defaultLayout, groupCards, groups, projectName, readLayout, reviewCards, scheduleLabel,
  sorts, timelineEvents, type Column, type Layout, type Queue,
} from './organizer-model'
import './organizer.css'

export interface OrganizerProps {
  view: 'List' | 'Timeline' | 'Review'
  records: readonly PlanningRecord[]
  visible: readonly PlanningRecord[]
  today: string
  preferenceKey: string
  busy: boolean
  history: PlanningBatchReceipt[]
  onEdit: (record: PlanningRecord, trigger: HTMLElement) => void
  onBatch: (items: PlanningBatchItem[], change: PlanningBatchChange) => Promise<void>
  onUndo: (batchId: string, revision: string) => Promise<void>
}

const reviewLayout: Layout = {
  ...defaultLayout, columns: ['Status', 'Scheduled', 'Due', 'Goal date', 'Estimate'],
}

function ListOptions({ layout, update }: { layout: Layout; update: (layout: Layout) => void }) {
  return <div className="organizer-controls" role="group" aria-label="List layout">
    <label>Group by
      <NativeSelect aria-label="Group by" value={layout.group} onChange={event => update({ ...layout, group: groups[event.target.selectedIndex] })}>
        {groups.map(group => <option key={group}>{group}</option>)}
      </NativeSelect>
    </label>
    <label>Sort by
      <NativeSelect aria-label="Sort by" value={layout.sort} onChange={event => update({ ...layout, sort: sorts[event.target.selectedIndex] })}>
        {sorts.map(sort => <option key={sort}>{sort}</option>)}
      </NativeSelect>
    </label>
    <Button size="icon" aria-label="Descending order" aria-pressed={layout.descending}
      title={layout.descending ? 'Descending' : 'Ascending'} onClick={() => update({ ...layout, descending: !layout.descending })}>
      {layout.descending ? <ArrowDown aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
    </Button>
    <details className="organizer-columns">
      <summary><Columns3 size={15} aria-hidden="true" /> Columns</summary>
      <div className="organizer-controls">
        {columns.map(column => <label key={column}>
          <Checkbox checked={layout.columns.includes(column)}
            onChange={event => update({ ...layout, columns: columns.filter(value =>
              value === column ? event.target.checked : layout.columns.includes(value)) })} />
          {column}
        </label>)}
        <Button variant="ghost" onClick={() => update(defaultLayout)}>Reset layout</Button>
      </div>
    </details>
  </div>
}

function cell(card: PlanningRecord, column: Column, today: string) {
  switch (column) {
    case 'Status': return <span className="planner-status-chip" data-status={card.status}>{card.status}</span>
    case 'Kind': return card.kind
    case 'Project': return projectName(card)
    case 'Priority': return card.priority || '—'
    case 'Scheduled': return scheduleLabel(card)
    case 'Due':
    case 'Goal date': {
      const date = column === 'Due' ? card.due : card.goalDate
      if (!date) return '—'
      const past = card.status !== 'Done' && date < today
      return <time dateTime={date} className={past ? 'organizer-warning' : undefined}>
        {date}{past && (column === 'Due' ? ' · Overdue' : ' · Missed')}
      </time>
    }
    case 'Estimate': return durationLabel(card.estimateMinutes)
  }
}

function EditTitle({ card, busy, onEdit }: Pick<OrganizerProps, 'busy' | 'onEdit'> & { card: PlanningRecord }) {
  return <Button variant="item" type="button" className="organizer-title" data-planner-item={card.id} aria-label={`Edit ${card.title}`} disabled={busy}
    onClick={event => onEdit(card, event.currentTarget)}>{card.title}</Button>
}

function CardList({ entries, layout, today, busy, onEdit, selected, onSelect }: Pick<OrganizerProps, 'today' | 'busy' | 'onEdit'> & {
  entries: ReturnType<typeof groupCards>
  layout: Layout
  selected: Map<string, PlanningRecord>
  onSelect: (next: Map<string, PlanningRecord>) => void
}) {
  const fields = layout.columns
  return <div className="organizer-table" tabIndex={0} role="region" aria-label="Planning cards">
    <table>
      <thead><tr>
        <th scope="col"><span className="sr-only">Select</span></th>
        {(['Title', ...fields] as const).map(field => <th key={field} scope="col"
          aria-sort={field === layout.sort ? layout.descending ? 'descending' : 'ascending' : undefined}>{field}</th>)}
      </tr></thead>
      {entries.map(({ key, label, entries: cards }) => <tbody key={key}>
        {layout.group !== 'None' && <tr className="organizer-group">
          <th scope="rowgroup" colSpan={fields.length + 2}>{label} · {cards.length}</th>
        </tr>}
        {cards.map(card => <tr key={card.id} data-selected={selected.has(card.id)} data-status={card.status}>
          <td><label className="organizer-check">
            <Checkbox aria-label={`Select ${card.title}`} checked={selected.has(card.id)}
              disabled={busy || (!selected.has(card.id) && selected.size >= selectionLimit)} onChange={event => {
                const next = new Map(selected)
                if (!event.target.checked) next.delete(card.id)
                else if (next.size < selectionLimit) next.set(card.id, card)
                onSelect(next)
              }} />
          </label></td>
          <th scope="row"><EditTitle card={card} busy={busy} onEdit={onEdit} /></th>
          {fields.map(column => <td key={column}>
            <span className="organizer-key" aria-hidden="true">{column}: </span>{cell(card, column, today)}
          </td>)}
        </tr>)}
      </tbody>)}
    </table>
  </div>
}

function Timeline({ visible, busy, today, onEdit }: Pick<OrganizerProps, 'visible' | 'busy' | 'today' | 'onEdit'>) {
  const [byProject, setByProject] = useState(true)
  const sections = useMemo(() => timelineEvents(visible, byProject), [visible, byProject])
  return <>
    <div className="organizer-controls">
      <h3><CalendarDays aria-hidden="true" /> Timeline</h3>
      <label><Checkbox checked={byProject} onChange={event => setByProject(event.target.checked)} />Group by project</label>
      <span className="muted">Dates and times as recorded on each card.</span>
    </div>
    {sections.map(({ project, label, events }) => <section key={project} className="organizer-track">
      <h3><Folder aria-hidden="true" /> {label}</h3>
      <ol>{events.map(({ card, date, label }, index) => {
        const past = !!date && date < today && card.status !== 'Done'
        return <li key={`${card.id}:${label}`} data-kind={label}>
          <div className="organizer-day">
            {date ? <time dateTime={date} aria-current={today === date ? 'date' : undefined}
              className={events[index - 1]?.date === date ? 'organizer-repeat' : ''}>
              {date}{today === date && ' · Today'}
            </time> : 'No date'}
          </div>
          <div>
            <span className={past ? 'organizer-warning' : 'muted'}>{label}
              {label === 'Scheduled' && card.scheduledTime && ` · ${card.scheduledTime} ${card.timeZone}`}
              {past && (label === 'Deadline' ? ' · Overdue' : ' · Past')}
            </span>
            <EditTitle card={card} busy={busy} onEdit={onEdit} />
          </div>
          <div>{!byProject && <span>{projectName(card)} · </span>}{cell(card, 'Status', today)}</div>
        </li>
      })}</ol>
    </section>)}
  </>
}

function WeeklyReview({ review, today, zone, queue, onQueue }: {
  review: ReturnType<typeof reviewCards>
  today: string
  zone: string
  queue: Queue
  onQueue: (queue: Queue) => void
}) {
  const { queues, days, end, minutes, unknown, invalid } = review
  return <>
    <div className="organizer-controls">
      <h3><ListChecks aria-hidden="true" /> Weekly review</h3>
      <details className="organizer-load">
        <summary>Next 7 days · {durationLabel(minutes)} known · {unknown} without estimates</summary>
        <p>Open scheduled work · {today} to {end} · {zone}. Counts reflect active filters.</p>
        <dl>{Array.from(days, ([date, day]) => <div key={date}>
          <dt>{date}</dt><dd>{durationLabel(day.minutes)}{day.unknown > 0 && ` · ${day.unknown} unknown`}</dd>
        </div>)}</dl>
      </details>
    </div>
    {invalid.length > 0 && <p className="organizer-warning">Excluded from workload: check the schedule for {invalid.map(card => card.title).join(', ')}.</p>}
    <div className="organizer-queues" role="group" aria-label="Review queues">
      {(Object.keys(queues) as Queue[]).map(name => <Button key={name} variant="ghost" aria-pressed={queue === name}
        onClick={() => onQueue(name)}>{name} <span className="mono">{queues[name].length}</span></Button>)}
    </div>
    {queue === 'Done' && <p className="muted">Currently Done across matching cards. Completion dates are not recorded.</p>}
    {queue === 'Goals' && <p className="muted">{queues.Goals.filter(card => card.status === 'Done').length} of {queues.Goals.length} goals currently Done · Includes cards with goal dates or horizons.</p>}
    {queue === 'Overdue' && <p className="muted">Open cards with a deadline before today. Rollover changes only the scheduled day.</p>}
  </>
}

function OrganizerView(props: OrganizerProps) {
  const { view, preferenceKey, today, visible, busy, onEdit } = props
  const key = `${preferenceKey}:list`
  const [layout, setLayout] = useState(() => view === 'List' ? readLayout(key) : reviewLayout)
  const [storageFailed, setStorageFailed] = useState(false)
  const [selected, setSelected] = useState(new Map<string, PlanningRecord>())
  const [queue, setQueue] = useState<Queue>('Open')
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const review = useMemo(() => view === 'Review' ? reviewCards(visible, today, zone) : undefined, [view, visible, today, zone])
  const cards = review ? review.queues[queue] : visible
  const entries = useMemo(() => view === 'Timeline' ? [] : groupCards(cards, layout), [view, cards, layout])
  const rows = view === 'Timeline' ? visible : entries.flatMap(group => group.entries)

  function update(next: Layout) {
    setLayout(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }

  return <section className="planner-surface organizer" aria-label={`Planner ${view}`}>
    {view === 'List' && <ListOptions layout={layout} update={update} />}
    {storageFailed && <p role="status">List layout changed for this session only.</p>}
    {review && <WeeklyReview review={review} today={today} zone={zone} queue={queue} onQueue={setQueue} />}
    <BatchActions {...props} selected={selected} onSelect={setSelected} rows={rows} />
    {view === 'Timeline' ? <Timeline visible={visible} busy={busy} today={today} onEdit={onEdit} />
      : !!rows.length && <CardList entries={entries} layout={layout} today={today} busy={busy}
        selected={selected} onSelect={setSelected} onEdit={onEdit} />}
    {!rows.length && <EmptyState className="planner-empty">{review ? `No matching cards in ${queue}.` : 'No matching cards.'}</EmptyState>}
  </section>
}

export function PlannerOrganizer(props: OrganizerProps) {
  // Never carry a selection, preview or vault-specific preference into another workspace.
  return <OrganizerView key={`${props.preferenceKey}:${props.view}`} {...props} />
}
