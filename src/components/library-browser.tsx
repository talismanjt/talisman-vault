import { BookOpen, ExternalLink, Plus, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VaultNote, VaultSnapshot } from '../../shared/contracts.js'
import type { Selection, Workspace } from '../lib/workspace'
import { Button } from './ui/button'
import { Input } from './ui/input'
import './library-browser.css'

interface LibraryProps {
  notes: VaultNote[]
  workspace: Workspace
  selectedPath?: string
  onSelect: (selection: Selection) => void
  onRefresh: () => Promise<VaultSnapshot | null | undefined>
  onOpenVault: () => Promise<void>
}

const sources = '00 Human/2 - Source Material'
const collections = [
  ['Books', 'Book', 'Book', `${sources}/Books`],
  ['Articles', 'Article', 'Article Note', `${sources}/Articles`],
  ['Papers', 'Paper', 'Research Paper', `${sources}/Papers`],
  ['Movies', 'Movie', 'Movie Review', `${sources}/Movies`],
  ['Series', 'Series', 'Series Review', `${sources}/Series`],
  ['Videos', 'Video', 'Video Note', `${sources}/Videos`],
  ['Scanned Notes', 'Scanned note', 'Scanned Note', `${sources}/Scanned Notes`],
  ['Main Notes', 'Main note', 'Full Note', '00 Human/6 - Main Notes'],
]
const normalize = (value: string) => value.normalize('NFC').trim().toLowerCase()
const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
const pageSize = 50
const defaults = { query: '', folder: '', type: '', topic: '', sort: 'Title A–Z', page: 0 }
// Remember a visit only while this snapshot remains in memory, never across vaults.
const visits = new WeakMap<VaultNote[], { view: typeof defaults; scroll: number }>()

function noteType(path: string) {
  if (/\.base$/i.test(path)) return 'Base'
  if (path.startsWith(`${sources}/Books/Reading Logs/`)) return 'Reading log'
  return collections.find(([, , , folder]) => path.startsWith(`${folder}/`))?.[1] ?? 'Note'
}

function indexNotes(notes: VaultNote[]) {
  const folders = new Set<string>()
  const types = new Set<string>()
  const topics = new Map<string, string>()
  const rows = notes.map(note => {
    const type = noteType(note.path)
    types.add(type)
    const segments = note.path.split('/').slice(1, -1)
    for (let i = 1; i <= segments.length; i++) folders.add(segments.slice(0, i).join('/'))
    const tags = (note.tags ?? []).map(tag => {
      const key = normalize(tag)
      if (key && !topics.has(key)) topics.set(key, tag)
      return key
    })
    return { note, type, tags, folder: segments.join('/'), text: normalize(`${note.title} ${note.path} ${type} ${tags.join(' ')}`) }
  })
  return { rows, folder: [...folders].sort(compare), type: [...types].sort(compare), topic: [...topics.values()].sort(compare) }
}

export function LibraryBrowser(props: LibraryProps) {
  return <Browser key={props.workspace} {...props} />
}

