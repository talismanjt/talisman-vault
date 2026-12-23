import { BookOpen, ExternalLink } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import type { BookRecord } from '../../../shared/contracts'
import { useOnline } from '@/hooks/use-online'
import { findBookCover } from '@/lib/book-covers'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

function initials(title: string) {
  return title.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase()).join('') || '?'
}

export function BookCover({ book, online }: { book: BookRecord; online: boolean }) {
  const [cover, setCover] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    void findBookCover(book, controller.signal).then((value) => {
      if (!controller.signal.aborted) setCover(value)
    })
    return () => controller.abort()
  }, [book.title, book.author, online])
  return (
    <div className="reading-cover" aria-hidden="true">
      {cover && !failed
        ? <img src={cover} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : <span className="reading-cover-fallback"><BookOpen /><span>{initials(book.title)}</span></span>}
    </div>
  )
}

function BookCard({ book, online, onOpenSource, onReadNote, onShowLearning }: Pick<ReadingShelfProps, 'onReadNote' | 'onOpenSource' | 'onShowLearning'> & { book: BookRecord; online: boolean }) {
  return (
    <li className="reading-book">
      <BookCover book={book} online={online} />
      <div className="reading-book-text">
        <Button variant="link" aria-label={`Open ${book.title} in Learning`} onClick={() => onShowLearning(book.path)}>
          <strong>{book.title}</strong>
        </Button>
        <span className="muted">{book.author || 'Author not recorded'}</span>
        <span className="reading-book-meta">
          <Badge variant="outline">{book.status}</Badge>
          {book.genre && <span className="muted">{book.genre}</span>}
        </span>
        {book.topics.length > 0 && <span className="reading-book-topics">{book.topics.slice(0, 3).join(' · ')}</span>}
        <Button variant="outline" aria-label={`Read ${book.title} in Library`} onClick={() => onReadNote(book.path)}>Read in Library</Button>
      </div>
      <Button variant="ghost" className="reading-open" aria-label={`Open ${book.title} in Obsidian`} onClick={() => onOpenSource(book.path)}>
        <ExternalLink /> Open
      </Button>
    </li>
  )
}

interface ReadingShelfProps {
  onShowLearning: (path: string) => void
  onReadNote: (path: string) => void
  books: BookRecord[]
  onOpenSource: (path: string) => void
  footer?: ReactNode
}

export function ReadingShelf({ books, onOpenSource, onReadNote, onShowLearning, footer }: ReadingShelfProps) {
  const online = useOnline()
  const headingId = useId()
  const reading = books.filter(book => book.status === 'Reading').slice(0, 3)
  const upNext = books.filter(book => book.status === 'Unread').slice(0, 3)
  const finished = books.filter(book => book.status === 'Finished').slice(0, 3)
  const groups = reading.length || upNext.length
    ? [['Continue reading', reading], ['Up next', upNext]] as const
    : [['Recently finished', finished]] as const
  return (
    <section className="human-surface reading-shelf" aria-labelledby={headingId}>
      <div className="human-section-heading">
        <h2 id={headingId}><BookOpen aria-hidden="true" /> Suggested reading</h2>
        {!online && <p className="muted">Offline · covers unavailable</p>}
      </div>
      {groups.map(([label, group]) => group.length > 0 && (
        <div key={label} className="reading-group">
          <h3>{label}</h3>
          <ul className="reading-list">
            {group.map(book => <BookCard key={book.path} book={book} online={online} onOpenSource={onOpenSource} onReadNote={onReadNote} onShowLearning={onShowLearning} />)}
          </ul>
        </div>
      ))}
      {!books.length && <p className="muted">No book notes were found in Source Material → Books.</p>}
      {footer && <div className="human-actions reading-actions">{footer}</div>}
    </section>
  )
}
