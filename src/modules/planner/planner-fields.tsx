import { CircleAlert } from 'lucide-react'
import { planningStatuses } from '../../../shared/contracts'

export type EditField = 'horizon' | 'goalDate' | 'topics' | 'schedule'
export type Operation = { kind: 'save' | 'remove' | 'restore' | 'move'; id?: string }

export function StatusOptions() {
  return planningStatuses.map((status) => <option key={status}>{status}</option>)
}

export function PlannerError({ children, id }: { children: string; id?: string }) {
  return <p id={id} className="planner-error" role="alert"><CircleAlert size={16} aria-hidden="true" /> {children}</p>
}
