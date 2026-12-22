export const taskStatuses = ['Next', 'Now', 'Blocked', 'Done'] as const
export type TaskStatus = (typeof taskStatuses)[number]

export interface VaultNote {
  path: string
  title: string
  body: string
}

export interface VaultTask extends VaultNote {
  project: string
  status: TaskStatus
  workflow?: string
}

export interface WorkflowSummary {
  path: string
  title: string
  project: string
  status: string | null
  schedule: string | null
  lastRun: string | null
}

export interface DailyBrief extends VaultNote {
  date: string
  reviews: VaultNote[]
  connections: VaultNote[]
}

export interface VaultSnapshot {
  vaultName: string
  scannedAt: string
  unavailable: number
  tasks: VaultTask[]
  humanNotes: VaultNote[]
  workflows: WorkflowSummary[]
  brief: DailyBrief | null
}

export interface VaultApi {
  snapshot(): Promise<VaultSnapshot | null>
  chooseVault(): Promise<VaultSnapshot | null>
  refresh(): Promise<VaultSnapshot | null>
  openNote(path: string): Promise<void>
}

declare global {
  interface Window {
    vault: VaultApi
  }
}
