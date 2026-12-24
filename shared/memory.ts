import type { PlanningWorkspace } from './contracts.js'

export const memoryTextLimit = 4_000
export const memoryItemLimit = 2_000
export const briefTextLimit = 8_000
export const briefLimit = 32
export const briefFormat = 'talisman.project-briefs/v1'

export interface MemorySource {
  path: string
  fragment?: string
}

export type ReviewState = 'inbox' | 'kept' | 'later'

export interface MemoryItem {
  id: string
  revision: string
  text: string
  createdAt: string
  updatedAt: string
  state: ReviewState
  reviewAt?: string
  source?: MemorySource
}

export type MemoryChange =
  | { kind: 'add'; text: string; source?: MemorySource }
  | (Pick<MemoryItem, 'id' | 'revision'> & (
    | { kind: 'edit'; text: string }
    | { kind: 'review'; state: ReviewState }
    | { kind: 'delete' }
  ))

export interface MemoryState {
  vaultId: string
  workspace: PlanningWorkspace
  items: MemoryItem[]
}

export interface ExportedBrief {
  id: string
  project: string
  exportedAt: string
  markdown: string
}

export interface BriefState {
  vaultId: string
  briefs: ExportedBrief[]
  configuration: string
}

/** Explicit profile-wide review exposes only metadata needed to stop an export. */
export interface SharingReport {
  shared: (Omit<ExportedBrief, 'markdown'> & { vaultId: string })[]
  unavailable: number
}

export type BriefChange =
  | { kind: 'export' | 'copy'; project: string; sections: string[]; markdown: string; previousId?: string }
  | { kind: 'revoke'; id: string }
  | { kind: 'copy-config' }
