import { ExternalLink } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { watchReadingReturn, type EditStatus } from '@/modules/library'
import type { VaultSnapshot } from '../../../shared/contracts'

export interface ReadingActions {
  snapshot: VaultSnapshot
  busy: boolean
  onOpen: (path: string) => Promise<boolean>
  onPreview: (path: string) => void
  onRefresh: () => Promise<VaultSnapshot | null | undefined>
}

interface ReadingHandoffProps extends ReadingActions {
  bookPath: string
}

const messages = {
  requested: 'After writing and saving your log in Obsidian, return here.',
  checking: 'Checking for new logs…',
  failed: 'Could not check this vault. Try again after it finishes syncing.',
  missing: 'The book is no longer indexed. Refresh the vault.',
  unchanged: 'No new linked log found yet. Check the book link and sync, then try again.',
  changed: 'New linked reading log found.',
  unavailable: 'Could not open this book. Check Obsidian and try again.',
}

export function ReadingHandoff({ snapshot, bookPath, busy, onOpen, onRefresh, onPreview }: Readonly<ReadingHandoffProps>) {
  const [result, setResult] = useState<{ status: EditStatus | 'unavailable'; paths?: string[] }>()
  const watcher = useRef<ReturnType<typeof watchReadingReturn>>(null)
  useLayoutEffect(() => { watcher.current?.observe(snapshot) }, [snapshot])
  useLayoutEffect(() => () => {
    watcher.current?.stop()
    watcher.current = null
  }, [])

  async function start() {
    watcher.current?.stop()
    const watch = watchReadingReturn(window, snapshot, bookPath, onRefresh, (status, paths) => setResult({ status, paths }))
    watcher.current = watch
    if (!await onOpen(bookPath) && watcher.current === watch) {
      watch.stop()
      watcher.current = null
      setResult({ status: 'unavailable' })
    }
  }

  const matches = result?.paths ?? []
  return <>
    <div className="reading-tools">
      <Button variant="primary" disabled={busy} onClick={() => void start()}>Log reading in Obsidian <ExternalLink /></Button>
      <Button onClick={() => onPreview(bookPath)}>Preview book</Button>
    </div>
    <p className="muted">In Obsidian, switch to editing mode and press <kbd>⌘⇧J</kbd>.
      Fill in Pages, What stayed with me? and My take. If your shortcut differs, run Daily Reading.</p>
    {result && <div className="reading-return">
      <p role="status">{matches.length > 1 ? `${matches.length} new linked logs found. Choose a session.` : messages[result.status]}</p>
      <div className="reading-tools">
        {matches.map(path => <Button key={path} onClick={() => onPreview(path)}>
          {matches.length === 1 ? 'View log' : `View log: ${path.split('/').slice(-2).join('/')}`}
        </Button>)}
        {result.status !== 'unavailable' && <Button aria-disabled={busy} onClick={() => {
          if (!busy) void watcher.current?.check()
        }}>Check again</Button>}
      </div>
    </div>}
  </>
}
