import type { AutoUpdatePreference } from '../shared/contracts.js'

// v2.4.0 could record "install". Never interpret persisted settings as
// permission to build code or replace a running application.
export function updatePreference(saved: unknown): AutoUpdatePreference {
  return saved === 'off' ? 'off' : 'check'
}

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
