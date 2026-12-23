import { useEffect, useState } from 'react'
import type { AppearancePreferences, VaultSnapshot } from '../../shared/contracts.js'

export interface Preferences extends AppearancePreferences {
  refreshOnFocus: boolean
  notifyDue: boolean
  notifyHealth: boolean
}

const key = 'talisman-preferences-v1'
const defaults: Preferences = {
  layout: 'sidebar', surface: 'solid', opacity: 86, theme: 'system', motion: 'system',
  refreshOnFocus: false, notifyDue: false, notifyHealth: false,
}

function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Preferences>
    return {
      layout: value.layout === 'island' ? 'island' : 'sidebar',
      surface: value.surface === 'glass' ? 'glass' : 'solid',
      opacity: typeof value.opacity === 'number' && Number.isFinite(value.opacity) ? Math.max(65, Math.min(100, value.opacity)) : defaults.opacity,
      theme: value.theme === 'dark' || value.theme === 'light' ? value.theme : 'system',
      motion: value.motion === 'full' || value.motion === 'reduced' ? value.motion : 'system',
      refreshOnFocus: value.refreshOnFocus === true,
      notifyDue: value.notifyDue === true,
      notifyHealth: value.notifyHealth === true,
    }
  } catch {
    return defaults
  }
}

export function usePreferences(snapshot: VaultSnapshot | null) {
  const [preferences, setPreferences] = useState(readPreferences)
  useEffect(() => localStorage.setItem(key, JSON.stringify(preferences)), [preferences])

  useEffect(() => {
    if (!snapshot) return
    const date = new Date()
    const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
    const due = snapshot.planning.Human.some(card => card.due && card.due <= day && card.status !== 'Done')
    const health = snapshot.health.some(check => check.date === day && (check.status === 'failed' || check.status === 'warning'))
    // Send at most one workspace notification per scan, preferring current health evidence.
    for (const kind of ['health', 'due'] as const) {
      if (kind === 'health' ? !preferences.notifyHealth || !health : !preferences.notifyDue || !due) continue
      const delivered = `talisman-notify:${kind}:${snapshot.vaultName}`
      if (localStorage.getItem(delivered) === day) continue
      localStorage.setItem(delivered, day)
      void window.vault.utilities.notify(kind).then(shown => {
        if (!shown) localStorage.removeItem(delivered)
      }).catch(() => localStorage.removeItem(delivered))
      break
    }
  }, [snapshot, preferences.notifyDue, preferences.notifyHealth])
  return [preferences, setPreferences] as const
}
