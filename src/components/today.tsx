import { ArrowRight, BookOpen, Compass, ExternalLink, FileText, Link2, ListChecks } from 'lucide-react'
import type { VaultNote, VaultSnapshot } from '../../shared/contracts.js'
import type { Workspace } from '../lib/workspace'
import { Status } from './collections'
import { Button } from './ui/button'

interface BriefLinksProps {
  kind: 'reviews' | 'connections'
  notes: VaultNote[]
  onOpenSource: (path: string) => void
}

function BriefLinks({ kind, notes, onOpenSource }: BriefLinksProps) {
  const Icon = kind === 'reviews' ? ListChecks : Link2
  return (
    <section className="panel">
      <div className="panel-header">
        <h2><Icon aria-hidden="true" size={16} />{kind === 'reviews' ? 'Reviews' : 'Connections'}</h2>
        <span className="count mono">{notes.length}</span>
      </div>
      {notes.length ? (
        <ul className="note-list">
          {notes.map((note) => (
            <li key={note.path}>
              <button className="note-row" type="button" onClick={() => onOpenSource(note.path)}>
                <span className="row-label">
                  <strong>{note.title}</strong>
                  <small className="mono muted">{note.path}</small>
                </span>
                <ExternalLink className="row-arrow" size={15} aria-hidden="true" />
                <span className="sr-only"> (open in Obsidian)</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="empty-copy">No {kind} are linked from this brief.</p>}
    </section>
  )
}

interface TodayProps {
  snapshot: VaultSnapshot
  workspace: Workspace
  onOpenSource: (path: string) => void
  onShowBoard: (path?: string) => void
  onShowBrief: (path: string) => void
  onShowLibrary: () => void
}

export function Today({ snapshot, workspace, onOpenSource, onShowBoard, onShowBrief, onShowLibrary }: TodayProps) {
  const current = snapshot.tasks.find((task) => task.status === 'Now')
  const brief = snapshot.brief
  if (workspace === 'Human') {
    return (
      <section className="focus-panel">
        <div className="focus-copy">
          <p className="eyebrow"><BookOpen aria-hidden="true" size={15} /> Human workspace</p>
          <h2>Your vault library</h2>
          <p>Pick up a note where you left off. This workspace never edits your notes.</p>
          <Button variant="primary" onClick={onShowLibrary}>Open library <ArrowRight /></Button>
        </div>
      </section>
    )
  }

  return (
    <>
      <section className="focus-panel" aria-labelledby="focus-heading">
        <div className="focus-copy">
          <p className="eyebrow"><Compass aria-hidden="true" size={15} /> Now recommendation</p>
          <h2 id="focus-heading">{current?.title ?? 'No tasks marked Now'}</h2>
          {current ? (
            <div className="focus-meta"><Status status={current.status} /><span className="project-tag">{current.project}</span></div>
          ) : <p>Review the board to see what’s Next, Blocked or Done.</p>}
        </div>
        <Button variant="primary" onClick={() => onShowBoard(current?.path)}>
          {current ? 'View task on Kanban' : 'View Kanban'} <ArrowRight />
        </Button>
      </section>
      <section className="daily" aria-labelledby="brief-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow"><FileText aria-hidden="true" size={14} /> From the vault</p>
            <h2 id="brief-heading">Latest daily brief</h2>
          </div>
          {brief && <span className="date-tag mono">{brief.date}</span>}
        </div>
        {brief ? (
          <>
            <div className="brief-source">
              <div><strong>{brief.title}</strong><p className="mono muted">{brief.path}</p></div>
              <Button onClick={() => onShowBrief(brief.path)}>Read brief <ArrowRight /></Button>
            </div>
            <div className="brief-grid">
              <BriefLinks kind="reviews" notes={brief.reviews} onOpenSource={onOpenSource} />
              <BriefLinks kind="connections" notes={brief.connections} onOpenSource={onOpenSource} />
            </div>
          </>
        ) : <div className="panel"><p className="empty-copy">No dated brief was found in this vault.</p></div>}
      </section>
    </>
  )
}
