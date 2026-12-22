import { BookOpen, CalendarDays, Columns3, FolderOpen, RefreshCw, Search, UserRound, Workflow, Bot } from 'lucide-react'
import { type Ref, type ReactNode } from 'react'
import type { VaultSnapshot } from '../../shared/contracts.js'
import { pageLabels, type Page, type View, type Workspace } from '../lib/workspace'
import { Button } from './ui/button'
import keeper from '../assets/vault-keeper.svg'

const pageIcons = {
  today: CalendarDays,
  kanban: Columns3,
  library: BookOpen,
  operations: Workflow,
}

interface ShellProps {
  view: View
  snapshot: VaultSnapshot | null
  busy: boolean
  searchKey: string
  searchTrigger: Ref<HTMLButtonElement>
  onSearch: () => void
  onChoose: () => void
  onRefresh: () => void
  onNavigate: (page: Page) => void
  onWorkspace: (workspace: Workspace) => void
  children: ReactNode
}

export function Shell({
  view, snapshot, busy, searchKey, searchTrigger, onSearch, onChoose, onRefresh, onNavigate,
  onWorkspace, children,
}: ShellProps) {
  const pages: Page[] = view.workspace === 'Machine'
    ? ['today', 'kanban', 'operations']
    : ['today', 'library']

  return (
    <div className="shell">
      <a className="skip" href="#main-content" onClick={(event) => {
        // Keep the renderer's file URL unchanged for IPC origin checks.
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Skip to content</a>
      <aside className="rail" aria-label="App rail">
        <Button variant="ghost" size="icon" className="brand-mark" onClick={() => onNavigate('today')}
          aria-label="Talisman Vault — Today" title="Today">
          <img src={keeper} alt="" width={36} height={36} />
        </Button>
        <nav aria-label={`${view.workspace} navigation`}>
          {pages.map((page) => {
            const Icon = pageIcons[page]
            return (
              <Button key={page} variant="ghost" size="icon" className="rail-button"
                aria-label={pageLabels[page]} title={pageLabels[page]}
                aria-current={view.page === page ? 'page' : undefined} onClick={() => onNavigate(page)}>
                <Icon />
              </Button>
            )
          })}
        </nav>
        <Button variant="ghost" size="icon" className="rail-bottom" aria-label="Choose vault"
          title="Choose vault" disabled={busy} onClick={onChoose}>
          <FolderOpen />
        </Button>
      </aside>
      <header className="command-bar">
        <div className="brand">
          <span className="brand-text">Talisman Vault</span>
          <span className="vault-name mono" title={snapshot?.vaultName}>{snapshot?.vaultName ?? 'No vault'}</span>
        </div>
        <div className="workspace-switch" role="group" aria-label="Workspace">
          <Button variant="ghost" aria-pressed={view.workspace === 'Human'} onClick={() => onWorkspace('Human')}>
            <UserRound /> Human
          </Button>
          <Button variant="ghost" aria-pressed={view.workspace === 'Machine'} onClick={() => onWorkspace('Machine')}>
            <Bot /> Machine
          </Button>
        </div>
        <div className="commands">
          <Button ref={searchTrigger} aria-label="Search vault" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K"
            title={`Search vault (${searchKey})`} onClick={onSearch}>
            <Search /> <span className="command-label">Search</span> <kbd>{searchKey}</kbd>
          </Button>
          {snapshot && (
            <Button size="icon" variant="ghost" onClick={onRefresh} disabled={busy}
              aria-label="Refresh vault" title="Refresh vault">
              <RefreshCw />
            </Button>
          )}
        </div>
      </header>
      {children}
    </div>
  )
}
