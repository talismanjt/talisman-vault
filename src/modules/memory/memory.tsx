import { ArrowRight, BookOpen, BookmarkCheck, Clock3, FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VaultNote } from '../../../shared/contracts'
import type { MemoryChange, MemoryItem, ReviewState } from '../../../shared/memory'
import { queryLimit, queryTerms } from '../../../shared/recall'
import { ErrorMessage } from '@/components/shared/feedback'
import { SearchField } from '@/components/shared/search-field'
import { ViewSwitch } from '@/components/shared/view-switch'
import { Button } from '@/components/ui/button'
import { AlertDialog } from '@/components/ui/dialog'
import { needsReview, type Memory, type MemoryVisit } from './use-memory'
import './memory.css'

interface Props {
  memory: Memory
  initial?: MemoryVisit
  notes: VaultNote[]
  onRead: (path: string, fragment?: string) => void
  onPlan: (path: string, fragment: string) => void
  onSearch: () => void
}

const views = ['All saved', 'Review', 'Kept', 'Later'] as const
type Filter = typeof views[number]
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const stamp = (value: string) => <time dateTime={value}>{date.format(new Date(value))}</time>
const pageSize = 20
function shortText(text: string) {
  return text.length > 64 ? `${text.slice(0, 64).replace(/\p{Cs}$/u, '').trimEnd()}…` : text
}

