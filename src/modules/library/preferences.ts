import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Workspace } from '@/lib/workspace'
import { defaults, facets, normalize, sorts, sourceCollections, type Filters } from './catalog'

export type SavedSearch = { name: string; filters: Filters }
export const recentLimit = 50
export const nameLimit = 64
export const queryLimit = 512
export const scopes = ['All notes', 'Recents', 'Bookmarks']
export const humanScopes = [...scopes, 'Source materials', 'My notes']

interface Preferences {
  home: boolean
  filters: Filters
  page: number
  table: boolean
  bookmarks: string[]
  recent: string[]
  saved: SavedSearch[]
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readFilters(raw: unknown, workspace: Workspace): Filters | undefined {
  if (!record(raw)) return
  const filters = { ...defaults }
  for (const key of ['query', 'scope', 'sort', ...facets] as const) {
    const value = raw[key]
    if (typeof value !== 'string' || value.length > (key === 'query' ? queryLimit : 4096)) return
    filters[key] = value
  }
  if (filters.scope === 'Source materials' && filters.type && !sourceCollections.some(([, type]) => type === filters.type)) return
  if ((workspace === 'Human' ? humanScopes : scopes).includes(filters.scope) && sorts.includes(filters.sort)) return filters
}

function readPreferences(key: string, workspace: Workspace) {
  let raw: Record<string, unknown> = {}
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (record(stored)) raw = stored
  } catch { /* Private storage or a damaged record should not block browsing. */ }
  function paths(value: unknown) {
    const root = workspace === 'Human' ? '00 Human/' : '01 Machine/'
    return Array.isArray(value) ? [...new Set(value.filter((path): path is string =>
      typeof path === 'string' && path.startsWith(root) && path.length <= 4096 && /\.(md|base)$/i.test(path)))] : []
  }
  const saved: SavedSearch[] = []
  const names = new Set<string>()
  if (Array.isArray(raw.saved)) for (const item of raw.saved) {
    if (!record(item) || typeof item.name !== 'string') continue
    const name = item.name.trim()
    const filters = readFilters(item.filters, workspace)
    if (filters && name && name.length <= nameLimit && !names.has(normalize(name))) {
      saved.push({ name, filters })
      names.add(normalize(name))
    }
  }
  const filters = readFilters(raw.filters, workspace)
  const page = filters && typeof raw.page === 'number' && Number.isSafeInteger(raw.page) && raw.page >= 0 ? raw.page : 0
  const scroll = filters && typeof raw.scroll === 'number' && Number.isFinite(raw.scroll) && raw.scroll > 0 ? raw.scroll : 0
  // v1 records predate the opening view. Resume an in-progress search,
  // table or scrolled list, but don't strand a default record in All notes.
  const resume = filters && (raw.home === false || (raw.home !== true && (page || scroll || raw.table === true
    || filters.scope !== defaults.scope || filters.query || facets.some(key => filters[key]))))
  const home = workspace === 'Human' && !resume
  return {
    scroll: home ? 0 : scroll,
    preferences: {
      home, filters: home ? { ...defaults, sort: filters?.sort ?? defaults.sort } : filters ?? defaults,
      page: home ? 0 : page, table: raw.table === true,
      bookmarks: paths(raw.bookmarks), recent: paths(raw.recent).slice(0, recentLimit), saved,
    },
  }
}

export function recentLibraryPaths(vaultId: string, workspace: Workspace) {
  return readPreferences(`talisman-vault.library.v1:${vaultId}:${workspace}`, workspace).preferences.recent
}

// LibraryBrowser is keyed to this same vault/workspace pair by the shell.
export function useLibraryPreferences(vaultId: string, workspace: Workspace) {
  const key = `talisman-vault.library.v1:${vaultId}:${workspace}`
  const [initial] = useState(() => readPreferences(key, workspace))
  const [preferences, setPreferences] = useState<Preferences>(initial.preferences)
  const [unavailable, setUnavailable] = useState(false)
  const list = useRef<HTMLDivElement | HTMLUListElement>(null)
  const latest = useRef(preferences)
  const persist = useCallback((scroll: number) => {
    try {
      localStorage.setItem(key, JSON.stringify({ ...latest.current, scroll }))
    } catch { setUnavailable(true) }
  }, [key])

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = initial.scroll
  }, [initial])

  useLayoutEffect(() => {
    latest.current = preferences
    persist(list.current?.scrollTop ?? 0)
  }, [preferences, persist])

  useLayoutEffect(() => {
    const node = list.current
    if (!node) return
    // Flush when leaving the page, without serializing on every scroll frame.
    const save = () => persist(node.scrollTop)
    node.addEventListener('scrollend', save)
    window.addEventListener('pagehide', save)
    return () => {
      node.removeEventListener('scrollend', save)
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [persist, preferences.table, preferences.home])

  return { preferences, setPreferences, list, unavailable }
}
