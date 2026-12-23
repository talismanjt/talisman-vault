import { EmptyState } from '@/components/shared/feedback'
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, ExternalLink, LayoutList, Plus, Table2, X } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import type { VaultNote, VaultSnapshot } from '../../../shared/contracts.js'
import type { Selection, Workspace } from '@/lib/workspace'
import { collections, defaults, facets, filterRows, indexNotes, normalize, noteType, type Filters } from './catalog'
import { LibraryFilters } from './filters'
import { recentLimit, useLibraryPreferences } from './preferences'
import { Results } from './results'
import { SavedSearches } from './saved-searches'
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
const destinations = [
  ['Source materials', 'Books, articles, videos and more'],
  ['My notes', 'Rough notes and main notes'],
  ['All notes', 'Browse the full index'],
] as const

export function LibraryBrowser({ vaultId, notes, workspace, selectedPath, onSelect, onRefresh, onOpenVault }: LibraryProps) {
  const { preferences, setPreferences, list, unavailable } = useLibraryPreferences(vaultId, workspace)
  const search = useRef<HTMLInputElement>(null)
  const focusRow = useRef<number | null>(null)
  const revealed = useRef<string | undefined>(undefined)
  const [showPaths, setShowPaths] = useState(false)
  const index = useMemo(() => indexNotes(notes), [notes])
  const { filters, table, recent, saved } = preferences
  const { scope } = filters
  const human = workspace === 'Human'
  const selection = selectedPath && index.paths.has(selectedPath) ? selectedPath : undefined
  const home = preferences.home
  const collection = scope === 'Source materials' || scope === 'My notes'
  const bookmarks = useMemo(() => new Set(preferences.bookmarks.filter(path => index.paths.has(path))), [index, preferences.bookmarks])
  const recentCount = recent.filter(path => index.paths.has(path)).length
  const filtered = filters.query || (!collection && scope !== defaults.scope) || facets.some(key => filters[key])
  const results = useMemo(() => home
    ? filterRows(index.rows, { ...defaults, scope: 'Recents' }, bookmarks, recent).slice(0, 5)
    : filterRows(index.rows, filters, bookmarks, recent), [home, index, filters, bookmarks, recent])
  const pages = Math.ceil(results.length / pageSize)
  const page = Math.max(0, Math.min(preferences.page, pages - 1))
  const shown = results.slice(page * pageSize, (page + 1) * pageSize)
  const position = selection ? results.findIndex(row => row.note.path === selection) : -1
  const outside = selection && (position < 0 || (human && Math.floor(position / pageSize) !== page))
    ? index.rows.find(row => row.note.path === selection) : undefined

  function change(patch: Partial<Filters>) {
    setPreferences(current => ({ ...current, home: false, filters: { ...current.filters, ...patch }, page: 0 }))
    list.current?.scrollTo(0, 0)
  }

  function browse(scope: string) {
    change({ ...defaults, scope, sort: filters.sort })
    search.current?.focus()
  }

  function returnHome() {
    if (selection) onSelect({ kind: 'note', path: selection })
    setPreferences(current => ({ ...current, home: true, filters: { ...defaults, sort: filters.sort }, page: 0 }))
    list.current?.scrollTo(0, 0)
    requestAnimationFrame(() => search.current?.focus())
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

  const savedSearches = <SavedSearches saved={saved} filters={filters} home={home}
    onApply={filters => { change(filters); if (home) search.current?.focus() }}
    onChange={saved => setPreferences(current => ({ ...current, saved }))} />
  const newEntry = human && <NewEntry notes={notes} onRefresh={onRefresh} onOpenVault={onOpenVault} onSelect={onSelect}
    initialType={scope === 'Source materials' ? filters.type : scope === 'My notes' ? 'Main note' : ''} />

  return (
    <section className="panel library-browser" aria-label={`${workspace} library`} data-workspace={workspace} data-home={home}>
      {!home && <div className="panel-header">
        {human ? <div className="library-heading">
          <Button variant="ghost" aria-label="Back to Library" onClick={returnHome}><ArrowLeft />Library</Button>
          <h2>{scope}</h2>
        </div> : <h2><BookOpen size={16} aria-hidden="true" />Vault notes</h2>}
        <div className="library-tools">
          {savedSearches}
          <Button size="icon" variant={table ? 'primary' : 'ghost'} aria-label="Compact table" title={table ? 'Show cards' : 'Compact table'} aria-pressed={table}
            onClick={() => setPreferences(current => ({ ...current, table: !current.table }))}>
            {table ? <LayoutList /> : <Table2 />}
          </Button>
          {newEntry}
        </div>
      </div>}
      {unavailable && <p className="library-warning" role="status">Library preferences could not be saved on this Mac.</p>}
      <LibraryFilters filters={filters} index={index} recentCount={recentCount} bookmarkCount={bookmarks.size}
        human={human} showPaths={showPaths} onShowPaths={setShowPaths}
        homeActions={home ? <>
          <Button size="lg" onClick={() => browse('Bookmarks')}><Bookmark />Bookmarks</Button>
          {newEntry}
        </> : undefined}
        search={search} onChange={change}
        onResults={() => {
          if (home && !results.length) browse('All notes')
          else list.current?.querySelector<HTMLButtonElement>('.note-row')?.focus()
        }} />
      {home && <>
        <div className="library-destinations">
          {destinations.map(([name, description]) =>
            <Button variant="item" key={name} aria-label={name} aria-description={description} onClick={() => browse(name)}>
              <strong>{name} <ArrowRight size={17} aria-hidden="true" /></strong>
              <small className="muted">{description}</small>
            </Button>)}
        </div>
        <div className="panel-header library-recent">
          <h2>Recently opened</h2>
          <div className="library-tools">
            {recentCount > 5 && <Button variant="ghost" onClick={() => browse('Recents')}>All recents</Button>}
            {savedSearches}
          </div>
        </div>
      </>}
      {outside && <Button variant="item" type="button" className="note-row library-outside" aria-pressed="true"
        data-note-path={outside.note.path}
        onClick={() => onSelect({ kind: 'note', path: outside.note.path })}>
        {position < 0 ? 'Outside filters' : 'On another page'} · {outside.title}
      </Button>}
      {!home && <div className="library-actions">
        <span className="mono muted" role="status">{results.length} of {notes.length} indexed</span>
        {filtered && <Button variant="ghost" onClick={() => browse(collection ? scope : defaults.scope)}>
          Clear filters
        </Button>}
      </div>}
      <Results list={list} rows={shown} table={!home && table} selectedPath={selection} bookmarks={bookmarks}
        human={human} titles={index.titles} showPaths={!home && showPaths}
        onOpen={path => onSelect({ kind: 'note', path })} onBookmark={toggleBookmark} />
      {!results.length && <EmptyState>{!notes.length ? `No ${workspace} notes indexed.`
        : home ? 'Open a note to see it here.'
        : scope === 'Source materials' && filters.type && !index.counts.has(filters.type)
          ? 'No entries in this collection yet. Choose New Library entry for the folder and template.'
        : scope === 'Bookmarks' && !bookmarks.size ? 'No indexed bookmarks. Use the bookmark beside a note to save it here.'
        : scope === 'Recents' && !recentCount ? 'Open a note to see it here.'
        : 'No notes match these filters.'}</EmptyState>}
      {pages > 1 && <div className="library-actions">
        <Button disabled={!page} onClick={() => turnPage(page - 1)}>Previous</Button>
        <span className="mono" role="status">Page {page + 1} of {pages}</span>
        <Button disabled={page + 1 >= pages} onClick={() => turnPage(page + 1)}>Next</Button>
      </div>}
    </section>
  )
}

type EntryProps = Pick<LibraryProps, 'notes' | 'onRefresh' | 'onOpenVault' | 'onSelect'>

function NewEntry({ initialType, ...props }: EntryProps & { initialType: string }) {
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
          <EntryCheck {...props} initialType={initialType} onSelect={selection => { picked.current = selection.path }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function EntryCheck({ notes, onRefresh, onOpenVault, onSelect, initialType }: EntryProps & { initialType: string }) {
  const [collection, setCollection] = useState(() => Math.max(0, collections.findIndex(([, type]) => type === initialType)))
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
        <NativeSelect disabled={busy || !!baseline} value={collection} onChange={event => setCollection(Number(event.target.value))}>
          {collections.map(([name], i) => <option key={name} value={i}>{name}</option>)}
        </NativeSelect>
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
