import type { VaultNote, VaultSnapshot } from '../../../shared/contracts.js'

export type EditStatus = 'requested' | 'checking' | 'unchanged' | 'changed' | 'missing' | 'failed'

// Only indexed fields are available, not the complete Markdown or a file revision.
function indexedMetadata(note: VaultNote) {
  const properties = Object.entries(note.properties ?? {}).sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify([note.title, properties, note.aliases ?? [], note.tags ?? []])
}

export function watchEditReturn(
  target: EventTarget, vaultId: string, note: VaultNote,
  refresh: (() => Promise<VaultSnapshot | null | undefined>) | undefined,
  report: (status: EditStatus) => void,
) {
  const original = indexedMetadata(note)
  let stopped = false
  let checking = false

  // Start before the shell's optional focus refresh so both share useVault's
  // in-flight scan. Captured focus events from buttons are not app returns.
  function onFocus(event: Event) {
    if (event.target === target) void check()
  }

  function disarm() {
    target.removeEventListener('focus', onFocus, { capture: true })
  }

  function observe(snapshot: VaultSnapshot) {
    if (stopped) return
    disarm()
    if (snapshot.vaultId !== vaultId) return report('failed')
    const current = snapshot.humanNotes.find(item => item.path === note.path)
    if (!current) return report('missing')
    report(current.body === note.body && indexedMetadata(current) === original ? 'unchanged' : 'changed')
  }

  async function check() {
    if (stopped || checking || !refresh) return
    disarm()
    checking = true
    report('checking')
    try {
      const snapshot = await refresh()
      if (snapshot) observe(snapshot)
      else if (!stopped) report('failed')
    } catch {
      if (!stopped) report('failed')
    } finally {
      checking = false
    }
  }

  report('requested')
  if (refresh) target.addEventListener('focus', onFocus, { capture: true })
  return {
    observe, check,
    stop() {
      stopped = true
      disarm()
    },
  }
}
