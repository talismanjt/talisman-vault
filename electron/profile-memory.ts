import { randomUUID } from 'node:crypto'
import { constants, lstatSync, mkdirSync, realpathSync, renameSync, unlinkSync, type BigIntStats } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PlanningWorkspace } from '../shared/contracts.js'
import {
  briefFormat, briefLimit, briefTextLimit, memoryItemLimit, memoryTextLimit,
  type ExportedBrief, type MemoryChange, type MemorySource, type MemoryState, type SharingReport,
} from '../shared/memory.js'

const memoryBytes = 48 * 1024 * 1024
const briefBytes = 2 * 1024 * 1024
class MemoryError extends Error {}
const unavailable = () => new MemoryError('Local storage is unavailable or damaged. Check the app profile before retrying.')
const conflict = () => new MemoryError('This item changed. Refresh and review it again.')

function check(condition: unknown): asserts condition {
  if (!condition) throw unavailable()
}

function fields(value: unknown, ...allowed: string[]) {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).every(key => allowed.includes(key))
}

const uuid = (value: unknown) => typeof value === 'string' &&
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value)
const iso = (value: unknown) => typeof value === 'string' && value.length === 24 &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
const text = (value: unknown, limit: number): value is string => typeof value === 'string' &&
  value.length <= limit && !!value.trim() && !value.includes('\0') && !/\p{Cs}/u.test(value)
const segment = (value: string) => !!value && !value.startsWith('.') && !/[\\/:\p{Cc}\p{Bidi_Control}]/u.test(value)
const projectName = (value: string) => text(value, 200) && value.trim() === value && segment(value)
const state = (value: unknown) => value === 'inbox' || value === 'kept' || value === 'later'

function source(value: MemorySource | undefined, workspace: PlanningWorkspace) {
  return value === undefined || (fields(value, 'path', 'fragment') && text(value.path, 2048) &&
    value.path.startsWith(workspace === 'Human' ? '00 Human/' : '01 Machine/') &&
    value.path.split('/').every(segment) && /\.(md|base)$/i.test(value.path) &&
    (value.fragment === undefined || (text(value.fragment, 512) && !/\p{Cc}/u.test(value.fragment))))
}

function validateMemory(data: MemoryState, vaultId: string, workspace: PlanningWorkspace) {
  check(fields(data, 'vaultId', 'workspace', 'items') && data.vaultId === vaultId && data.workspace === workspace &&
    Array.isArray(data.items) && data.items.length <= memoryItemLimit)
  const ids = new Set<string>()
  for (const item of data.items) {
    check(fields(item, 'id', 'revision', 'text', 'createdAt', 'updatedAt', 'state', 'reviewAt', 'source') &&
      uuid(item.id) && !ids.has(item.id) && uuid(item.revision) && text(item.text, memoryTextLimit) &&
      iso(item.createdAt) && iso(item.updatedAt) && state(item.state) && source(item.source, workspace) &&
      (item.state === 'later' ? iso(item.reviewAt) : item.reviewAt === undefined))
    ids.add(item.id)
  }
}

function apply(data: MemoryState, change: MemoryChange) {
  const now = new Date()
  const updatedAt = now.toISOString()
  const revision = randomUUID()
  const invalid = new MemoryError('Check the thought, source and review choice.')
  if (!change || typeof change !== 'object') throw invalid
  if (change.kind === 'add') {
    if (!fields(change, 'kind', 'text', 'source') || !text(change.text, memoryTextLimit) ||
        !source(change.source, data.workspace)) throw invalid
    if (data.items.length >= memoryItemLimit) throw new MemoryError('Remove a thought before adding another.')
    data.items.unshift({
      id: randomUUID(), revision, text: change.text, createdAt: updatedAt, updatedAt, state: 'inbox',
      ...(change.source && { source: structuredClone(change.source) }),
    })
    return
  }
  const index = data.items.findIndex(item => item.id === change.id && item.revision === change.revision)
  if (index < 0) throw conflict()
  const item = data.items[index]
  const keys = ['kind', 'id', 'revision']
  if (change.kind === 'delete' && fields(change, ...keys)) {
    data.items.splice(index, 1)
    return
  }
  if (change.kind === 'edit' && fields(change, ...keys, 'text') && text(change.text, memoryTextLimit)) {
    item.text = change.text
  } else if (change.kind === 'review' && fields(change, ...keys, 'state') && state(change.state)) {
    item.state = change.state
    if (item.state === 'later') {
      now.setDate(now.getDate() + 1)
      item.reviewAt = now.toISOString()
    } else delete item.reviewAt
  } else throw invalid
  item.updatedAt = updatedAt
  item.revision = revision
}

