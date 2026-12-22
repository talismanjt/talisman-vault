import { Activity, BookOpen, CalendarDays, Columns3, FolderOpen, Folders, ListTodo, Network, PanelLeftClose, PanelLeftOpen, RefreshCw, Search, UserRound, Workflow, Bot, Video } from 'lucide-react'
import { useState, type Ref, type ReactNode } from 'react'
import type { VaultSnapshot } from '../../shared/contracts.js'
import { pageLabels, type Page, type View, type Workspace } from '../lib/workspace'
import { Button } from './ui/button'
import keeper from '../assets/vault-keeper.svg'

const pageIcons = {
  today: CalendarDays,
  kanban: Columns3,
  library: BookOpen,
  operations: Workflow,
  youtube: Video,
  health: Activity,
  graph: Network,
  projects: Folders,
  planner: ListTodo,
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
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('talisman-sidebar-collapsed') === 'true')
  const pages: Page[] = view.workspace === 'Machine'
    ? ['today', 'kanban', 'planner', 'projects', 'youtube', 'health', 'operations', 'graph']
    : ['today', 'planner', 'library', 'graph']

  return (
    <div className="shell" data-workspace={view.workspace} data-compact={collapsed}>
      <a className="skip" href="#main-content" onClick={(event) => {
        // Keep the renderer's file URL unchanged for IPC origin checks.
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Skip to content</a>
      <aside className="rail" aria-label="Workspace navigation">
        <Button variant="ghost" className="brand-mark" onClick={() => onNavigate('today')}
          aria-label="Talisman Vault — Today" title="Today">
          <img src={keeper} alt="" width={36} height={36} />
          <span>Talisman Vault</span>
        </Button>
        <div className="workspace-switch" role="group" aria-label="Workspace">
          <Button variant="ghost" aria-label="Human" aria-pressed={view.workspace === 'Human'} onClick={() => onWorkspace('Human')}>
            <UserRound /> <span>Human</span>
          </Button>
          <Button variant="ghost" aria-label="Machine" aria-pressed={view.workspace === 'Machine'} onClick={() => onWorkspace('Machine')}>
            <Bot /> <span>Machine</span>
          </Button>
        </div>
        <nav aria-label={`${view.workspace} navigation`}>
          {pages.map((page) => {
            const Icon = pageIcons[page]
            return (
              <Button key={page} variant="ghost" className="rail-button"
                aria-label={pageLabels[page]} title={pageLabels[page]}
                aria-current={view.page === page ? 'page' : undefined} onClick={() => onNavigate(page)}>
                <Icon />
                <span>{pageLabels[page]}</span>
              </Button>
            )
          })}
        </nav>
        <Button variant="ghost" className="rail-bottom" aria-label="Choose vault"
          title="Choose vault" disabled={busy} onClick={onChoose}>
          <FolderOpen />
          <span>Choose vault</span>
        </Button>
      </aside>
      <header className="command-bar">
        <div className="brand">
          <Button className="sidebar-toggle" variant="ghost" size="icon"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}
            onClick={() => {
              localStorage.setItem('talisman-sidebar-collapsed', String(!collapsed))
              setCollapsed(!collapsed)
            }}>
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
          <span className="vault-name mono" title={snapshot?.vaultName}>{snapshot?.vaultName ?? 'No vault'}</span>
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
