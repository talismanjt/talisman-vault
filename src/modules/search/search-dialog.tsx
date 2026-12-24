import { ArrowUpRight, CornerDownLeft, X } from 'lucide-react'
import { SearchField } from '@/components/shared/search-field'
import { Dialog } from '@/components/ui/dialog'
import { useMemo, useRef, useState } from 'react'
import { searchId, type SearchAction, type SearchEntry, type SearchPosition, type Workspace } from '@/lib/workspace'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/choice'
import { type createRecall, queryLimit, type RecallHit } from '../../../shared/recall'
import './search.css'

interface SearchDialogProps {
  open: boolean
  indexed: boolean
  workspace: Workspace
  recall: ReturnType<typeof createRecall<SearchEntry>>
  initial?: SearchPosition
  onOpenChange: (open: boolean) => void
  onPick: (hit: RecallHit<SearchEntry>, position: SearchPosition) => void
  onAction: (action: SearchAction) => void
  onRestoreFocus: () => void
}

function highlight(text: string, terms: string[]) {
  const literal = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  if (!literal) return text
  return text.split(new RegExp(`(${literal})`, 'iu')).map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part)
}

export function SearchDialog({ open, indexed, workspace, recall, initial, onOpenChange, onPick, onAction, onRestoreFocus }: SearchDialogProps) {
  const [query, setQuery] = useState(initial?.query ?? '')
  const [limit, setLimit] = useState(initial?.limit ?? 30)
  const [allNotes, setAllNotes] = useState(initial?.allNotes ?? false)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLUListElement>(null)
  const commands = query.trimStart().startsWith('>')
  const { hits, terms, total } = useMemo(() => recall(open && !commands ? query : '', limit,
    entry => entry.view.workspace === workspace || (allNotes && ['note', 'task', 'brief', 'workflow'].includes(entry.selection.kind))),
  [recall, open, commands, query, limit, workspace, allNotes])
  const options: [SearchAction, string, string][] = [
    ['capture', 'Capture thought', '⌘⇧M'], ['new-card', 'New Planner card', '⌘N'], ['review', 'Review thoughts', 'Memory'],
    ['memory', 'Open Memory', workspace], ['today', 'Go to Today', workspace], ['library', 'Browse Library', workspace],
    ['planner', 'Open Planner', workspace], ['graph', 'Open knowledge graph', workspace],
    ...(workspace === 'Machine' ? [['projects', 'Open Projects', 'Machine'], ['kanban', 'Open Kanban', 'Machine'],
      ['health', 'Check Health', 'Machine'], ['operations', 'Open Operations', 'Machine']] as [SearchAction, string, string][]
      : [['learning', 'Open Learning', 'Human'], ['youtube', 'Open Videos', 'Human']] as [SearchAction, string, string][]),
    ['settings', 'Open Settings', '⌘,'],
  ]
  const filter = query.trimStart().replace(/^>/, '').trim().toLowerCase()
  const actions = indexed ? options.filter(([, label]) => filter.split(/\s+/).every(term => label.toLowerCase().includes(term)))
    .slice(0, !commands && !filter ? 3 : undefined) : []
  const feedback = !indexed ? 'Choose a vault to search.'
    : commands ? `${actions.length} ${actions.length === 1 ? 'action' : 'actions'}`
    : !terms.length ? 'Quick actions'
    : total > hits.length ? `Showing ${hits.length} of ${total} matches.`
    : total ? `${total} ${total === 1 ? 'match' : 'matches'}.`
    : actions.length ? 'Matching actions' : 'No matches found.'

  function pick(index: number) {
    onPick(hits[index], { workspace, match: searchId(hits[index].entry), query, allNotes, limit })
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="search-overlay" />
        <Dialog.Content
          className="search-dialog"
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey ||
              !['ArrowDown', 'ArrowUp'].includes(event.key) || !(event.target instanceof HTMLButtonElement)) return
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.search-results button, .search-actions button'))
            const index = buttons.indexOf(event.target)
            if (index < 0) return
            event.preventDefault()
            if (event.key === 'ArrowUp' && !index) input.current?.focus()
            else buttons[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus()
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            const previous = initial && results.current?.querySelector<HTMLButtonElement>(`[data-match="${CSS.escape(initial.match)}"]`)
            if (previous) previous.focus()
            else input.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            onRestoreFocus()
          }}
        >
          <div className="search-title">
            <Dialog.Title>Search vault</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close search"><X /></Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="search-description">
            Search {workspace} notes, cards and thoughts. Use quotes for a phrase or &gt; for actions. Enter opens the first match.
          </Dialog.Description>
          <SearchField
              ref={input} controlSize="lg" value={query} aria-label="Search tasks, notes and workflows"
              maxLength={queryLimit} placeholder="Search a passage, title, path or action…"
              onChange={(event) => { setQuery(event.target.value); setLimit(30) }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.repeat) return
                if (event.key === 'Enter' && (hits.length || actions.length)) {
                  event.preventDefault()
                  if (hits.length) pick(0)
                  else onAction(actions[0][0])
                }
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  event.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>('.search-result')?.focus()
                }
              }}
            />
          <div className="search-scope">
            <p className="search-feedback mono" role="status">{feedback}</p>
            {indexed && !commands && <label><Checkbox checked={allNotes} onChange={event => {
              setAllNotes(event.target.checked)
              setLimit(30)
            }} /> Include {workspace === 'Human' ? 'Machine' : 'Human'} notes</label>}
          </div>
          {hits.length > 0 && (
            <ul ref={results} className="search-results" aria-label="Search results">
              {hits.map(({ entry, reason, excerpt, fragment }, index) => (
                <li key={searchId(entry)}>
                  <Button variant="item" type="button" data-match={searchId(entry)} className="search-result" onClick={() => pick(index)}>
                    <span><small>{entry.view.workspace} · {entry.context} · {reason}</small>
                      <strong>{highlight(entry.title, terms)}</strong>
                      {excerpt && excerpt !== entry.title && <span className="match-excerpt">{highlight(excerpt, terms)}</span>}
                      {entry.path && <small className="mono">{entry.path}{fragment && ` › ${fragment}`}</small>}
                    </span>
                    <ArrowUpRight aria-hidden="true" size={15} />
                  </Button>
                </li>
              ))}
              {hits.length < total && <li><Button onClick={event => {
                const list = event.currentTarget.closest('ul')
                setLimit(limit + 30)
                requestAnimationFrame(() => list?.querySelectorAll<HTMLButtonElement>('.search-result')[limit]?.focus())
              }}>Show more results</Button></li>}
            </ul>
          )}
          {!!actions.length && <ul className="search-actions" aria-label="Actions">
            {actions.map(([action, label, hint]) => <li key={action}>
              <Button variant="item" className="search-result" onClick={() => onAction(action)}>
                <CornerDownLeft aria-hidden="true" size={15} /><span>{label}</span><small>{hint}</small>
              </Button>
            </li>)}
          </ul>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
