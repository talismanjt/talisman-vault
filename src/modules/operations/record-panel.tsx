import { EmptyState } from '@/components/shared/feedback'
import { Cable, ExternalLink, LockKeyhole } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VaultSnapshot } from '../../../shared/contracts.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { operationRecords, type RecordView } from './records'

const sections = {
  scripts: {
    title: 'Documented scripts',
    description: 'Filenames marked as inline code in workflow notes are references only. No approved commands are connected.',
    action: 'Run now',
  },
  schedules: {
    title: 'Documented schedules',
    description: 'Schedules come from workflow notes. Live state and next run are unknown. Changes are unavailable.',
    action: 'Edit schedule',
  },
  history: {
    title: 'Run evidence',
    description: 'These are source notes, not a complete execution log. Reports can overlap and never change task status.',
    action: 'Retry run',
  },
}

const statusLabels = { passed: 'Passed', failed: 'Failed', warning: 'Warning', unknown: 'Unknown result' }
const pageSize = 24
const scanFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })

export function RecordPanel({ view, snapshot, onOpenSource }: {
  view: RecordView
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
}) {
  const description = useId()
  const [limit, setLimit] = useState(pageSize)
  const firstNewNote = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (limit > pageSize) firstNewNote.current?.focus()
  }, [limit])
  const records = useMemo(() => operationRecords(snapshot, view), [snapshot, view])
  const section = sections[view]
  const scannedAt = Date.parse(snapshot.scannedAt)
  return (
    <div className="wc-records">
      <header>
        <div>
          <h2>{section.title}</h2>
          <p id={description}>{section.description}</p>
        </div>
        <Button disabled aria-describedby={description}><LockKeyhole aria-hidden="true" />{section.action}</Button>
      </header>
      <div className="wc-connections">
        <span><Cable size={15} aria-hidden="true" /> Agent not connected</span>
        <span>Scheduler not connected</span>
        {Number.isFinite(scannedAt) && <span>Vault scan
          <time className="mono" dateTime={snapshot.scannedAt} title={snapshot.scannedAt}>{scanFormat.format(scannedAt)}</time>
        </span>}
      </div>
      {!records.length ? (
        <EmptyState className="wc-record-empty">{view === 'history' ? 'No run evidence indexed.' : 'No workflows indexed.'}</EmptyState>
      ) : (
        <ul role="list" aria-label={section.title}>
          {records.slice(0, limit).map((record, index) => (
            <li key={record.path}>
              <div>
                <div className="wc-record-meta">
                  <span>{record.source}</span>
                  {view === 'history' && (record.date
                    ? <time className="mono" dateTime={record.date}>{record.date}</time>
                    : <span>No indexed date</span>)}
                  {record.status && <Badge variant="outline" data-result={record.status}>{statusLabels[record.status]}</Badge>}
                </div>
                <h3 ref={index === limit - pageSize ? firstNewNote : undefined} tabIndex={-1}>{record.title}</h3>
                <p>{record.detail}</p>
                {record.references?.map(name => <code className="mono" key={name}>{name}</code>)}
                <p className="mono wc-record-path">{record.path}</p>
              </div>
              <Button variant="ghost" aria-label={`Open in Obsidian: ${record.title} · ${record.path}`}
                onClick={() => onOpenSource(record.path)}>
                <ExternalLink aria-hidden="true" /> Open in Obsidian
              </Button>
            </li>
          ))}
        </ul>
      )}
      {records.length > pageSize && (
        <footer>
          <span role="status">{Math.min(limit, records.length)} of {records.length} notes</span>
          {limit < records.length && <Button onClick={() => setLimit(limit + pageSize)}>Show more notes</Button>}
        </footer>
      )}
    </div>
  )
}
