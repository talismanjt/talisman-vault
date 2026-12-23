import type { AutoUpdatePreference, ReleaseInfo, RepositoryStatus } from '../shared/contracts.js'
import { newerVersion } from '../shared/version.js'

/** How often a connected app checks for source updates. */
export const autoUpdateInterval = 24 * 60 * 60_000

export function shouldCheck(input: {
  preference: AutoUpdatePreference
  hasRepository: boolean
  lastCheckedAt: number
  now: number
}) {
  if (input.preference === 'off' || !input.hasRepository) return false
  return input.now - input.lastCheckedAt >= autoUpdateInterval
}

export function shouldInstall(input: {
  preference: AutoUpdatePreference
  packaged: boolean
  release: ReleaseInfo | null
  version: string
  status: Pick<RepositoryStatus, 'dirty' | 'ahead'>
}) {
  return input.preference === 'install'
    && input.packaged
    && input.release !== null
    && newerVersion(input.release.version, input.version)
    && !input.status.dirty
    && input.status.ahead === 0
}
