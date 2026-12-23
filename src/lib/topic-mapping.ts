export type TopicMapping = { topic: string; tag: string }
export const mappingLimit = 64

export function mappingKey(vaultId: string) {
  return `talisman-vault.tidbit-mappings:${vaultId}`
}

export function validTopicLabel(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 96
    && value.trim() === value && !/[\p{Cc}\p{Cs}]/u.test(value)
}

export function parseMappings(raw: string | null): TopicMapping[] {
  if (!raw || raw.length > 32_768) return []
  try {
    const entries = JSON.parse(raw)
    if (!Array.isArray(entries)) return []
    const result: TopicMapping[] = []
    for (const entry of entries) {
      const { topic, tag } = entry ?? {}
      if (!validTopicLabel(topic) || !validTopicLabel(tag) || topic === tag) continue
      if (!result.some(pair => pair.topic === topic && pair.tag === tag)) result.push({ topic, tag })
      if (result.length === mappingLimit) break
    }
    return result
  } catch {
    return []
  }
}

export function readMappings(vaultId: string) {
  try {
    return parseMappings(window.localStorage.getItem(mappingKey(vaultId)))
  } catch {
    return []
  }
}

export function saveMappings(vaultId: string, mappings: TopicMapping[]) {
  window.localStorage.setItem(mappingKey(vaultId), JSON.stringify(mappings))
}

/** Only use original tag pools: mappings never chain or duplicate a source's chance of selection. */
export function topicCandidates<T extends { path: string }>(
  pools: ReadonlyMap<string, T[]>, topic: string, mappings: TopicMapping[],
) {
  const extra = mappings.filter(pair => pair.topic === topic).map(pair => pair.tag)
  if (!extra.length) return pools.get(topic) ?? []
  const candidates = new Map<string, T>()
  for (const tag of [topic, ...extra]) {
    for (const item of pools.get(tag) ?? []) {
      if (!candidates.has(item.path)) candidates.set(item.path, item)
    }
  }
  return [...candidates.values()]
}
