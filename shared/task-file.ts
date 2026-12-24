/** A plain, linkable filename for the creation preview and main-process writer. */
export function taskFileName(title: string) {
  const stem = title.normalize('NFC')
    .replace(/[\\/:*?"<>|#^[\]`%~\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/gu, ' ').trim().replace(/^[. ]+|[. ]+$/gu, '').replace(/(?:\.md)+$/iu, '').trim()
  if (!stem || stem.includes('..') || stem.endsWith('.') || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu.test(stem)
    || new TextEncoder().encode(stem.normalize('NFD')).length > 230) return ''
  return `${stem}.md`
}