type BriefFile = { format: typeof briefFormat; vaultId: string; briefs: ExportedBrief[] }

function validateBriefs(data: BriefFile, vaultId: string) {
  check(fields(data, 'format', 'vaultId', 'briefs') && data.format === briefFormat && data.vaultId === vaultId &&
    Array.isArray(data.briefs) && data.briefs.length <= briefLimit)
  const ids = new Set<string>()
  const projects = new Set<string>()
  for (const brief of data.briefs) {
    check(fields(brief, 'id', 'project', 'exportedAt', 'markdown') && uuid(brief.id) && !ids.has(brief.id) &&
      projectName(brief.project) && !projects.has(brief.project) && iso(brief.exportedAt) && text(brief.markdown, briefTextLimit))
    ids.add(brief.id)
    projects.add(brief.project)
  }
}

// Serialize the whole read/check/replace operation, including across profile instances in main.
let pending = Promise.resolve()
function serialized<T>(run: () => Promise<T>) {
  const result = pending.then(run).catch(error => {
    throw error instanceof MemoryError ? error : unavailable()
  })
  pending = result.then(() => {}, () => {})
  return result
}

const stat = (path: string) => lstatSync(path, { bigint: true, throwIfNoEntry: false })
const identity = (info: BigIntStats) => `${info.dev}:${info.ino}`
const version = (info: BigIntStats) => `${identity(info)}:${info.size}:${info.ctimeNs}:${info.mtimeNs}`
const owned = (info: BigIntStats) => process.getuid === undefined || (info.uid === BigInt(process.getuid()) && !(info.mode & 0o077n))

function directory(path: string, create = false) {
  if (create && !stat(path)) mkdirSync(path, { mode: 0o700 })
  const info = stat(path)
  check(info && info.isDirectory() && owned(info) && realpathSync(path) === path)
  return identity(info)
}

function fileInfo(path: string, limit: number) {
  const info = stat(path)
  if (!info) return
  check(info.isFile() && owned(info) && info.nlink === 1n && info.size <= limit && realpathSync(path) === path)
  return info
}

async function load(path: string, info: BigIntStats) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    check(version(await file.stat({ bigint: true })) === version(info))
    const bytes = Buffer.alloc(Number(info.size))
    for (let offset = 0; offset < bytes.length;) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      check(bytesRead)
      offset += bytesRead
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } finally {
    await file.close()
  }
}

async function transact<T>(path: string, limit: number, empty: T, validate: (data: T) => void, update?: (data: T) => void) {
  const folder = dirname(path)
  if (!update && !stat(dirname(folder))) return empty
  const parent = directory(dirname(folder), !!update)
  if (!update && !stat(folder)) return empty
  const child = directory(folder, !!update)
  const before = fileInfo(path, limit)
  function verify() {
    check(parent === directory(dirname(folder)) && child === directory(folder))
    const current = fileInfo(path, limit)
    check(before && current ? version(before) === version(current) : before === current)
  }
  const data: T = before ? await load(path, before) : empty
  verify()
  validate(data)
  if (!update) return data
  update(data)
  validate(data)
  const bytes = JSON.stringify(data)
  if (Buffer.byteLength(bytes) > limit) throw new MemoryError('Local storage is full. Shorten or remove an item.')
  const stage = join(folder, `.${randomUUID()}.tmp`)
  const file = await open(stage, 'wx', 0o600)
  let staged: BigIntStats | undefined
  try {
    try {
      staged = await file.stat({ bigint: true })
      verify()
      await file.writeFile(bytes)
      await file.sync()
      staged = await file.stat({ bigint: true })
    } finally {
      await file.close()
    }
    const current = fileInfo(stage, limit)
    check(current && version(current) === version(staged))
    verify()
    renameSync(stage, path)
  } catch (error) {
    if (staged && child === directory(folder) &&
        identity(lstatSync(stage, { bigint: true })) === identity(staged)) unlinkSync(stage)
    throw error
  }
  return data
}

