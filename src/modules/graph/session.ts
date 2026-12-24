import type { Workspace } from '@/lib/workspace'
import type { MapView, Point } from './map-layout'

export type Panel = 'Filters' | 'Find a path' | 'Review links' | 'Legend' | 'Note' | ''
export interface GraphState {
  center: string
  selected: string
  depth: number
  direction: 'all' | 'incoming' | 'outgoing'
  folder: string
  tag: string
  project: string
  status: string
  review: string
  panel: Panel
  from: string
  to: string
  skipIndexes: boolean
  mode: 'Map' | 'List'
  labels: boolean
  colors: boolean
  view: MapView
}

export const fit = { x: 0, y: 0, zoom: 1 }
export const scope = { folder: '', tag: '', project: '', status: '', review: '' }
export const emptyPath = { from: '', to: '' }
export const globalMap = { ...scope, center: '', depth: 1, direction: 'all' as const, view: fit }
export const initialGraph: GraphState = {
  ...globalMap, ...emptyPath, selected: '', panel: '', skipIndexes: false,
  mode: 'Map', labels: true, colors: true,
}

export interface GraphSession {
  orbitPaused: boolean
  vaultId: string
  workspace: Workspace
  state: GraphState
  history: GraphState[]
  positions: Map<string, Map<string, Point>>
}

export function projectName(path: string) {
  return /^01 Machine\/Projects\/([^/]+)\//.exec(path)?.[1] ?? ''
}
