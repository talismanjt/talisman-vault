import { ArrowLeft, BookOpen, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { bookStatuses, type ReadingLog, type VaultNote } from '../../../shared/contracts'
import { watchEditReturn, type EditStatus } from '@/modules/library'
import { markdownProse } from '../../../shared/markdown'
import { ReadingHandoff, type ReadingActions } from './reading-handoff'
import './learning.css'

interface LearningProps extends ReadingActions {
  initialBook?: string
  previewing: boolean
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
function sessionLabel(log: ReadingLog) {
  const date = log.date ? dateFormat.format(new Date(`${log.date}T00:00:00Z`)) : 'Undated'
  return log.pages ? `${date} · Pages ${log.pages}` : date
}

function reflection(body: string) {
  const lines = markdownProse(body.slice(0, 4096)).split(/\r?\n/)
  const first = lines.findIndex(line => /^##\s+What stayed with me\?/i.test(line))
  return lines.slice(first + 1)
    .filter(line => !/^\s*(?:#|Tags:|\[\[.*?\]\]\s*·|What does this change, or what do I want to try\?)/i.test(line))
    .join(' ').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, name, alias) => alias || name)
    .replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220)
}

const matchLabels = { link: '', folder: 'Folder match only', ambiguous: 'Ambiguous book link', unresolved: 'No book link resolved' }

export function Learning({ initialBook, previewing, ...actions }: Readonly<LearningProps>) {
  const { snapshot, onOpen } = actions
  const { books, readingLogs, humanNotes } = snapshot
  const [selected, setSelected] = useState(initialBook ?? books[0]?.path)
  const [all, setAll] = useState(false)
  const [drilled, setDrilled] = useState(!!initialBook)
  const origin = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLHeadingElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const scroll = useRef(0)
  const editWatch = useRef<ReturnType<typeof watchEditReturn>>(null)
  const [editing, setEditing] = useState<{ path: string; status: EditStatus }>()
  useLayoutEffect(() => { editWatch.current?.observe(snapshot) }, [snapshot])
  useLayoutEffect(() => () => {
    editWatch.current?.stop()
    editWatch.current = null
  }, [])

  async function edit(note: VaultNote) {
    editWatch.current?.stop()
    const watch = watchEditReturn(window, snapshot.vaultId, note, actions.onRefresh,
      status => setEditing({ path: note.path, status }))
    editWatch.current = watch
    if (!await onOpen(note.path) && editWatch.current === watch) {
      watch.stop()
      editWatch.current = null
      setEditing(undefined)
    }
  }
  const book = books.find(item => item.path === selected) ?? books[0]
  const showAll = all || !book
  const byBook = useMemo(() => {
    const grouped = new Map<string, ReadingLog[]>()
    for (const log of readingLogs) {
      if (!log.bookPath) continue
      const group = grouped.get(log.bookPath) ?? []
      group.push(log)
      grouped.set(log.bookPath, group)
    }
    return grouped
  }, [readingLogs])
  const notes = useMemo(() => new Map(humanNotes.map(note => [note.path, note])), [humanNotes])
  const titles = useMemo(() => new Map(books.map(item => [item.path, item.title])), [books])
  const duplicates = useMemo(() => {
    const seen = new Set<string>(), repeated = new Set<string>()
    for (const { title } of books) {
      if (seen.has(title)) repeated.add(title)
      seen.add(title)
    }
    return repeated
  }, [books])
  const sessions = showAll ? readingLogs : byBook.get(book.path) ?? []

  function onPreview(path: string) {
    setDrilled(true)
    actions.onPreview(path)
  }

  function choose(trigger: HTMLButtonElement, path?: string) {
    editWatch.current?.stop()
    editWatch.current = null
    setEditing(undefined)
    origin.current = trigger
    scroll.current = window.scrollY
    setAll(!path)
    if (path) setSelected(path)
    setDrilled(true)
    requestAnimationFrame(() => {
      panel.current?.parentElement?.scrollTo(0, 0)
      if (!trigger.getClientRects().length) {
        panel.current?.focus({ preventScroll: true })
        panel.current?.parentElement?.scrollIntoView({ block: 'start' })
      }
    })
  }

  function back() {
    setDrilled(false)
    requestAnimationFrame(() => {
      window.scrollTo(0, scroll.current)
      const current = origin.current
      if (current?.isConnected) current.focus()
      else listHeading.current?.focus()
    })
  }

  return <div className="learning" data-detail={drilled || previewing || !books.length} onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && drilled && !previewing && matchMedia('(max-width: 1119px)').matches) {
      event.preventDefault()
      back()
    }
  }}>
    <section className="reading-catalog" aria-labelledby="reading-list">
      <div className="reading-tools">
        <h2 id="reading-list" ref={listHeading} tabIndex={-1}>Reading list</h2>
        <Button aria-pressed={showAll} onClick={event => choose(event.currentTarget)}>All logs</Button>
      </div>
      {!books.length && <p className="muted">Add a book note in Obsidian under Source Material → Books, then refresh.</p>}
      {bookStatuses.map(status => {
        const group = books.filter(item => item.status === status)
        if (!group.length) return null
        return <div key={status}>
          <h3>{status === 'Unknown' ? 'Needs status' : status} · {group.length}</h3>
          <ul>{group.map(item => {
            const latest = byBook.get(item.path)?.find(log => log.match === 'link')
            return <li key={item.path}>
              <Button variant="item" className="reading-choice" aria-current={!showAll && book.path === item.path ? 'true' : undefined}
                onClick={event => choose(event.currentTarget, item.path)}>
                <BookOpen aria-hidden="true" />
                <span><strong>{item.title}</strong>
                  {item.author && <span className="muted">{item.author}</span>}
                  {duplicates.has(item.title) && <small>{item.path}</small>}
                  {latest && <span className="last-session">{sessionLabel(latest)}</span>}
                </span>
                <ChevronRight aria-hidden="true" />
              </Button>
            </li>
          })}</ul>
        </div>
      })}
      <Button variant="ghost" className="jump-logs" onClick={() => panel.current?.focus()}>Jump to logs</Button>
    </section>
    <section className="reading-sessions" aria-labelledby="reading-title">
      {!!books.length && <Button variant="ghost" className="reading-back" onClick={back}><ArrowLeft />Back to reading list</Button>}
      <h2 id="reading-title" ref={panel} tabIndex={-1}>{showAll ? 'All logs' : book.title}</h2>
      {!showAll && <>
        <p className="muted">{[book.author, book.status === 'Unknown' ? 'Needs status' : book.status].filter(Boolean).join(' · ')}</p>
        {duplicates.has(book.title) && <small>{book.path}</small>}
        <ReadingHandoff key={book.path} bookPath={book.path} {...actions} onPreview={onPreview} />
      </>}
      {!books.length && <p className="muted">No books indexed. Add a book in Obsidian and refresh.</p>}
      <h3>Reading logs · {sessions.length}</h3>
      {!sessions.length && <p className="muted">{showAll ? 'No sessions indexed yet.' : 'No sessions for this book yet.'}</p>}
      <ol>{sessions.map((log, index) => {
        const note = notes.get(log.path)
        const text = note && reflection(note.body)
        const label = sessionLabel(log)
        const name = log.bookPath && titles.get(log.bookPath)
        return <li key={log.path} className="reading-session">
          {showAll && <div className="last-session">{name && duplicates.has(name) ? log.bookPath : name || note?.title}</div>}
          <strong>{label}</strong>
          {log.match !== 'link' && <p className="match-source">{matchLabels[log.match]} · {log.path.split('/').slice(-2).join('/')}</p>}
          {text && <p>{text}</p>}
          <div className="reading-tools">
            <Button variant="link" aria-label={`Preview log ${index + 1}: ${label}`} onClick={() => onPreview(log.path)}>Preview log</Button>
            {note && <Button variant="ghost" disabled={actions.busy} aria-label={`Edit in Obsidian · Log ${index + 1}: ${label}`}
              onClick={() => void edit(note)}>Edit in Obsidian</Button>}
            {editing?.path === log.path && <Button aria-disabled={actions.busy}
              onClick={() => { if (!actions.busy) void editWatch.current?.check() }}>Check for changes</Button>}
          </div>
          {editing?.path === log.path && <p role="status" className="muted">{{
            requested: 'Edit and save this log in Obsidian.', checking: 'Checking this log…',
            changed: 'Log updated.', unchanged: 'No indexed changes yet.', failed: 'Could not check this log.',
            missing: 'Log unavailable.',
          }[editing.status]}</p>}
        </li>
      })}</ol>
    </section>
  </div>
}
