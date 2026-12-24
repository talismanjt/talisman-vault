import { Activity, BookOpen, CalendarDays, Columns3, FolderOpen, Folders, GraduationCap, ListTodo, Network, NotebookPen, PanelLeftClose, PanelLeftOpen, RefreshCw, Search, Settings, UserRound, Workflow, Bot, Video } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type ReactNode } from 'react'
import type { AppearancePreferences, VaultSnapshot } from '../../../shared/contracts.js'
import { pageLabels, type Page, type View, type Workspace } from '@/lib/workspace'
import { Button } from '@/components/ui/button'
import { MaterialContext, useMaterial } from '@/hooks/use-material'
import talisman from '@/assets/talisman.svg'
import './shell-appearance.css'

const pageIcons = {
  today: CalendarDays,
  memory: NotebookPen,
  kanban: Columns3,
  library: BookOpen,
  learning: GraduationCap,
  operations: Workflow,
  youtube: Video,
  health: Activity,
  graph: Network,
  projects: Folders,
  planner: ListTodo,
  settings: Settings,
}

interface ShellProps {
  appearance: AppearancePreferences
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
  appearance, view, snapshot, busy, searchKey, searchTrigger, onSearch, onChoose, onRefresh, onNavigate,
  onWorkspace, children,
}: ShellProps) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('talisman-sidebar-collapsed') === 'true')
  const shell = useRef<HTMLDivElement>(null)
  const navigation = useRef<HTMLElement>(null)
  const previousWorkspace = useRef(view.workspace)
  const { layout, opacity, theme, tint, intensity, saturation, depth, blur } = appearance
  const material = useMaterial(appearance)
  const { surface, motion, economy } = material
  const illustrated = surface === 'illustrated' || surface === 'layered'
  const art = useRef<HTMLImageElement>(null)

  useLayoutEffect(() => {
    const node = shell.current
    if (!node) return
    function visibility() {
      if (node) node.dataset.inactive = String(document.hidden || !document.hasFocus())
    }
    visibility()
    window.addEventListener('focus', visibility)
    window.addEventListener('blur', visibility)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('focus', visibility)
      window.removeEventListener('blur', visibility)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  useLayoutEffect(() => {
    const image = art.current
    if (!image || !depth || (motion !== 'cinematic' && motion !== 'balanced')) return
    let frame = 0
    let x = 0, y = 0
    const shift = depth * (motion === 'cinematic' ? 0.24 : 0.12)
    function move(event: PointerEvent) {
      if (document.hidden || !document.hasFocus() || event.buttons) return
      x = (0.5 - event.clientX / innerWidth) * shift
      y = (0.5 - event.clientY / innerHeight) * shift
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0
        if (image) image.style.translate = `${x}px ${y}px`
      })
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      image.style.translate = ''
    }
  }, [illustrated, motion, depth])
  const pages: Page[] = view.workspace === 'Machine'
    ? ['today', 'memory', 'kanban', 'planner', 'projects', 'library', 'health', 'operations', 'graph', 'settings']
    : ['today', 'memory', 'planner', 'youtube', 'library', 'learning', 'graph', 'settings']

  useLayoutEffect(() => {
    // Radix portals render under body, so theme and motion belong on the document root.
    const { dataset } = document.documentElement
    dataset.theme = theme
    dataset.motion = motion
    return () => {
      delete dataset.theme
      delete dataset.motion
    }
  }, [theme, motion])

  useLayoutEffect(() => {
    const dock = navigation.current
    if (layout !== 'island' || !dock) return
    const rootStyle = document.documentElement.style
    const measure = () => rootStyle.setProperty('--island-height', `${Math.ceil(dock.getBoundingClientRect().height)}px`)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(dock)
    return () => {
      observer.disconnect()
      rootStyle.removeProperty('--island-height')
    }
  }, [layout])

  useLayoutEffect(() => {
    const changed = previousWorkspace.current !== view.workspace
    previousWorkspace.current = view.workspace
    const main = shell.current?.querySelector<HTMLElement>('#main-content')
    if (!changed || !main) return
    const styles = getComputedStyle(main)
    const time = styles.getPropertyValue('--motion-enter').trim()
    // The production CSS minifier can serialize 200ms as .2s.
    const duration = parseFloat(time) * (time.endsWith('ms') ? 1 : 1000)
    if (!(duration > 0)) return
    // Animate only the existing main DOM node. No key, stale workspace copy, or delayed navigation.
    const animation = main.animate([{ opacity: 0.86 }, { opacity: 1 }], {
      duration,
      easing: styles.getPropertyValue('--motion-ease-in').trim(),
    })
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const cancelIfReduced = () => {
      if (reduced.matches) animation.cancel()
    }
    reduced.addEventListener('change', cancelIfReduced)
    return () => {
      reduced.removeEventListener('change', cancelIfReduced)
      animation.cancel()
    }
  }, [view.workspace, motion])

  return (
    <MaterialContext.Provider value={material}>
    <div ref={shell} className="shell" data-workspace={view.workspace} data-compact={collapsed}
      data-layout={layout} data-surface={surface} data-economy={economy} style={{
        '--glass-opacity': `${opacity}%`, '--glass-tint': `${tint * 0.22}%`,
        '--art-opacity': intensity / (surface === 'layered' ? 125 : 100),
        '--art-saturation': `${saturation}%`, '--glass-depth': depth / 100,
        '--glass-blur': `${economy ? 0 : blur}px`,
      } as CSSProperties}>
      {illustrated && <img ref={art} src={material.picture} className="vault-landscape" alt="" onError={material.onError} />}
      <a className="skip" href="#main-content" onClick={(event) => {
        // Keep the renderer's file URL unchanged for IPC origin checks.
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Skip to content</a>
      <header className="command-bar">
        <div className="brand">
          {layout === 'sidebar' && (
            <Button className="sidebar-toggle" variant="ghost" size="icon"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}
              aria-controls="shell-navigation" title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => {
                localStorage.setItem('talisman-sidebar-collapsed', String(!collapsed))
                setCollapsed(!collapsed)
              }}>
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          )}
          <span className="vault-name mono" title={snapshot?.vaultName}>{snapshot?.vaultName ?? 'No vault'}</span>
        </div>
        <div className="workspace-switch" role="group" aria-label="Workspace">
          <Button variant="ghost" aria-label="Human" title="Human" aria-pressed={view.workspace === 'Human'} onClick={() => onWorkspace('Human')}>
            <UserRound /> <span>Human</span>
          </Button>
          <Button variant="ghost" aria-label="Machine" title="Machine" aria-pressed={view.workspace === 'Machine'} onClick={() => onWorkspace('Machine')}>
            <Bot /> <span>Machine</span>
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
          <Button size="icon" variant="ghost" onClick={onChoose} disabled={busy}
            aria-label="Choose vault" title="Choose vault">
            <FolderOpen />
          </Button>
        </div>
      </header>
      <nav ref={navigation} id="shell-navigation" className="shell-navigation" aria-label={`${view.workspace} navigation`}>
        <Button variant="ghost" className="brand-mark" onClick={() => onNavigate('today')}
          aria-label="Talisman Vault — Today" title="Today">
          <img src={talisman} alt="" width={36} height={36} />
          <span>Talisman Vault</span>
        </Button>
        {pages.map((page) => {
          const Icon = pageIcons[page]
          return (
            <Button key={page} variant="ghost" className="shell-nav-item" data-route={page}
              aria-label={pageLabels[page]} title={pageLabels[page]}
              aria-current={view.page === page ? 'page' : undefined} onClick={() => onNavigate(page)}>
              <Icon />
              <span>{pageLabels[page]}</span>
            </Button>
          )
        })}
      </nav>
      {children}
    </div>
    </MaterialContext.Provider>
  )
}
