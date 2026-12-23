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
  return watchReturn(target, vaultId, refresh, report, snapshot => {
    const current = snapshot.humanNotes.find(item => item.path === note.path)
    if (!current) return report('missing')
    report(current.body === note.body && indexedMetadata(current) === original ? 'unchanged' : 'changed')
  })
}

export function watchReadingReturn(
  target: EventTarget, before: VaultSnapshot, bookPath: string,
  refresh: () => Promise<VaultSnapshot | null | undefined>,
  report: (status: EditStatus, paths?: string[]) => void,
) {
  const known = new Set(before.readingLogs.map(log => log.path))
  for (const issue of before.diagnostics ?? []) known.add(issue.path)
  return watchReturn(target, before.vaultId, refresh, report, snapshot => {
    if (!snapshot.books.some(book => book.path === bookPath)) return report('missing')
    const paths = snapshot.readingLogs.filter(log =>
      !known.has(log.path) && log.bookPath === bookPath && log.match === 'link').map(log => log.path)
    report(paths.length ? 'changed' : 'unchanged', paths)
  })
}

function watchReturn(
  target: EventTarget, vaultId: string,
  refresh: (() => Promise<VaultSnapshot | null | undefined>) | undefined,
  report: (status: EditStatus) => void, compare: (snapshot: VaultSnapshot) => void,
) {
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
    // Passive snapshots (e.g. an unrelated refresh while Obsidian is open)
    // must not consume the one window-focus check.
    if (snapshot.vaultId !== vaultId) {
      disarm()
      return report('failed')
    }
    compare(snapshot)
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
