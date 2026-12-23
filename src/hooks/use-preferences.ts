import { useEffect, useState } from 'react'
import type { AppearancePreferences, VaultSnapshot } from '../../shared/contracts.js'
import { defaultAppearance, normalizeAppearance } from '../../shared/appearance.js'
import { isQuiet, remindersFor } from '../../shared/planning-details'

export interface Preferences extends AppearancePreferences {
  refreshOnFocus: boolean
  notifyDue: boolean
  notifyHealth: boolean
  notifySchedule: boolean
  quietStart: string
  quietEnd: string
}

const key = 'talisman-preferences-v1'
const defaults: Preferences = {
  ...defaultAppearance,
  refreshOnFocus: false, notifyDue: false, notifyHealth: false, notifySchedule: false, quietStart: '', quietEnd: '',
}
const clock = (value?: string) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : ''

function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Preferences>
    return {
      ...normalizeAppearance(value),
      refreshOnFocus: value.refreshOnFocus === true,
      notifyDue: value.notifyDue === true,
      notifyHealth: value.notifyHealth === true,
      notifySchedule: value.notifySchedule === true,
      quietStart: clock(value.quietStart),
      quietEnd: clock(value.quietEnd),
    }
  } catch {
    return defaults
  }
}

export function usePreferences(snapshot: VaultSnapshot | null) {
  const [preferences, setPreferences] = useState(readPreferences)
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(preferences)) }
    catch { /* Continue with the in-memory preference if profile storage is full. */ }
  }, [preferences])

  useEffect(() => {
    if (!snapshot || !(preferences.notifyDue || preferences.notifyHealth || preferences.notifySchedule)) return
    const { vaultId, planning, health } = snapshot
    let lastDay = ''
    let scheduled: ReturnType<typeof remindersFor> = []
    function check() {
      const date = new Date()
      if (isQuiet(date.toTimeString().slice(0, 5), preferences.quietStart, preferences.quietEnd)) return
      const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
      const due = planning.Human.some(card => card.due && card.due <= day && card.status !== 'Done')
      const warning = health.some(check => check.date === day && (check.status === 'failed' || check.status === 'warning'))
      for (const kind of ['health', 'schedule', 'due'] as const) {
        if (kind === 'health' && (!preferences.notifyHealth || !warning)) continue
        if (kind === 'due' && (!preferences.notifyDue || !due)) continue
        if (kind === 'schedule' && !preferences.notifySchedule) continue
        const delivered = `talisman-notify:${kind}:${vaultId}`
        try {
          const previous = localStorage.getItem(delivered)
          let next = day
          if (kind === 'schedule') {
            if (lastDay !== day) {
              scheduled = [...planning.Human, ...planning.Machine].flatMap(card => remindersFor(card, day))
              lastDay = day
            }
            const sent = JSON.parse(previous ?? '{}')
            const ready = scheduled.filter(item => item.at <= date.getTime())
            if (!ready.some(item => sent?.[item.key] !== item.at)) continue
            next = JSON.stringify(Object.fromEntries(ready.map(item => [item.key, item.at])))
          } else if (previous === day) continue
          localStorage.setItem(delivered, next)
          function retry() {
            if (localStorage.getItem(delivered) !== next) return
            if (previous === null) localStorage.removeItem(delivered)
            else localStorage.setItem(delivered, previous)
          }
          void window.vault.utilities.notify(kind).then(shown => { if (!shown) retry() }, retry)
          break
        } catch { /* Skip alerts if duplicate prevention is unavailable. */ }
      }
    }
    check()
    const timer = window.setInterval(check, 30_000)
    window.addEventListener('focus', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [snapshot, preferences.notifyDue, preferences.notifyHealth, preferences.notifySchedule, preferences.quietStart, preferences.quietEnd])
  return [preferences, setPreferences] as const
}
