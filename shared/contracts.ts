export const taskStatuses = ['Next', 'Now', 'Blocked', 'Done'] as const
export type TaskStatus = (typeof taskStatuses)[number]

export interface VaultNote {
  path: string
  title: string
  body: string
  properties?: Record<string, string | string[] | number | boolean>
  aliases?: string[]
  tags?: string[]
}

export interface VaultTask extends VaultNote {
  project: string
  status: TaskStatus
  workflow?: string
  indexStatus?: TaskStatus
  indexAlias?: string
  unlisted?: boolean
}

export interface VaultDiagnostic {
  /** Safe vault-relative source, never an OS error, raw link or absolute path. */
  path: string
  kind: 'invalid-metadata' | 'unavailable' | 'oversized' | 'unresolved' | 'conflict' | 'missing-context' | 'missing-project' | 'limit'
  reason: string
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
  sourcePaths?: string[]
  summaryPath?: string
  watchDates: string[]
}

export const bookStatuses = ['Reading', 'Unread', 'Finished', 'Unknown'] as const
export type BookStatus = (typeof bookStatuses)[number]

export interface BookRecord {
  path: string
  title: string
  author: string
  status: BookStatus
  genre?: string
  topics: string[]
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
export const planningHorizons = ['Short-term', 'Long-term'] as const
export const planningPresets = ['All cards', 'Today', ...planningHorizons] as const
export const maxPlanningTags = 24
export type PlanningKind = (typeof planningKinds)[number]
export type PlanningStatus = (typeof planningStatuses)[number]
export type PlanningWorkspace = 'Human' | 'Machine'
export type PlanningHorizon = (typeof planningHorizons)[number]
export type PlanningPreset = (typeof planningPresets)[number]

export interface PlanningDraft {
  kind: PlanningKind
  status: PlanningStatus
  title: string
  body: string
  due: string
  /** Planned work day, independent of the deadline and personal goal. */
  scheduledDay?: string
  priority: 'Low' | 'Medium' | 'High' | ''
  source: string
  /** Heading or block within the linked note. Kept out of its canonical path. */
  sourceFragment?: string
  /** Canonical project folder, independent of the board's context selector. */
  linkedProject?: string
  /** Human planner only. A goal can have both a horizon and a scheduled day. */
  horizon?: PlanningHorizon
  /** Local calendar day (YYYY-MM-DD), independent of the due date. */
  goalDate?: string
  /** Editable card tags only; source tags are indexed separately. */
  topicTags?: string[]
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

export type PlanningSourceTags = Readonly<Record<string, readonly string[]>>

export function cleanPlanningTag(value: string) {
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)) return ''
  const tag = value.trim().replace(/^#/, '').trim().normalize('NFC')
  return tag.length <= 96 && !tag.startsWith('#') ? tag : ''
}

export function planningTagKey(tag: string) {
  return cleanPlanningTag(tag).toLowerCase()
}

export function uniquePlanningTags(tags: readonly string[]) {
  const labels = new Map<string, string>()
  for (const value of tags) {
    const label = cleanPlanningTag(value)
    const key = label.toLowerCase()
    if (key && !labels.has(key)) labels.set(key, label)
  }
  return [...labels.values()]
}

export function isMissedPlanningGoal(card: Pick<PlanningDraft, 'goalDate' | 'status'>, today: string) {
  return !!card.goalDate && card.goalDate < today && card.status !== 'Done'
}

export function matchesPlanningPreset(card: Pick<PlanningDraft, 'goalDate' | 'scheduledDay' | 'horizon'>, preset: PlanningPreset, today: string) {
  if (preset === 'All cards') return true
  return preset === 'Today' ? card.goalDate === today || card.scheduledDay === today : card.horizon === preset
}

export function matchesPlanningTopics(cardTags: readonly string[], sourceTags: readonly string[], selected: readonly string[]) {
  if (!selected.length) return true
  const available = new Set([...cardTags, ...sourceTags].map(planningTagKey))
  return selected.every((tag) => available.has(planningTagKey(tag)))
}

export interface VaultSnapshot {
  vaultId: string
  vaultName: string
  scannedAt: string
  unavailable: number
  tasks: VaultTask[]
  humanNotes: VaultNote[]
  machineNotes?: VaultNote[]
  plannerProjects?: PlannerProject[]
  diagnostics?: VaultDiagnostic[]
  workflows: WorkflowSummary[]
  brief: DailyBrief | null
  videos: VideoRecord[]
  books: BookRecord[]
  health: HealthCheck[]
  reviews: ReviewCard[]
  planning: Record<PlanningWorkspace, PlanningRecord[]>
  planningBlocked?: Partial<Record<PlanningWorkspace, string>>
  planningSources: PlanningSource[]
  projectGraphs?: ProjectGraph[]
}

export interface PlannerProjectTasks {
  now: string[]
  next: string[]
  blocked: string[]
  done: string[]
}

/** Read-only project context for the planner, gathered from the Machine project folder. */
export interface PlannerProject {
  name: string
  purpose: string
  tasks: PlannerProjectTasks
  paths?: Partial<Record<'Context' | 'Activity' | 'Decisions' | 'Tasks', string>>
  taskPaths?: string[]
  issues?: VaultDiagnostic[]
}

export interface ProjectGraph {
  project: string
  sourcePath: string
  sha256: string
  directed: boolean
  nodes: { id: string; label: string; path: string; location?: string }[]
  edges: { from: string; to: string; relation: string; confidence: 'EXTRACTED' | 'INFERRED' | 'AMBIGUOUS'; path: string; location?: string }[]
}

export interface ArchivedCard {
  unavailable?: boolean
  id: string
  archiveId: string
  title: string
}

export interface VaultApi {
  snapshot(): Promise<VaultSnapshot | null>
  chooseVault(): Promise<VaultSnapshot | null>
  refresh(): Promise<VaultSnapshot | null>
  openNote(path: string, vaultId: string): Promise<void>
  openVault(vaultId: string): Promise<void>
  openVideo(id: string): Promise<void>
  projects(): Promise<PlannerProject[]>
  savePlanning(workspace: PlanningWorkspace, vaultId: string, input: PlanningDraft, previous?: Pick<PlanningRecord, 'id' | 'revision'>): Promise<VaultSnapshot>
  removePlanning(workspace: PlanningWorkspace, vaultId: string, record: Pick<PlanningRecord, 'id' | 'revision'>): Promise<VaultSnapshot>
  archivedPlanning(workspace: PlanningWorkspace, vaultId: string): Promise<ArchivedCard[]>
  restorePlanning(workspace: PlanningWorkspace, vaultId: string, archiveId: string): Promise<VaultSnapshot>
  utilities: UtilitiesApi
}

export interface AppearancePreferences {
  layout: 'sidebar' | 'island'
  surface: 'solid' | 'glass'
  opacity: number
  theme: 'system' | 'light' | 'dark'
  motion: 'system' | 'full' | 'reduced'
}

export interface StorageReport {
  groups: { name: string; bytes: number; files: number; markdown: number }[]
  bytes: number
  files: number
  markdown: number
  skipped: number
  freeBytes: number | null
  scannedAt: string
}

export interface BackupResult {
  path: string
  bytes: number
  createdAt: string
  contents?: { name: string; bytes: number; files: number; markdown: number }[]
  excludedEntries?: number
}

export interface RecoveryResult {
  path: string
  archive: string
  bytes: number
  files: number
  markdown: number
  contents: { name: string; bytes: number; files: number; markdown: number }[]
  recoveredAt: string
}

export interface RepositoryStatus {
  path: string
  branch: string
  ahead: number
  behind: number
  dirty: boolean
  head: string
}

export interface ReleaseInfo { version: string; url: string }

export interface AppInfo {
  pendingRestart?: string
  lastUpdateCheck?: number
  lastRelease?: ReleaseInfo
  version: string
  electron: string
  platform: string
  arch: string
  packaged: boolean
  sourceCommit?: string
}

export interface UpdateResult {
  repository: RepositoryStatus
  release: ReleaseInfo | null
  synced: boolean
  installed: { version: string; path: string; restarting: boolean } | null
}

export interface GitHubProfile {
  login: string
  name: string
}

/** Account state from the GitHub CLI session. No token is ever included. */
export type GitHubAccount =
  | ({ state: 'signed-in' } & GitHubProfile)
  | { state: 'signed-out'; reason?: 'cancelled' | 'expired' | 'failed' }
  | { state: 'unavailable'; reason: 'gh-missing' | 'offline' | 'error' }

export type SourcePhase = 'awaiting-browser' | 'verifying-sign-in' | 'cloning' | 'verifying-clone'

export interface SourceProgress {
  phase: SourcePhase
  /** One-time code GitHub shows during the browser sign-in. */
  code?: string
}

export const autoUpdatePreferences = ['off', 'check'] as const
export type AutoUpdatePreference = (typeof autoUpdatePreferences)[number]

export type UpdateEvent =
  | { kind: 'checked'; behind: number; release: ReleaseInfo | null }
  | { kind: 'failed'; message: string }

export type AboutLink = 'repository' | 'latest-release' | 'github-cli' | 'dependencies' | 'electron' | 'chromium'

export interface UtilitiesApi {
  storage(): Promise<StorageReport>
  memory(): Promise<{ name: string; bytes: number }[]>
  backup(): Promise<BackupResult | null>
  lastBackup(): Promise<BackupResult | null>
  revealBackup(): Promise<void>
  recoverBackup(): Promise<RecoveryResult | null>
  repository(): Promise<RepositoryStatus | null>
  chooseRepository(): Promise<RepositoryStatus | null>
  update(): Promise<UpdateResult | null>
  release(): Promise<ReleaseInfo>
  openReleases(): Promise<void>
  githubAccount(): Promise<GitHubAccount>
  signIn(): Promise<GitHubAccount>
  cancelSignIn(): Promise<void>
  openGitHubDevice(): Promise<void>
  connectSource(): Promise<RepositoryStatus>
  onSourceProgress(change: (progress: SourceProgress) => void): () => void
  autoUpdate(): Promise<AutoUpdatePreference>
  setAutoUpdate(value: AutoUpdatePreference): Promise<AutoUpdatePreference>
  onUpdateEvent(change: (event: UpdateEvent) => void): () => void
  openGitHubProfile(login: string): Promise<void>
  appInfo(): Promise<AppInfo>
  openAboutLink(link: AboutLink): Promise<void>
  notify(kind: 'test' | 'due' | 'health'): Promise<boolean>
}

declare global {
  interface Window {
    vault: VaultApi
  }
}