export function MemoryPage({ memory, notes, initial, onRead, onPlan, onSearch }: Props) {
  const { workspace, items, now, busy, capture, problem, loading } = memory
  const [view, setView] = useState<Filter>(initial?.review ? 'Review' : 'All saved')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const [error, setError] = useState('')
  const [remove, setRemove] = useState<MemoryItem>()
  const [pinned, setPinned] = useState(initial?.id)
  const index = useMemo(() => new Map(notes.map(note => [note.path, note])), [notes])
  const terms = queryTerms(query)
  const list = useRef<HTMLUListElement>(null)
  const summary = useRef<HTMLParagraphElement>(null)
  const deleteTrigger = useRef<HTMLButtonElement | null>(null)
  const deletedRow = useRef<number | undefined>(undefined)
  const selected = items.find(item => pinned && item.id === pinned)
  const matches = items.filter(item => {
    if (item === selected) return false
    if (view === 'Review' && !needsReview(item, now)) return false
    if (view === 'Kept' && item.state !== 'kept') return false
    if (view === 'Later' && (item.state !== 'later' || needsReview(item, now))) return false
    const source = item.source
    const text = [item.text, source?.path, source?.fragment, source && index.get(source.path)?.title].join(' ').normalize('NFC').toLowerCase()
    return terms.every(term => text.includes(term))
  })
  if (selected) matches.unshift(selected)
  const shown = matches.slice(0, limit)

  useLayoutEffect(() => {
    if (!pinned || loading) return
    const frame = requestAnimationFrame(() => {
      const target = selected ? list.current?.querySelector<HTMLElement>('[data-match=true]') : null
      ;(target ?? summary.current)?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [pinned, selected?.id, loading])

  function filter(view: Filter, query: string) {
    setPinned(undefined)
    setView(view)
    setQuery(query)
    setLimit(pageSize)
  }

  function focusRow(row: number) {
    const children = list.current?.children
    const next = children?.item(Math.min(row, children.length - 1))?.querySelector<HTMLElement>('article')
    ;(next ?? summary.current)?.focus()
  }

  async function act(input: MemoryChange, row: number) {
    setError('')
    try {
      await memory.change(input)
      setPinned(undefined)
      if (input.kind === 'delete') {
        // The modal owns focus until Radix releases its focus trap.
        deletedRow.current = row
        setRemove(undefined)
      } else requestAnimationFrame(() => focusRow(row))
    } catch (error) { setError((error as Error).message) }
  }

  return <section className="memory-view" aria-label={`${workspace} Memory`} onBlur={event => {
    if (!event.relatedTarget && !event.currentTarget.checkVisibility()) document.getElementById('inspector-title')?.focus()
  }}>
    <div className="memory-tools">
      <SearchField value={query} aria-label="Search saved thoughts" placeholder="Search thoughts or sources…"
        onChange={event => filter(view, event.target.value)} maxLength={queryLimit} />
      <Button onClick={onSearch}><Search /> Find a passage</Button>
      <Button variant="primary" onClick={() => capture()} disabled={busy} aria-keyshortcuts="Meta+Shift+M Control+Shift+M">
        <Plus /> Capture thought
      </Button>
    </div>
    <div className="memory-tools">
      <ViewSwitch label="Memory view" options={views} value={view} onChange={choice => filter(choice, query)} />
      <p className="muted" tabIndex={-1} role="status" ref={summary}>
        {loading ? 'Reading Memory…' : problem ? 'Memory unavailable' : pinned && !selected ? 'That thought is no longer available.'
          : `${matches.length} ${matches.length === 1 ? 'thought' : 'thoughts'} · ${memory.review.length} to review`}
      </p>
    </div>
    {problem && <div className="memory-tools"><ErrorMessage>{problem}</ErrorMessage>
      <Button onClick={() => void memory.reload()}>Reload Memory</Button></div>}
    {error && !remove && <div className="memory-tools"><ErrorMessage>{error}</ErrorMessage>
      <Button onClick={() => { setError(''); void memory.reload() }}>Reload Memory</Button></div>}
    {!matches.length && !problem && !loading && <div className="memory-empty">
      <BookOpen aria-hidden="true" />
      <h2>{query ? 'No matching thoughts' : view === 'Review' ? 'You’re caught up' : view === 'Later'
        ? 'Nothing set aside' : view === 'Kept' ? 'Nothing kept yet' : 'What would you like to remember?'}</h2>
      <p>{query ? 'Try another phrase, or search the notes in this workspace.'
        : view === 'Review' ? 'New thoughts and reminders come here when they’re ready.'
        : view === 'Later' ? 'Choose Tomorrow on a thought to bring it back in a day.'
        : view === 'Kept' ? 'Choose Keep on a thought to put it here.'
        : 'Capture a thought with ⌘⇧M. To keep the source with it, open a note and choose Save to Memory.'}</p>
      {(query || view !== 'All saved') && <Button onClick={() => filter('All saved', '')}>Show all saved</Button>}
    </div>}
    <ul className="thought-list" aria-label="Saved thoughts" ref={list}>
      {shown.map((item, row) => {
        const { source, id, revision } = item
        const note = source && index.get(source.path)
        const review = (state: ReviewState) => void act({ kind: 'review', state, id, revision }, row)
        const due = needsReview(item, now)
        return <li key={id}>
          <article tabIndex={-1} data-match={item === selected} aria-label={shortText(item.text)}>
            <header>
              <span className="thought-state" data-due={due}>{due ? 'Review' : item.state === 'kept' ? 'Kept' : 'Later'}</span>
              <small className="muted">{item.reviewAt ? <>Review {stamp(item.reviewAt)}</> : <>Saved {stamp(item.createdAt)}</>}</small>
            </header>
            <p className="thought-text" id={`thought-${id}`}>{item.text}</p>
            {source && <div className="thought-citation">
              {note ? <Button variant="link" onClick={() => onRead(source.path, source.fragment)}>
                <FileText />{note.title}{source.fragment && ` › ${source.fragment}`} <ArrowRight />
              </Button> : <strong>Source unavailable · refresh or check its location.</strong>}
              <span className="mono">{source.path}</span>
            </div>}
            <div className="thought-controls">
              {item.state !== 'kept' && <Button disabled={busy} onClick={() => review('kept')}><BookmarkCheck /> Keep</Button>}
              {due && <Button disabled={busy} onClick={() => review('later')}><Clock3 /> Tomorrow</Button>}
              {!due && <Button disabled={busy} onClick={() => review('inbox')}>Review again</Button>}
              {note && source && /^(?:00 Human|01 Machine\/Projects\/[^/]+)\/.+\.md$/i.test(source.path) &&
                <Button disabled={busy} onClick={() => onPlan(source.path, source.fragment ?? '')}>Plan a follow-up</Button>}
              <Button variant="ghost" disabled={busy} aria-label={`Edit ${shortText(item.text)}`}
                onClick={event => capture(item.text, source, item, event.currentTarget, row)}><Pencil /> Edit</Button>
              <Button variant="ghost" disabled={busy} aria-label={`Delete ${shortText(item.text)}`} onClick={event => {
                deleteTrigger.current = event.currentTarget
                setError('')
                setRemove(item)
              }}><Trash2 /> Delete</Button>
            </div>
          </article>
        </li>
      })}
    </ul>
    {shown.length < matches.length && <Button onClick={() => {
      setLimit(limit + pageSize)
      requestAnimationFrame(() => list.current?.children.item(limit)?.querySelector('article')?.focus())
    }}>Show more thoughts</Button>}
    <AlertDialog.Root open={!!remove} onOpenChange={open => { if (!open && !busy) { setRemove(undefined); setError('') } }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay />
        <AlertDialog.Content className="thought-editor" onCloseAutoFocus={event => {
          event.preventDefault()
          if (deletedRow.current !== undefined) focusRow(deletedRow.current)
          else deleteTrigger.current?.focus()
          deletedRow.current = undefined
          deleteTrigger.current = null
        }}>
          <AlertDialog.Title>Delete this thought?</AlertDialog.Title>
          <AlertDialog.Description>This permanently removes it from {workspace} Memory on this Mac. The original note stays unchanged.</AlertDialog.Description>
          {remove && (remove.text.length <= 200 ? <p>{remove.text}</p> :
            <details><summary>{shortText(remove.text)} Show full thought</summary><p className="thought-text">{remove.text}</p></details>)}
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="thought-controls">
            <AlertDialog.Cancel asChild><Button disabled={busy}>Cancel</Button></AlertDialog.Cancel>
            {remove && <Button variant="destructive" disabled={busy} onClick={() =>
              void act({ kind: 'delete', id: remove.id, revision: remove.revision }, shown.indexOf(remove))}>Delete thought</Button>}
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </section>
}
