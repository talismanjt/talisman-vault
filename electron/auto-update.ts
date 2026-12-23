import type { AutoUpdatePreference } from '../shared/contracts.js'

// v2.4.0 could record "install". Never interpret persisted settings as
// permission to build code or replace a running application.
export function updatePreference(saved: unknown): AutoUpdatePreference {
  return saved === 'off' ? 'off' : 'check'
}

/** Public release metadata is independent of any local source checkout. */
export const autoUpdateInterval = 24 * 60 * 60_000

export function shouldCheck(input: {
  preference: AutoUpdatePreference
  lastCheckedAt: number
  now: number
}) {
  if (input.preference === 'off') return false
  return !Number.isSafeInteger(input.lastCheckedAt) || input.lastCheckedAt <= 0 ||
    input.lastCheckedAt > input.now || input.now - input.lastCheckedAt >= autoUpdateInterval
}
