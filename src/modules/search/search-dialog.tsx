import { ArrowUpRight, Search, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useRef, useState } from 'react'
import type { SearchEntry } from '@/lib/workspace'
import { Button } from '@/components/ui/button'

interface SearchDialogProps {
  open: boolean
  indexed: boolean
  entries: SearchEntry[]
  onOpenChange: (open: boolean) => void
  onPick: (entry: SearchEntry) => void
  onRestoreFocus: () => void
}

export function SearchDialog({ open, indexed, entries, onOpenChange, onPick, onRestoreFocus }: SearchDialogProps) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const input = useRef<HTMLInputElement>(null)
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const results = terms.length ? entries.filter((entry) => terms.every((term) => entry.terms.includes(term))) : []
  const shown = results.slice(0, limit)
  const feedback = !indexed ? 'Choose a vault to search.'
    : !terms.length ? 'Search by title, path, project or status.'
    : results.length > shown.length ? `Showing ${shown.length} of ${results.length} matches. Refine to see more.`
    : results.length ? `${results.length} ${results.length === 1 ? 'match' : 'matches'}.`
    : 'No matches found.'

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="search-overlay" />
        <Dialog.Content
          className="search-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            input.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            setQuery('')
            setLimit(30)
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
            Find tasks and notes across Human and Machine. Press Enter for the first match, or Tab to choose a result.
          </Dialog.Description>
          <div className="search-field">
            <Search aria-hidden="true" size={17} />
            <input
              ref={input} type="search" value={query} aria-label="Search tasks, notes and workflows"
              placeholder="Search title, path or project…"
              onChange={(event) => { setQuery(event.target.value); setLimit(30) }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && shown[0]) {
                  event.preventDefault()
                  onPick(shown[0])
                }
              }}
            />
          </div>
          <p className="search-feedback mono" role="status">{feedback}</p>
          {shown.length > 0 && (
            <ul className="search-results" aria-label="Search results">
              {shown.map((entry) => (
                <li key={`${entry.selection.kind}:${entry.selection.path}`}>
                  <button type="button" className="search-result" onClick={() => onPick(entry)}>
                    <span><strong>{entry.title}</strong><small>{entry.view.workspace} · {entry.context}</small></span>
                    <ArrowUpRight aria-hidden="true" size={15} />
                  </button>
                </li>
              ))}
              {shown.length < results.length && <li><Button onClick={event => {
                const list = event.currentTarget.closest('ul')
                setLimit(limit + 30)
                requestAnimationFrame(() => list?.querySelectorAll<HTMLButtonElement>('.search-result')[limit]?.focus())
              }}>Show more results</Button></li>}
            </ul>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
