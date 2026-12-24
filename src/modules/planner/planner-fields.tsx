import { ErrorMessage } from '@/components/shared/feedback'
import { planningStatuses } from '../../../shared/contracts'

export type EditField = 'horizon' | 'goalDate' | 'topics' | 'schedule' | 'due' | 'priority' | 'day'
export type Operation = { kind: 'save' | 'remove' | 'restore' | 'move'; id?: string }

export function StatusOptions() {
  return planningStatuses.map((status) => <option key={status}>{status}</option>)
}

export function PlannerError({ children, id }: { children: string; id?: string }) {
  return <ErrorMessage id={id} className="planner-error">{children}</ErrorMessage>
}