export class ProfileMemory {
  constructor(private readonly profile: string) {}

  private path(vaultId: string, area: string, name: string) {
    if (typeof vaultId !== 'string' || !/^[0-9a-f]{64}$/.test(vaultId)) throw new MemoryError('Check the connected vault.')
    try {
      if (!stat(this.profile)) mkdirSync(this.profile, { mode: 0o700 })
      check(lstatSync(this.profile).isDirectory())
      return join(realpathSync(this.profile), area, vaultId, name)
    } catch { throw unavailable() }
  }

  briefPath(vaultId: string) {
    return this.path(vaultId, 'project-briefs', 'briefs.json')
  }

  private memory(vaultId: string, workspace: PlanningWorkspace, update?: (data: MemoryState) => void) {
    return serialized(async () => {
      if (workspace !== 'Human' && workspace !== 'Machine') throw new MemoryError('Check the workspace.')
      const path = this.path(vaultId, 'memory', `${workspace}.json`)
      return transact<MemoryState>(path, memoryBytes, { vaultId, workspace, items: [] },
        data => validateMemory(data, vaultId, workspace), update)
    })
  }

  read(vaultId: string, workspace: PlanningWorkspace) {
    return this.memory(vaultId, workspace)
  }

  change(vaultId: string, workspace: PlanningWorkspace, change: MemoryChange) {
    return this.memory(vaultId, workspace, data => apply(data, change))
  }

  private async exports(vaultId: string, update?: (data: BriefFile) => void) {
    const data = await transact<BriefFile>(this.briefPath(vaultId), briefBytes, { format: briefFormat, vaultId, briefs: [] },
      data => validateBriefs(data, vaultId), update)
    return data.briefs
  }

  briefs(vaultId: string) {
    return serialized(() => this.exports(vaultId))
  }

  // A disconnected or renamed vault must never strand an active share. This
  // explicit Settings action reads only the app's validated snapshot stores.
  reviewSharing() {
    return serialized(async () => {
      const report: SharingReport = { shared: [], unavailable: 0 }
      if (!stat(this.profile)) return report
      check(lstatSync(this.profile).isDirectory())
      const root = join(realpathSync(this.profile), 'project-briefs')
      if (!stat(root)) return report
      const original = directory(root)
      for (const vaultId of await readdir(root)) {
        if (!/^[a-f0-9]{64}$/.test(vaultId)) continue
        try {
          const entries = await this.exports(vaultId)
          for (const { id, project, exportedAt } of entries) report.shared.push({ vaultId, id, project, exportedAt })
        } catch { report.unavailable++ }
      }
      check(original === directory(root))
      report.shared.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt))
      return report
    })
  }

  publish(vaultId: string, project: string, markdown: string, previousId?: string) {
    return serialized(() => this.exports(vaultId, ({ briefs }) => {
      if (!projectName(project) || !text(markdown, briefTextLimit)) throw new MemoryError('Check the project and brief length.')
      const index = briefs.findIndex(brief => brief.project === project)
      if (briefs[index]?.id !== previousId) throw conflict()
      if (index < 0 && briefs.length >= briefLimit) throw new MemoryError('Revoke a brief before exporting another.')
      const brief = { id: randomUUID(), project, markdown, exportedAt: new Date().toISOString() }
      if (index < 0) briefs.push(brief)
      else briefs[index] = brief
    }))
  }

  revoke(vaultId: string, id: string) {
    return serialized(async () => {
      if (!uuid(id)) throw conflict()
      const path = this.briefPath(vaultId)
      directory(dirname(dirname(path)))
      directory(dirname(path))
      if (!fileInfo(path, briefBytes)) throw conflict()
      return this.exports(vaultId, ({ briefs }) => {
        const index = briefs.findIndex(brief => brief.id === id)
        if (index < 0) throw conflict()
        briefs.splice(index, 1)
      })
    })
  }
}
