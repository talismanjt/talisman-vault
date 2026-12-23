import { BookOpen, ExternalLink, LayoutList, Plus, Table2, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VaultNote, VaultSnapshot } from '../../shared/contracts.js'
import type { Selection, Workspace } from '../lib/workspace'
import { collections, defaults, facets, filterRows, indexNotes, normalize, noteType, sorts, type Filters } from './library/catalog'
import { queryLimit, recentLimit, scopes, useLibraryPreferences } from './library/preferences'
import { Results } from './library/results'
import { SavedSearches } from './library/saved-searches'
import { Button } from './ui/button'
import { Input } from './ui/input'
import './library-browser.css'

interface LibraryProps {
  vaultId: string
  notes: VaultNote[]
  workspace: Workspace
  selectedPath?: string
  onSelect: (selection: Selection) => void
  onRefresh: () => Promise<VaultSnapshot | null | undefined>
  onOpenVault: () => Promise<void>
}

const pageSize = 50
const allLabels = { folder: 'All folders', type: 'All types', topic: 'All topics', tag: 'All tags', status: 'All statuses' }

export function LibraryBrowser({ vaultId, notes, workspace, selectedPath, onSelect, onRefresh, onOpenVault }: LibraryProps) {
  const { preferences, setPreferences, list, unavailable } = useLibraryPreferences(vaultId, workspace)
  const search = useRef<HTMLInputElement>(null)
  const focusRow = useRef<number | null>(null)
  const revealed = useRef<string | undefined>(undefined)
  const index = useMemo(() => indexNotes(notes), [notes])
  const { filters, table, recent, saved } = preferences
  const { query, scope, sort } = filters
  const bookmarks = useMemo(() => new Set(preferences.bookmarks.filter(path => index.paths.has(path))), [index, preferences.bookmarks])
  const recentCount = recent.filter(path => index.paths.has(path)).length
  const filtered = query || scope !== defaults.scope || facets.some(key => filters[key])
  const results = useMemo(() => filterRows(index.rows, filters, bookmarks, recent), [index, filters, bookmarks, recent])
  const pages = Math.ceil(results.length / pageSize)
  const page = Math.max(0, Math.min(preferences.page, pages - 1))
  const shown = results.slice(page * pageSize, (page + 1) * pageSize)
  const selection = selectedPath && index.paths.has(selectedPath) ? selectedPath : undefined
  const position = selection ? results.findIndex(row => row.note.path === selection) : -1
  const outside = selection && position < 0 ? index.rows.find(row => row.note.path === selection) : undefined

  function change(patch: Partial<Filters>) {
    setPreferences(current => ({ ...current, filters: { ...current.filters, ...patch }, page: 0 }))
    list.current?.scrollTo(0, 0)
  }

  function turnPage(next: number) {
    focusRow.current = 0
    setPreferences(current => ({ ...current, page: next }))
    list.current?.scrollTo(0, 0)
  }

  function toggleBookmark(path: string, row: number) {
    if (scope === 'Bookmarks') focusRow.current = row
    setPreferences(current => ({
      ...current, page: scope === 'Bookmarks' && page && shown.length === 1 ? page - 1 : page,
      bookmarks: bookmarks.has(path) ? current.bookmarks.filter(item => item !== path) : [...current.bookmarks, path],
    }))
  }

  // Only explicit pagination or removal moves focus. Re-indexing and automatic
  // reveals leave typing and the reader's keyboard return path alone.
  useLayoutEffect(() => {
    if (focusRow.current === null) return
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('.note-row')
    const target = buttons?.[Math.min(focusRow.current, buttons.length - 1)] ?? search.current
    focusRow.current = null
    target?.focus()
  }, [preferences, list])

  // Record actual opens, including links from Today, the reader and search.
  useLayoutEffect(() => {
    if (!selection) return
    setPreferences(current => current.recent[0] === selection ? current : {
      ...current, recent: [selection, ...current.recent.filter(path => path !== selection)].slice(0, recentLimit),
    })
  }, [selection, setPreferences])

  useLayoutEffect(() => {
    if (!selection) {
      revealed.current = undefined
      return
    }
    if (revealed.current === selection || (scope === 'Recents' && recent[0] !== selection)) return
    const next = Math.floor(position / pageSize)
    if (position >= 0 && next !== page) {
      setPreferences(current => ({ ...current, page: next }))
      return
    }
    list.current?.querySelector('.note-row[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
    revealed.current = selection
  }, [selection, position, page, scope, recent, list, setPreferences])

  return (
    <section className="panel library-browser" aria-label={`${workspace} library`}>
      <div className="panel-header">
        <h2><BookOpen size={16} aria-hidden="true" />Vault notes</h2>
        <div className="library-tools">
          <SavedSearches saved={saved} filters={filters} onApply={change}
            onChange={saved => setPreferences(current => ({ ...current, saved }))} />
          <Button size="icon" aria-label="Compact table" title={table ? 'Show cards' : 'Compact table'} aria-pressed={table}
            onClick={() => setPreferences(current => ({ ...current, table: !current.table }))}>
            {table ? <LayoutList /> : <Table2 />}
          </Button>
          {workspace === 'Human' && <NewEntry notes={notes} onRefresh={onRefresh} onOpenVault={onOpenVault} onSelect={onSelect} />}
        </div>
      </div>
      {unavailable && <p className="library-warning" role="status">Library preferences could not be saved on this Mac.</p>}
      <div className="library-filters">
        <Input ref={search} type="search" aria-label="Search library" placeholder="Search notes and metadata…" value={query} maxLength={queryLimit}
          onChange={event => change({ query: event.target.value })}
          onKeyDown={event => {
            if (!event.nativeEvent.isComposing && (event.key === 'ArrowDown' || event.key === 'Enter')) {
              event.preventDefault()
              list.current?.querySelector('button')?.focus()
            }
          }} />
        <select aria-label="Browse library" value={scope} onChange={event => change({ scope: event.target.value })}>
          {scopes.map((label, i) => <option value={label} key={label}>{label} · {[notes.length, recentCount, bookmarks.size][i]}</option>)}
        </select>
        {facets.map(key => (
          <select key={key} aria-label={`Filter by ${key}`} value={filters[key]} onChange={event => change({ [key]: event.target.value })}>
            <option value="">{allLabels[key]}</option>
            {filters[key] && !index[key].includes(filters[key]) && <option value={filters[key]}>{filters[key]} (missing)</option>}
            {index[key].map(value => <option key={value}>{value}</option>)}
          </select>
        ))}
      </div>
      {outside && <button type="button" className="note-row library-outside" aria-pressed="true"
        onClick={() => onSelect({ kind: 'note', path: outside.note.path })}>
        Outside filters · {outside.note.title}
      </button>}
      <div className="library-actions">
        <span className="mono muted" role="status">{results.length} of {notes.length} indexed</span>
        {scope === 'Recents' ? <span className="muted">Last opened first</span> :
          <select aria-label="Sort library" value={sort} onChange={event => change({ sort: event.target.value })}>
            {sorts.map(label => <option key={label}>{label}</option>)}
          </select>}
        <Button variant="ghost" disabled={!filtered} onClick={() => {
          change({ ...defaults, sort })
          search.current?.focus()
        }}>
          Clear filters
        </Button>
      </div>
      <Results list={list} rows={shown} table={table} selectedPath={selection} bookmarks={bookmarks}
        onOpen={path => onSelect({ kind: 'note', path })} onBookmark={toggleBookmark} />
      {!results.length && <p className="empty-copy">{!notes.length ? `No ${workspace} notes indexed.`
        : scope === 'Bookmarks' && !bookmarks.size ? 'No indexed bookmarks. Use the bookmark beside a note to save it here.'
        : scope === 'Recents' && !recentCount ? 'Open a note to see it here.'
        : 'No notes match these filters.'}</p>}
      {pages > 1 && <div className="library-actions">
        <Button disabled={!page} onClick={() => turnPage(page - 1)}>Previous</Button>
        <span className="mono" role="status">Page {page + 1} of {pages}</span>
        <Button disabled={page + 1 >= pages} onClick={() => turnPage(page + 1)}>Next</Button>
      </div>}
    </section>
  )
}

type EntryProps = Pick<LibraryProps, 'notes' | 'onRefresh' | 'onOpenVault' | 'onSelect'>

function NewEntry(props: EntryProps) {
  const picked = useRef<string | null>(null)
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild><Button variant="primary"><Plus />New Library entry</Button></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="search-overlay" />
        <Dialog.Content className="search-dialog library-entry" onCloseAutoFocus={event => {
          if (!picked.current) return
          event.preventDefault()
          props.onSelect({ kind: 'note', path: picked.current })
          picked.current = null
        }}>
          <div className="search-title">
            <Dialog.Title>New Library entry</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close"><X /></Button></Dialog.Close>
          </div>
          <Dialog.Description>Create and save the note yourself in Obsidian. Nothing here writes or sends note text.</Dialog.Description>
          <EntryCheck {...props} onSelect={selection => { picked.current = selection.path }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function EntryCheck({ notes, onRefresh, onOpenVault, onSelect }: EntryProps) {
  const [collection, setCollection] = useState(0)
  const [title, setTitle] = useState('')
  const [baseline, setBaseline] = useState<{ vaultId: string; paths: Set<string> }>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [matches, setMatches] = useState<string[]>([])
  const form = useRef<HTMLFormElement>(null)
  const [, type, template, folder] = collections[collection]
  const book = type === 'Book'
  const key = (text: string) => normalize(book ? text.replace(/^\d+\s*[-–]\s*/, '') : text)
  const target = key(title.trim().replace(/\.md$/i, ''))
  const sameTitle = (note: VaultNote) => /\.md$/i.test(note.path) && (key(note.title) === target
    || key(note.path.split('/').pop()!.slice(0, -3)) === target)
  const duplicates = target ? notes.filter(note => (!baseline || baseline.paths.has(note.path)) && sameTitle(note)) : []

  async function check() {
    setBusy(true)
    setMatches([])
    setMessage('')
    try {
      const snapshot = await onRefresh()
      if (!form.current) return
      if (!snapshot) return setMessage('Could not refresh the index. Try again.')
      if (!baseline) {
        const paths = new Set(snapshot.humanNotes.map(note => note.path))
        for (const issue of snapshot.diagnostics ?? []) paths.add(issue.path)
        if (snapshot.humanNotes.some(note => sameTitle(note) && !duplicates.some(item => item.path === note.path))) {
          return setMessage('A matching title just appeared. Review it before continuing.')
        }
        await onOpenVault()
        setBaseline({ vaultId: snapshot.vaultId, paths })
        return setMessage('After saving in Obsidian, return here and verify the entry.')
      }
      if (snapshot.vaultId !== baseline.vaultId) return setMessage('The vault changed. Close this dialog and start again.')
      const found = snapshot.humanNotes.filter(note => !baseline.paths.has(note.path) && sameTitle(note) && noteType(note.path) === type)
      setMatches(found.map(note => note.path))
      if (!found.length) return setMessage('No new matching Markdown note indexed. Check the folder, title and sync, then try again.')
      const record = book && found.length === 1 && snapshot.books.find(item => item.path === found[0].path)
      setMessage(`${found.length} newly indexed ${found.length === 1 ? 'match' : 'matches'} by folder and title.` +
        (record ? ` On the book shelf: ${record.status} · ${record.author || 'No author'} · ${record.genre || 'No genre'}.` : ''))
    } catch {
      setMessage('Could not complete the handoff or refresh. Check Obsidian and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form ref={form} onSubmit={event => { event.preventDefault(); if (target && !busy) void check() }}>
      <label>Collection
        <select disabled={busy || !!baseline} value={collection} onChange={event => setCollection(Number(event.target.value))}>
          {collections.map(([name], i) => <option key={name} value={i}>{name}</option>)}
        </select>
      </label>
      <p>Destination: <span className="mono">{folder}</span><br />Template: <span className="mono">00 Human/5 - Templates/{template}.md</span></p>
      <p>Required in Obsidian: title{book && ', author, status and genre'}. Use the template to complete the remaining fields.</p>
      <label>Title to look for
        <Input required readOnly={busy} value={title}
          onChange={event => { setTitle(event.target.value); setMatches([]); setMessage('') }} />
      </label>
      {!!duplicates.length && <div className="library-warning" role="status">
        Possible duplicate — check before creating another:
        {duplicates.map(note => <p className="mono" key={note.path}>{note.path}</p>)}
      </div>}
      <p role="status">{busy ? 'Checking the vault…' : message}</p>
      {matches.map(path => <Dialog.Close asChild key={path}>
        <Button onClick={() => onSelect({ kind: 'note', path })}>View entry: {path}</Button>
      </Dialog.Close>)}
      <div className="library-actions">
        <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
        <Button variant="primary" type="submit" disabled={!target || busy}>
          {baseline ? 'Verify entry' : <><ExternalLink />Open Obsidian</>}
        </Button>
      </div>
    </form>
  )
}