function Browser({ notes, workspace, selectedPath, onSelect, onRefresh, onOpenVault }: LibraryProps) {
  const [view, setView] = useState(() => visits.get(notes)?.view ?? defaults)
  const list = useRef<HTMLUListElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const focusNewPage = useRef(false)
  const revealed = useRef<string | undefined>(undefined)
  const index = useMemo(() => indexNotes(notes), [notes])
  const { query, folder, type, topic, sort } = view
  const results = useMemo(() => {
    const terms = normalize(query).split(/\s+/)
    return index.rows.filter(row => (!folder || row.folder === folder || row.folder.startsWith(`${folder}/`))
      && (!type || type === row.type) && (!topic || row.tags.includes(normalize(topic)))
      && terms.every(term => row.text.includes(term)))
      .sort((a, b) => (sort === 'Folder' ? compare(a.folder, b.folder) : sort === 'Type' ? compare(a.type, b.type) : 0)
        || compare(a.note.title, b.note.title) * (sort === 'Title Z–A' ? -1 : 1) || compare(a.note.path, b.note.path))
  }, [index, query, folder, type, topic, sort])
  const pages = Math.ceil(results.length / pageSize)
  const page = Math.max(0, Math.min(view.page, pages - 1))
  const shown = results.slice(page * pageSize, (page + 1) * pageSize)

  function change(patch: Partial<typeof view>) {
    setView({ ...view, page: 0, ...patch })
    list.current?.scrollTo(0, 0)
  }

  function turnPage(next: number) {
    focusNewPage.current = true
    change({ page: next })
  }

  // Automatic reveals must not steal focus from the reader or the filter controls.
  useLayoutEffect(() => {
    if (!focusNewPage.current) return
    focusNewPage.current = false
    const target = list.current?.querySelector('button') ?? search.current
    target?.focus()
  }, [view.page])

  useLayoutEffect(() => {
    const node = list.current
    node?.scrollTo(0, visits.get(notes)?.scroll ?? 0)
  }, [])
  useLayoutEffect(() => {
    const node = list.current
    return () => { visits.set(notes, { view, scroll: node?.scrollTop ?? 0 }) }
  }, [notes, view])
  // A global search or a newly verified entry may be outside the current page.
  useLayoutEffect(() => {
    if (!selectedPath) {
      revealed.current = undefined
      return
    }
    if (revealed.current === selectedPath) return
    const position = results.findIndex(row => row.note.path === selectedPath)
    if (position < 0) {
      if (notes.some(note => note.path === selectedPath)) setView(defaults)
      return
    }
    if (Math.floor(position / pageSize) !== page) return change({ page: Math.floor(position / pageSize) })
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
    revealed.current = selectedPath
  }, [selectedPath, results, page, notes])

  return (
    <section className="panel library-browser" aria-label={`${workspace} library`}>
      <div className="panel-header">
        <h2><BookOpen size={16} aria-hidden="true" />Vault notes</h2>
        {workspace === 'Human' && <NewEntry notes={notes} onRefresh={onRefresh} onOpenVault={onOpenVault} onSelect={onSelect} />}
      </div>
      <div className="library-filters">
        <Input ref={search} type="search" aria-label="Search library" placeholder="Search title, path, type or topic…" value={query}
          onChange={event => change({ query: event.target.value })}
          onKeyDown={event => {
            if (!event.nativeEvent.isComposing && (event.key === 'ArrowDown' || event.key === 'Enter')) {
              event.preventDefault()
              list.current?.querySelector('button')?.focus()
            }
          }} />
        {(['folder', 'type', 'topic'] as const).map(key => (
          <select key={key} aria-label={`Filter by ${key}`} value={view[key]} onChange={event => change({ [key]: event.target.value })}>
            <option value="">All {key}s</option>
            {view[key] && !index[key].includes(view[key]) && <option value={view[key]}>{view[key]} (missing)</option>}
            {index[key].map(value => <option key={value}>{value}</option>)}
          </select>
        ))}
      </div>
      <div className="library-actions">
        <span className="mono muted" role="status">{results.length} of {notes.length} indexed</span>
        <select aria-label="Sort library" value={sort} onChange={event => change({ sort: event.target.value })}>
          {['Title A–Z', 'Title Z–A', 'Folder', 'Type'].map(label => <option key={label}>{label}</option>)}
        </select>
        <Button variant="ghost" disabled={!query && !folder && !type && !topic} onClick={() => {
          change({ query: '', folder: '', type: '', topic: '' })
          search.current?.focus()
        }}>
          Clear filters
        </Button>
      </div>
      <ul className="note-list" aria-label="Library results" ref={list}>
        {shown.map(({ note, type }) => (
          <li key={note.path}>
            <button className="note-row" type="button" aria-pressed={selectedPath === note.path}
              aria-label={`${note.title} · ${type} · ${note.path}`}
              onClick={() => onSelect({ kind: 'note', path: note.path })}>
              <span className="row-label">
                <strong>{note.title}</strong>
                <small className="mono muted">{type} · {note.path}</small>
                <span className="library-excerpt muted">{note.body.slice(0, 240).replace(/^# [^\n]*\n?/, '')}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!results.length && <p className="empty-copy">{notes.length ? 'No notes match these filters.' : `No ${workspace} notes indexed.`}</p>}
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
