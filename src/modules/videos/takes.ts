export type Take = {
  status: 'watched' | 'later' | ''
  opinion: string
}

export const emptyTake: Take = Object.freeze({ status: '', opinion: '' })
export const opinionLimit = 10_000

function takeKey(vaultId: string, id: string) {
  if (typeof vaultId !== 'string' || !vaultId.trim() || typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null
  return `talisman-vault.video-take:${vaultId}:${id}`
}

function validTake(value: unknown): value is Take {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return 'status' in value && (value.status === '' || value.status === 'watched' || value.status === 'later')
    && 'opinion' in value && typeof value.opinion === 'string' && value.opinion.length <= opinionLimit
}

// A failed read must never look like an empty, writable opinion.
export function readTake(vaultId: string, id: string): Take | null {
  const key = takeKey(vaultId, id)
  if (!key) return null
  try {
    const raw = window.localStorage.getItem(key)
    // A UTF-16 code unit can take six characters when escaped in JSON.
    if (raw === null) return emptyTake
    if (raw.length > opinionLimit * 6 + 64) return null
    const value: unknown = JSON.parse(raw)
    return validTake(value) ? { status: value.status, opinion: value.opinion } : null
  } catch {
    return null
  }
}

export function saveTake(vaultId: string, id: string, take: Take): boolean {
  const key = takeKey(vaultId, id)
  if (!key || !validTake(take)) return false
  try {
    const { status, opinion } = take
    if (!status && !opinion) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify({ status, opinion }))
    return true
  } catch {
    return false
  }
}
