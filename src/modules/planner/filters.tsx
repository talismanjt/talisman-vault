import { NativeSelect } from '@/components/ui/native-select'
import { useState } from 'react'
import { planningKinds, planningPresets, uniquePlanningTags, type PlanningKind, type PlanningPreset, type PlanningRecord } from '../../../shared/contracts'
import { calendarDays, displayScheduleDay } from '../../../shared/scheduling'
import { queueOccurrences } from '../../../shared/recurrence'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const quickFilters = ['Any schedule', 'Inbox', 'Overdue', 'Waiting', 'Unscheduled', 'This week'] as const
export type QuickFilter = typeof quickFilters[number]
export interface CardFilters {
  filter: 'All' | PlanningKind
  projectFilter: string
  preset: PlanningPreset
  query: string
  topicFilters: string[]
  quick: QuickFilter
}

export function matchQuick(quick: QuickFilter, today: string, zone: string) {
  const week = calendarDays(today, false)
  return (record: PlanningRecord) => {
    switch (quick) {
      case 'Inbox': case 'Waiting': return record.status === quick
      case 'Overdue': return record.status !== 'Done' && !!record.due && record.due < today
      case 'Unscheduled': return record.status !== 'Done' && !record.scheduledDay
      case 'This week': return record.recurrence ? queueOccurrences(record, week[0], week[6], zone).length > 0
        : !!record.scheduledDay && week.includes(displayScheduleDay(record.scheduledDay, record.scheduledTime, record.timeZone, zone))
      default: return true
    }
  }
}

function normalize(value?: Partial<CardFilters> | null): CardFilters {
  return {
    filter: planningKinds.find(kind => kind === value?.filter) ?? 'All',
    projectFilter: typeof value?.projectFilter === 'string' ? value.projectFilter.slice(0, 1024) : '',
    query: typeof value?.query === 'string' ? value.query.slice(0, 512) : '',
    preset: planningPresets.find(p => p === value?.preset) ?? 'All cards',
    topicFilters: Array.isArray(value?.topicFilters) ? uniquePlanningTags(value.topicFilters.slice(0, 100).filter(v => typeof v === 'string')) : [],
    quick: quickFilters.find(q => q === value?.quick) ?? 'Any schedule',
  }
}

export function readFilters(key?: string) {
  try { return normalize(key ? JSON.parse(localStorage.getItem(key) ?? '{}') : undefined) }
  catch { return normalize() }
}

type Saved = { name: string; filters: CardFilters }
function savedFilters(key: string): Saved[] {
  try {
    const entries = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(entries)) return entries.slice(0, 50).flatMap(entry => typeof entry?.name === 'string'
      ? [{ name: entry.name.slice(0, 60), filters: normalize(entry.filters) }] : [])
  } catch { /* Ignore unreadable preferences. */ }
  return []
}

export function FilterManager({ storageKey, current, apply }: {
  storageKey: string; current: CardFilters; apply: (value: CardFilters) => void
}) {
  const [saved, setSaved] = useState(() => savedFilters(storageKey))
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  function store(next: Saved[], message: string) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setSaved(next)
      setName('')
      setNotice(message)
    } catch { setNotice('These filters could not be saved on this Mac.') }
  }
  return <div className="planner-named-filters">
    <div className="planner-actions">
      <label className="planner-field">Show cards
        <NativeSelect controlSize="lg" value={current.quick} onChange={event => {
          const quick = quickFilters.find(item => item === event.target.value)
          if (quick) apply({ ...current, quick })
        }}>{quickFilters.map(option => <option key={option}>{option}</option>)}</NativeSelect>
      </label>
      <Button onClick={() => apply(normalize())}>Clear all filters</Button>
    </div>
    <form className="planner-actions" onSubmit={event => {
      event.preventDefault()
      const label = name.trim()
      if (!label) return
      if (saved.some(item => item.name === label)) return setNotice('Choose a different name or remove the existing filter.')
      if (saved.length >= 50) return setNotice('Remove a saved filter before adding another.')
      store([...saved, { name: label, filters: current }], `Saved “${label}”.`)
    }}>
      <Input aria-label="Filter name" placeholder="Filter name" value={name} maxLength={60} onChange={event => setName(event.target.value)} />
      <Button type="submit" variant="outline" disabled={!name.trim()}>Save filter</Button>
    </form>
    {saved.map(item => <div className="planner-actions" key={item.name}>
      <Button onClick={() => { apply(item.filters); setNotice(`Applied “${item.name}”.`) }}>{item.name}</Button>
      <Button variant="ghost" aria-label={`Forget filter ${item.name}`}
        onClick={() => store(saved.filter(other => other !== item), `Removed “${item.name}”.`)}>Forget</Button>
    </div>)}
    <p role="status">{notice}</p>
  </div>
}
