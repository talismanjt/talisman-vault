import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { useState } from 'react'
import type { PlanningDraft, PlanningRecord } from '../../../shared/contracts'
import type { PlanningDetails } from '../../../shared/planning-details'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchField } from '@/components/shared/search-field'

export function CardDetails({ draft, records, id, change }: {
  draft: PlanningDraft
  records: readonly PlanningRecord[]
  id?: string
  change: (value: PlanningDetails) => void
}) {
  const [search, setSearch] = useState('')
  const details = draft.planningDetails ?? { version: 1 }
  const steps = details.checklist ?? []
  const links = details.dependsOn ?? []
  const options = records.filter(card => card.id !== id)
  const goals = options.filter(card => card.kind === 'Goal')
  const waiting = links.filter(target => !options.some(card => card.id === target && card.status === 'Done'))
  const matches = options.filter(card => !links.includes(card.id) && card.title.toLowerCase().includes(search.toLowerCase()))
  function update(patch: Partial<PlanningDetails>) { change({ ...details, ...patch }) }
  function field(key: 'nextAction' | 'blocker' | 'cost' | 'urgency' | 'benefit' | 'tradeOff', title: string) {
    return <label className="planner-field">{title}<Input maxLength={500} value={details[key] ?? ''}
      onChange={event => update({ [key]: event.target.value })} /></label>
  }
  return <>
    {draft.scheduledTime && <label className="planner-field">Reminder
      <NativeSelect controlSize="lg" value={details.remindBefore ?? ''} onChange={event =>
        update({ remindBefore: event.target.value === '' ? undefined : Number(event.target.value) })}>
        <option value="">None</option>
        {[...new Set([0, 5, 15, 30, 60, 1440, ...(details.remindBefore === undefined ? [] : [details.remindBefore])])].map(n =>
          <option key={n} value={n}>{n === 0 ? 'At start' : n === 1440 ? '24 hours before' : `${n} minutes before`}</option>)}
      </NativeSelect>
      <small>Enable scheduled alerts in Settings → Notifications. Missed alerts are checked on reopen.</small>
    </label>}
    {!!waiting.length && <p role="status">{waiting.length} unfinished or unavailable dependencies. You can still save this card.</p>}
    <details className="planner-expansion">
      <summary>Steps, goals and dependencies · {steps.filter(step => step.done).length}/{steps.length} steps</summary>
      <div className="planner-extra">
        {field('nextAction', 'Next action')}
        {field('blocker', 'What is blocking this?')}
        <label><Checkbox checked={!!details.milestone} onChange={event => update({ milestone: event.target.checked })} /> Milestone</label>
        <label className="planner-field">Parent goal
          <NativeSelect controlSize="lg" value={details.parentGoal ?? ''} onChange={event => update({ parentGoal: event.target.value || undefined })}>
            <option value="">No parent</option>
            {details.parentGoal && !goals.some(card => card.id === details.parentGoal) && <option value={details.parentGoal}>Goal unavailable</option>}
            {goals.map(card => <option key={card.id} value={card.id}>{card.title} · {card.id.slice(0, 8)}</option>)}
          </NativeSelect>
        </label>
        {steps.map((step, index) => <div className="planner-step" key={index}>
          <Checkbox aria-label={`Finish step ${index + 1}`} checked={step.done} onChange={event =>
            update({ checklist: steps.map((s, i) => i === index ? { ...s, done: event.target.checked } : s) })} />
          <Input aria-label={`Step ${index + 1}`} maxLength={500} value={step.title} required onChange={event =>
            update({ checklist: steps.map((s, i) => i === index ? { ...s, title: event.target.value } : s) })} />
          <Button aria-label={`Delete step ${index + 1}`} onClick={() => update({ checklist: steps.filter((_, i) => i !== index) })}>Delete</Button>
        </div>)}
        <div className="planner-actions">
          <Button disabled={steps.length >= 100} onClick={() => update({ checklist: [...steps, { title: '', done: false }] })}>Add step</Button>
          {draft.kind === 'Project' && !steps.length && <Button onClick={() => update({ checklist:
            ['Define the outcome', 'Identify the next milestone', 'Review the result'].map(title => ({ title, done: false })) })}>Use project checklist</Button>}
        </div>
        {links.map(target => {
          const card = options.find(card => card.id === target)
          return <div key={target}>Depends on {card ? `${card.title} · ${card.status}` : `unavailable card ${target}`}{' '}
            <Button onClick={() => update({ dependsOn: links.filter(item => item !== target) })}>Unlink</Button></div>
        })}
        <SearchField controlSize="lg" aria-label="Find dependency" placeholder="Find dependency" value={search} onChange={event => setSearch(event.target.value)} />
        <label className="planner-field">Add dependency
          <NativeSelect controlSize="lg" value="" disabled={links.length >= 100} onChange={event => {
            if (event.target.value) update({ dependsOn: [...links, event.target.value] })
          }}>
            <option value="">Choose a card · {matches.length} matches</option>
            {matches.map(card => <option key={card.id} value={card.id}>{card.title} · {card.status} · {card.id.slice(0, 8)}</option>)}
          </NativeSelect>
        </label>
      </div>
    </details>
    {(draft.kind === 'Need' || draft.kind === 'Want') && <div className="planner-fields">
      {field('benefit', 'Benefit')}{field('cost', 'Cost')}{field('urgency', 'Urgency')}{field('tradeOff', 'Trade-offs')}
    </div>}
  </>
}
