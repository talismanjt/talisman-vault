import { Activity, ArrowRight, CircleCheck, CircleHelp, CircleX, ExternalLink, ListChecks, TriangleAlert, Video } from 'lucide-react'
import type { HealthCheck, VaultSnapshot } from '../../shared/contracts.js'
import { Status } from './collections'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { VideoCard } from './video-library'
import './machine-dashboard.css'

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
  if (!checks.length) return <p className="check-empty">No health report was found in the connected vault.</p>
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
          <h2 id="blocked-health">Blocked tasks</h2><Badge variant="outline">{blocked.length}</Badge>
        </div>
        {blocked.length > 0 ? <ul className="check-list">{blocked.map(task => (
          <li key={task.path}>
            <div><strong>{task.title}</strong><p>{task.project}</p></div>
            <Button variant="ghost" onClick={() => onShowBoard(task.path)}>Inspect task <ArrowRight /></Button>
          </li>
        ))}</ul> : <p className="check-empty">No indexed tasks are marked Blocked.</p>}
      </section>
    </div>
  )
}

export function MachineDashboard({ snapshot, onShowBoard, onShowBrief, onShowHealth, onShowVideos }: {
  snapshot: VaultSnapshot
  onShowBoard: (path?: string) => void
  onShowBrief: (path: string) => void
  onShowHealth: () => void
  onShowVideos: (id?: string) => void
}) {
  const active = snapshot.tasks.filter(task => task.status === 'Now')
  const blocked = snapshot.tasks.filter(task => task.status === 'Blocked')
  const next = snapshot.tasks.filter(task => task.status === 'Next')
  const focus = active[0] ?? next[0]
  const latestDate = snapshot.videos[0]?.watched
  const latest = snapshot.videos.filter(video => video.watched === latestDate)
  const videos = [...latest].sort((left, right) => Number(Boolean(right.summary)) - Number(Boolean(left.summary)))
  const summaries = latest.filter(video => video.summary).length
  const warnings = snapshot.health.filter(check => check.status === 'warning' || check.status === 'failed')
  const checks = [...warnings, ...snapshot.health.filter(check => !warnings.includes(check))]
  const brief = snapshot.brief
  return (
    <div className="machine-stack">
      <div className="machine-top">
        <section className="machine-surface machine-focus" aria-labelledby="machine-focus">
          <div className="machine-section-header">
            <span className="machine-icon"><ListChecks size={20} aria-hidden="true" /></span>
            <Badge variant="outline">{active.length} in progress · {blocked.length} blocked</Badge>
          </div>
          <div className="machine-focus-copy">
            <h2 id="machine-focus">{focus?.title ?? 'No active tasks'}</h2>
            {focus && <p><Status status={focus.status} /> · {focus.project}</p>}
          </div>
          <Button variant="primary" onClick={() => onShowBoard(focus?.path)}>
            {focus ? 'View task on Kanban' : 'View Kanban'} <ArrowRight />
          </Button>
          {blocked[0] && <button type="button" className="machine-blocked" onClick={() => onShowBoard(blocked[0].path)}>
            <TriangleAlert size={16} aria-hidden="true" /><span>{blocked[0].title}</span><ArrowRight size={16} aria-hidden="true" />
          </button>}
        </section>
        <section className="machine-surface" aria-labelledby="machine-health">
          <div className="machine-section-header">
            <h2 id="machine-health"><Activity size={19} aria-hidden="true" />System health</h2>
            <Button variant="ghost" onClick={onShowHealth}>All checks <ArrowRight /></Button>
          </div>
          <ReportChecks checks={checks.slice(0, 3)} />
        </section>
      </div>
      <section aria-labelledby="machine-videos">
        <div className="machine-section-header">
          <div>
            <h2 id="machine-videos"><Video size={20} aria-hidden="true" />Recently watched</h2>
            {latest.length > 0 && <p>{latestDate ? `${latestDate} · ` : ''}{latest.length} {latest.length === 1 ? 'video' : 'videos'} · {summaries} {summaries === 1 ? 'summary' : 'summaries'}</p>}
          </div>
          <Button variant="ghost" onClick={() => onShowVideos()}>View YouTube library <ArrowRight /></Button>
        </div>
        {videos.length > 0 ? <div className="machine-videos">
          {videos.slice(0, 3).map(video => <VideoCard key={video.id} video={video} onRead={() => onShowVideos(video.id)} />)}
        </div> : <p className="check-empty">No imported YouTube videos yet.</p>}
      </section>
      {brief && <section className="machine-surface" aria-labelledby="machine-brief">
        <div className="machine-section-header">
          <div><h2 id="machine-brief">Latest daily brief</h2>
            <p><time dateTime={brief.date}>{brief.date}</time> · {brief.reviews.length} reviews · {brief.connections.length} connections</p></div>
          <Button variant="ghost" onClick={() => onShowBrief(brief.path)}>Read brief <ArrowRight /></Button>
        </div>
      </section>}
    </div>
  )
}
