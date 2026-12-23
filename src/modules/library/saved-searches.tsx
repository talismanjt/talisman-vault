import { FolderSearch, Trash2, X } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { facets, normalize, type Filters } from './catalog'
import { nameLimit, type SavedSearch } from './preferences'

function summary(filters: Filters) {
  return [filters.scope, filters.query && `“${filters.query}”`,
    ...facets.map(key => filters[key] && `${key}: ${filters[key]}`),
    filters.scope !== 'Recents' && filters.sort].filter(Boolean).join(' · ')
}

interface Props {
  saved: SavedSearch[]
  filters: Filters
  onChange: (saved: SavedSearch[]) => void
  onApply: (filters: Filters) => void
}

export function SavedSearches({ saved, filters, onChange, onApply }: Props) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const duplicate = saved.some(item => normalize(item.name) === normalize(name))
  return (
    <Dialog.Root open={open} onOpenChange={next => { setOpen(next); setName('') }}>
      <Dialog.Trigger asChild>
        <Button className="library-saved-trigger" variant="ghost" aria-label="Saved searches" title="Saved searches">
          <FolderSearch aria-hidden="true" /><span>Saved searches</span>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="search-overlay" />
        <Dialog.Content className="search-dialog library-entry">
          <div className="search-title">
            <Dialog.Title>Saved searches</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close"><X /></Button></Dialog.Close>
          </div>
          <Dialog.Description>Save filters on this Mac for this vault and workspace. Results use the latest index.</Dialog.Description>
          <form onSubmit={event => {
            event.preventDefault()
            if (!name.trim() || duplicate) return
            onChange([{ name: name.trim(), filters }, ...saved])
            setOpen(false)
          }}>
            <p className="muted">{summary(filters)}</p>
            <label>Search name
              <Input ref={input} value={name} maxLength={nameLimit} required onChange={event => setName(event.target.value)} />
            </label>
            {duplicate && <p role="status">Choose another name or remove the existing search.</p>}
            <Button variant="primary" type="submit" disabled={!name.trim() || duplicate}>Save search</Button>
          </form>
          {saved.length ? <ul className="library-saved">
            {saved.map(item => <li key={item.name}>
              <Dialog.Close asChild>
                <Button variant="ghost" aria-label={`Apply ${item.name}`} onClick={() => onApply(item.filters)}>
                  <span>{item.name}<small>{summary(item.filters)}</small></span>
                </Button>
              </Dialog.Close>
              <Button size="icon" variant="ghost" aria-label={`Delete ${item.name}`} onClick={() => {
                onChange(saved.filter(other => other !== item))
                input.current?.focus()
              }}><Trash2 /></Button>
            </li>)}
          </ul> : <p className="muted">No saved searches yet.</p>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
