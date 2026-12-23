import { NativeSelect } from '@/components/ui/native-select'
import { useState, type ReactNode } from 'react'
import { planningStatuses, type PlanningRecord, type PlanningStatus } from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import './portfolio.css'

type LanePreferences = {
  order: PlanningStatus[]
  limits: Partial<Record<PlanningStatus, number>>
}

function defaultLanes(): LanePreferences {
  return { order: [...planningStatuses], limits: {} }
}

function readLanes(key: string) {
  const result = defaultLanes()
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    const order = saved?.order
    if (Array.isArray(order) && order.length === planningStatuses.length &&
        planningStatuses.every(status => order.includes(status))) result.order = order
    for (const status of planningStatuses) {
      const limit = saved?.limits?.[status]
      if (Number.isInteger(limit) && limit >= 1 && limit <= 9999) result.limits[status] = limit
    }
  } catch { /* Unreadable preferences should never hide a lane. */ }
  return { key, ...result, notice: '' }
}

export function useLanePreferences(preferenceKey: string): LanePreferences & { controls: ReactNode } {
  const key = `${preferenceKey}:lanes`
  const [settings, setSettings] = useState(() => readLanes(key))
  if (settings.key !== key) setSettings(readLanes(key))
  const { order, limits, notice } = settings

  function save(next: LanePreferences, message = '') {
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch { message = 'Lane changes apply for this session only. Local settings could not be saved.' }
    setSettings({ key, ...next, notice: message })
  }

  const controls = <details className="planner-context planner-lanes">
    <summary>Lane settings</summary>
    <p>Limits warn you without preventing moves. Enter 1–9,999 or leave blank for no limit.</p>
    <div className="planner-lane-settings">
      {order.map((status, index) => <div key={status}>
        <strong>{status}</strong>
        <label>Position
          <NativeSelect aria-label={`${status} position`} value={index + 1}
            onChange={event => {
              const position = Number(event.currentTarget.value)
              const next = order.filter(lane => lane !== status)
              next.splice(position - 1, 0, status)
              save({ order: next, limits }, `${status} moved to position ${position}.`)
            }}>
            {order.map((_, i) => <option key={i}>{i + 1}</option>)}
          </NativeSelect>
        </label>
        <label>WIP limit
          <Input controlSize="default" aria-label={`${status} WIP limit`} type="number" min={1} max={9999} step={1}
            value={limits[status] ?? ''} placeholder="None" onChange={event => {
              const field = event.currentTarget
              if (!field.validity.valid) return
              const next = { ...limits }
              if (field.value) next[status] = field.valueAsNumber
              else delete next[status]
              save({ order, limits: next })
            }} />
        </label>
      </div>)}
    </div>
    <div className="planner-actions">
      <Button onClick={() => save(defaultLanes(), 'Default order restored and all limits cleared.')}>Reset lanes</Button>
      <span role="status">{notice}</span>
    </div>
  </details>
  return { order, limits, controls }
}

interface PortfolioProps {
  records: readonly PlanningRecord[]
  today: string
  onEdit: (record: PlanningRecord, trigger: HTMLElement) => void
  busy: boolean
}

export function Portfolio(props: PortfolioProps) {
  const [open, setOpen] = useState(false)
  return <details className="planner-context planner-portfolio" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Portfolio</summary>
    {open && <PortfolioReview {...props} />}
  </details>
}

function PortfolioReview({ records, today, onEdit, busy }: PortfolioProps) {
  const index = new Map(records.map(card => [card.id, card]))
  const children = new Map<string, PlanningRecord[]>()
  const dependencies = new Map<string, string[]>()
  for (const card of records) {
    const parent = card.planningDetails?.parentGoal
    if (parent && parent !== card.id) {
      const linked = children.get(parent) ?? []
      linked.push(card)
      children.set(parent, linked)
    }
    const pending = card.planningDetails?.dependsOn?.filter(id => index.get(id)?.status !== 'Done')
    if (pending?.length) dependencies.set(card.id, pending)
  }
  const open = records.filter(card => card.status !== 'Done')
  const groups = {
    'Goal progress': records.filter(card => card.kind === 'Goal'),
    'Overdue milestones': open.filter(card => card.planningDetails?.milestone && card.due && card.due < today)
      .sort((a, b) => a.due.localeCompare(b.due)),
    'Blockers': open.filter(card => card.planningDetails?.blocker || dependencies.has(card.id) || card.status === 'Waiting'),
    'Missing next actions': open.filter(card => (card.kind === 'Project' || card.kind === 'Goal') && !card.planningDetails?.nextAction),
    'Needs and wants': records.filter(card => card.kind === 'Need' || card.kind === 'Want'),
  }
  type Group = keyof typeof groups
  const [group, setGroup] = useState<Group>('Goal progress')
  const cards = groups[group]

  function edit(card: PlanningRecord) {
    return <Button variant="item" type="button" className="portfolio-edit" disabled={busy}
      onClick={event => onEdit(card, event.currentTarget)}>
      <span className="sr-only">Edit </span>{card.title}
    </Button>
  }

  function detail(card: PlanningRecord) {
    const linked = children.get(card.id)
    switch (group) {
      case 'Goal progress':
        return linked ? <details>
          <summary>{linked.filter(child => child.status === 'Done').length} of {linked.length} linked cards done</summary>
          <ul>{linked.map(child => <li key={child.id}>{edit(child)} · {child.status}</li>)}</ul>
        </details> : 'No linked cards'
      case 'Overdue milestones':
        return <span className="portfolio-overdue">Due <time dateTime={card.due}>{card.due}</time></span>
      case 'Blockers':
        return <>
          {card.planningDetails?.blocker && <p>{card.planningDetails.blocker}</p>}
          {dependencies.get(card.id)?.map(id => {
            const target = index.get(id)
            return <div key={id}>Depends on {target ? <>{edit(target)} · {target.status}</> : 'an unavailable card'}</div>
          })}
        </>
    }
  }

  return <>
    <div className="portfolio-groups" role="group" aria-label="Portfolio across all workspace cards">
      {(Object.keys(groups) as Group[]).map(name => <Button variant="ghost" key={name}
        aria-pressed={group === name} onClick={() => setGroup(name)}>{name} · {groups[name].length}</Button>)}
    </div>
    <p>All workspace cards, regardless of filters.
      {group === 'Missing next actions' && ' Open projects and goals without a recorded next action.'}
      {group === 'Blockers' && ' Waiting cards, recorded blockers and unresolved dependencies. Blocked duration is not recorded.'}
    </p>
    {!cards.length ? <p>No matching cards.</p> : group === 'Needs and wants' ?
      <div className="portfolio-comparison" role="region" aria-label="Needs and wants comparison" tabIndex={0}>
        <table>
          <thead><tr>{['Card', 'Benefit', 'Cost', 'Urgency', 'Trade-offs'].map(label =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{cards.map(card => <tr key={card.id}>
            <th scope="row">{edit(card)}<br />{card.kind} · {card.status}</th>
            <td>{card.planningDetails?.benefit}</td>
            <td>{card.planningDetails?.cost}</td>
            <td>{card.planningDetails?.urgency}</td>
            <td>{card.planningDetails?.tradeOff}</td>
          </tr>)}</tbody>
        </table>
      </div> :
      <ul className="portfolio-list">{cards.map(card => <li key={card.id}>
        <div>{edit(card)} · {card.kind} · {card.status}</div>
        <div>{detail(card)}</div>
      </li>)}</ul>}
  </>
}
