import { CheckCircle2, ExternalLink, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export function MarkdownReceipt({ message, path, kind, onOpen, onDismiss, children }: {
  message: string
  path: string
  kind: 'card' | 'task'
  onOpen: (path: string) => void
  onDismiss: () => void
  children?: ReactNode
}) {
  return <div className={`markdown-receipt ${kind}-receipt`}>
    <div className="markdown-saved">
      <CheckCircle2 size={17} aria-hidden="true" />
      <div>
        <p>{message}</p>
        <span className="mono">{path}</span>
      </div>
    </div>
    <div className="markdown-actions">
      {children}
      <Button variant="ghost" onClick={() => onOpen(path)}><ExternalLink />Open {kind} in Obsidian</Button>
      <Button size="icon" variant="ghost" aria-label="Dismiss save receipt" onClick={onDismiss}><X /></Button>
    </div>
  </div>
}
