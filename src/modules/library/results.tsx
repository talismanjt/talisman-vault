import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/choice'
import { BookOpen, Bookmark, Clapperboard, FileText, LibraryBig, Newspaper, NotebookPen, ScanText, ScrollText, Table2, Tv, Video } from 'lucide-react'
import type { RefObject } from 'react'
import type { CatalogRow } from './catalog'

const icons = {
  Book: BookOpen, Article: Newspaper, Paper: ScrollText, Movie: Clapperboard, Series: Tv,
  Video, 'Scanned note': ScanText, 'Main note': NotebookPen, 'Rough note': NotebookPen, 'Reading log': LibraryBig, Note: FileText, Base: Table2,
}

interface ResultsProps {
  human: boolean
  titles: Map<string, number>
  showPaths: boolean
  list: RefObject<HTMLDivElement | HTMLUListElement | null>
  rows: CatalogRow[]
  table: boolean
  selectedPath?: string
  bookmarks: Set<string>
  onOpen: (path: string) => void
  onBookmark: (path: string, index: number) => void
}

export function Results({ human, titles, showPaths, list, rows, table, selectedPath, bookmarks, onOpen, onBookmark }: ResultsProps) {
  const entries = rows.map(({ note, title, titleKey, type, statusLabel, detail, details, excerpt }, i) => {
    const Icon = icons[type]
    const marked = bookmarks.has(note.path)
    const label = `Bookmark ${title}`
    const reveal = showPaths || (titles.get(titleKey) ?? 0) > 1
    // Retain one Tab stop per result. Left/right move within the result,
    // including when the metadata and bookmark are in separate table cells.
    const mark = (
      <label className="library-bookmark" title={`${label} · Right arrow from note, then Space`}>
        <Checkbox tabIndex={-1} aria-label={label} aria-description={note.path} checked={marked}
          onChange={() => onBookmark(note.path, i)}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft') return
            event.preventDefault()
            event.currentTarget.closest('li,tr')?.querySelector<HTMLButtonElement>('.note-row')?.focus()
          }} />
        <Bookmark aria-hidden="true" size={16} fill={marked ? 'currentColor' : 'none'} />
      </label>
    )
    const open = (
      <Button variant="item" className="note-row" type="button" aria-pressed={selectedPath === note.path}
        title={human ? note.path : undefined} data-note-path={note.path}
        aria-label={`${title} · ${type} · ${note.path}`}
        aria-description={`${marked ? 'Bookmarked. ' : ''}Right arrow then Space to toggle bookmark. ${statusLabel} ${details} ${excerpt}`}
        onKeyDown={event => {
          if (event.key !== 'ArrowRight') return
          event.preventDefault()
          event.currentTarget.closest('li,tr')?.querySelector<HTMLInputElement>('input')?.focus()
        }}
        onClick={() => onOpen(note.path)}>
        <span className="row-label">
          <strong>{!table && !human && <Icon size={16} aria-hidden="true" />}{title}</strong>
          {human ? <>
            <small className="library-kind muted">{type}{!table && detail && ` · ${detail}`}</small>
            {reveal && <small className="library-path mono muted">{note.path}</small>}
          </> : <small className="mono muted" title={note.path}>{type} · {note.path}</small>}
          {!human && !table && (statusLabel || details) && <span className="library-meta">
            {statusLabel && <span>{statusLabel}</span>}{details}
          </span>}
          {!table && excerpt && <span className="library-excerpt muted">{excerpt}</span>}
        </span>
      </Button>
    )
    return table ? <tr key={note.path}>
      <th scope="row">{open}</th>
      <td><span className="library-meta" title={details || excerpt}>
        {statusLabel && <span>{statusLabel}</span>}{details || excerpt}
      </span></td>
      <td>{mark}</td>
    </tr> : <li key={note.path}>{open}{mark}</li>
  })
  return table ? (
    <div className="library-scroll" ref={node => { list.current = node }} tabIndex={-1}>
      <table className="library-table" aria-label="Library results">
        <thead><tr><th>Note</th><th>Details</th><th><span className="sr-only">Bookmark</span></th></tr></thead>
        <tbody>{entries}</tbody>
      </table>
    </div>
  ) : <ul className="note-list library-scroll" aria-label="Library results" ref={node => { list.current = node }} tabIndex={-1}>
    {entries}
  </ul>
}
