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
  steps?: string[]
}

export interface DailyBrief extends VaultNote {
  date: string
  reviews: VaultNote[]
  connections: VaultNote[]
}

export interface VideoRecord {
  id: string
  title: string
  creator: string
  watched: string
  url: string
  summary: string
  insight: string
  practice: string
  coverage: string
  topics: string[]
  path?: string
}

export interface HealthCheck {
  name: string
  status: 'passed' | 'warning' | 'failed' | 'unknown'
  detail: string
  path: string
  date: string
}

export interface ReviewCard {
  path: string
  question: string
  answer: string
  evidence: string[]
}

export const planningKinds = ['Task', 'Goal', 'Project', 'Need', 'Want', 'Thing'] as const
export const planningStatuses = ['Inbox', 'Planned', 'Active', 'Waiting', 'Done'] as const
export type PlanningKind = (typeof planningKinds)[number]
export type PlanningStatus = (typeof planningStatuses)[number]
export type PlanningWorkspace = 'Human' | 'Machine'

export interface PlanningDraft {
  kind: PlanningKind
  status: PlanningStatus
  title: string
  body: string
  due: string
  priority: 'Low' | 'Medium' | 'High' | ''
  source: string
}

export interface PlanningRecord extends PlanningDraft {
  id: string
  revision: string
  path: string
}

export interface PlanningSource {
  path: string
  title: string
  kind: PlanningKind
  detail: string
  status?: string
  due?: string
  priority?: string
  cost?: string
}

export interface VaultSnapshot {
  vaultName: string
  scannedAt: string
  unavailable: number
  tasks: VaultTask[]
  humanNotes: VaultNote[]
  workflows: WorkflowSummary[]
  brief: DailyBrief | null
  videos: VideoRecord[]
  health: HealthCheck[]
  reviews: ReviewCard[]
  planning: Record<PlanningWorkspace, PlanningRecord[]>
  planningSources: PlanningSource[]
}

export interface VaultApi {
  snapshot(): Promise<VaultSnapshot | null>
  chooseVault(): Promise<VaultSnapshot | null>
  refresh(): Promise<VaultSnapshot | null>
  openNote(path: string): Promise<void>
  openVideo(id: string): Promise<void>
  savePlanning(workspace: PlanningWorkspace, input: PlanningDraft, previous?: Pick<PlanningRecord, 'id' | 'revision'>): Promise<VaultSnapshot>
  removePlanning(workspace: PlanningWorkspace, record: Pick<PlanningRecord, 'id' | 'revision'>): Promise<VaultSnapshot>
}

declare global {
  interface Window {
    vault: VaultApi
  }
}
