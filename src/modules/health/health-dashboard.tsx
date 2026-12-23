import { EmptyState } from '@/components/shared/feedback'
import { ArrowRight, CircleCheck, CircleHelp, CircleX, ExternalLink, TriangleAlert } from 'lucide-react'
import type { HealthCheck, VaultSnapshot } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import './health.css'

const states = {
  passed: { label: 'Passed', Icon: CircleCheck },
  warning: { label: 'Attention', Icon: TriangleAlert },
  failed: { label: 'Failed', Icon: CircleX },
  unknown: { label: 'Unknown', Icon: CircleHelp },
}

export function HealthBadge({ status }: { status: HealthCheck['status'] }) {
  const { label, Icon } = states[status]
  return <Badge className="check-status" data-check-status={status}><Icon size={13} aria-hidden="true" />{label}</Badge>
}

function ReportChecks({ checks, onOpenSource }: { checks: HealthCheck[]; onOpenSource?: (path: string) => void }) {
  if (!checks.length) return <EmptyState className="check-empty">No health report was found in the connected vault.</EmptyState>
  return (
    <ul className="check-list">
      {checks.map((check, index) => (
        <li key={`${check.path}:${check.name}:${index}`}>
          <div>
            <strong>{check.name}</strong>
            {onOpenSource && <p>{check.detail}</p>}
            <time className="mono" dateTime={check.date}>{check.date}</time>
          </div>
          <HealthBadge status={check.status} />
          {onOpenSource && <Button variant="ghost" size="icon" onClick={() => onOpenSource(check.path)}
            aria-label={`Open evidence for ${check.name}`} title="Open in Obsidian"><ExternalLink /></Button>}
        </li>
      ))}
    </ul>
  )
}

export function HealthDashboard({ snapshot, onOpenSource, onShowBoard, onShowOperations }: {
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
  onShowBoard: (path: string) => void
  onShowOperations: () => void
}) {
  const blocked = snapshot.tasks.filter(task => task.status === 'Blocked')
  return (
    <div className="machine-stack">
      <section className="machine-surface" aria-labelledby="recorded-health">
        <div className="machine-section-header">
          <div><h2 id="recorded-health">Recorded system checks</h2>
            <p>Results are dated evidence from your vault. Scheduler connectivity is unknown.</p></div>
          <Button variant="ghost" onClick={onShowOperations}>Operations <ArrowRight /></Button>
        </div>
        <ReportChecks checks={snapshot.health} onOpenSource={onOpenSource} />
      </section>
      <section className="machine-surface" aria-labelledby="blocked-health">
        <div className="machine-section-header">
          <h2 id="blocked-health">Blocked tasks</h2><span className="count mono">{blocked.length}</span>
        </div>
        {blocked.length > 0 ? <ul className="check-list">{blocked.map(task => (
          <li key={task.path}>
            <div><strong>{task.title}</strong><p>{task.project}</p></div>
            <Button variant="ghost" onClick={() => onShowBoard(task.path)}>Inspect task <ArrowRight /></Button>
          </li>
        ))}</ul> : <EmptyState className="check-empty">No indexed tasks are marked Blocked.</EmptyState>}
      </section>
    </div>
  )
}
