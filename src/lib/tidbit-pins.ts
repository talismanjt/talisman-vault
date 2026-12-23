export const starterTopics = ['Music', 'Coding', 'Finance', 'Stoicism']
const maxPins = 8
const listeners = new Set<() => void>()

export function pinKey(vaultId: string) {
  return `talisman-vault.tidbit-topics:${vaultId}`
}

export function parsePins(raw: string | null) {
  if (raw === null) return starterTopics
  try {
    const saved: unknown = JSON.parse(raw)
    if (Array.isArray(saved)) return saved.filter((value): value is string => typeof value === 'string').slice(0, maxPins)
  } catch {
    // Fall through to the default topics when storage is malformed.
  }
  return starterTopics
}

export function readPins(key: string) {
  try {
    return parsePins(localStorage.getItem(key))
  } catch {
    return starterTopics
  }
}

export function subscribePins(change: () => void) {
  listeners.add(change)
  return () => { listeners.delete(change) }
}

/** Persists the pin list and notifies other views. Throws when storage is unavailable. */
export function savePins(key: string, pins: string[]) {
  localStorage.setItem(key, JSON.stringify(pins.slice(0, maxPins)))
  for (const listener of listeners) listener()
}
