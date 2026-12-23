export function validYouTubeId(id: unknown): id is string {
  return typeof id === 'string' && id.length === 11 && /^[A-Za-z0-9_-]+$/.test(id)
}

export const revisitLimit = 100
export const requestLimit = 100
export interface VideoActivity {
  revisits: { id: string; at: number }[]
  requests: string[]
}

export function activityKey(vaultId: string) {
  return `talisman-vault.video-activity:${vaultId}`
}

export function parseActivity(raw: string | null): VideoActivity {
  const empty = { revisits: [], requests: [] }
  if (!raw || raw.length > 32_768) return empty
  try {
    const value = JSON.parse(raw)
    const revisits: VideoActivity['revisits'] = []
    const requests = new Set<string>()
    if (Array.isArray(value?.revisits)) for (const entry of value.revisits) {
      if (validYouTubeId(entry?.id) && Number.isSafeInteger(entry.at) && entry.at > 0 && entry.at <= 8.64e15) {
        revisits.push({ id: entry.id, at: entry.at })
      }
      if (revisits.length === revisitLimit) break
    }
    if (Array.isArray(value?.requests)) for (const id of value.requests) {
      if (validYouTubeId(id)) requests.add(id)
      if (requests.size === requestLimit) break
    }
    return { revisits, requests: [...requests] }
  } catch {
    return empty
  }
}

export function recordOpen(activity: VideoActivity, id: string, at = Date.now()): VideoActivity {
  if (!validYouTubeId(id)) return activity
  return { ...activity, revisits: [{ id, at }, ...activity.revisits].slice(0, revisitLimit) }
}

export function requestSummary(activity: VideoActivity, video: { id: string; summary: string }): VideoActivity {
  const { requests } = activity
  if (!validYouTubeId(video.id) || video.summary.trim() || requests.includes(video.id) || requests.length >= requestLimit) return activity
  return { ...activity, requests: [...requests, video.id] }
}
