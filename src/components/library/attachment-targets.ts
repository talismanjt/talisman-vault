// Shared by the reader and main. Only the main process decides which bytes to return.
export const imageName = /^[^#]+\.(?:png|jpe?g|webp)$/i
const owner = /^(00 Human|01 Machine)\//
const restricted = /\b(?:api ?keys?|access ?keys?|ssh(?: ?keys?)?|private|confidential|sensitive|credentials?|secrets?|tokens?|passwords?|passphrases?|keychains?|seed ?phrases?|cookies?|recovery|backups?|archives?|caches?|pycache|graphify out|node modules|templates?|automations?)\b/u

function excluded(name: string) {
  const normalized = name.normalize('NFKC')
  if (!normalized || normalized !== normalized.trim() || normalized.startsWith('.') ||
      /[\\/:<>"|~\p{Cc}\p{Cf}]/u.test(normalized) || /\.asar$/i.test(normalized)) return true
  const words = normalized.replace(/([a-z])([A-Z])/gu, '$1 $2').replace(/([A-Z])([A-Z][a-z])/gu, '$1 $2')
    .toLowerCase().replace(/[._ -]+/gu, ' ')
  return restricted.test(words)
}

/** One spelling, one candidate. Never search the vault or guess a basename. */
export function attachmentPath(source: string, target: string) {
  if (typeof source !== 'string' || typeof target !== 'string' || target.length > 1024 ||
      !owner.test(source) || !/\.md$/i.test(source) || !imageName.test(target)) return null
  const name = target.replaceAll('%20', ' ')
  if (/[?#%]/.test(name)) return null
  const directory = source.slice(0, source.lastIndexOf('/') + 1)
  const path = owner.test(name) ? name : directory + name.replace(/^\.\//, '')
  const segments = path.split('/')
  if (segments[0] !== source.split('/')[0] || segments.length > 66 ||
      segments.some(excluded) || source.split('/').some(excluded)) return null
  return path
}

/** Literal wiki/Markdown embeds only. Do not join text across removed comments or code. */
export function attachmentTargets(body: string) {
  const targets = new Set<string>()
  let fence = ''
  let closing = ''
  for (const line of body.split(/\r?\n/)) {
    const unquoted = line.replace(/^(?:[ \t]*>[ \t]?)+/, '')
    const marker = /^\s*(?:[-+*]\s+|\d+[.)]\s+)?(`{3,}|~{3,})(.*)$/.exec(unquoted)
    if (fence) {
      if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = ''
      continue
    }
    if (!closing && marker) {
      fence = marker[1]
      continue
    }
    if (/^(?: {4}|\t)/.test(unquoted)) continue
    const html = /<\/?[a-z]/i.test(unquoted)
    const tokens = /\\.|<!--|-->|%%|`+|!\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]|!\[[^[\]]*\]\(([^()]+)\)/g
    for (const [raw, wiki, markdown] of unquoted.matchAll(tokens)) {
      if (closing) {
        if (raw === closing) closing = ''
      } else if (raw === '<!--') closing = '-->'
      else if (raw === '%%' || raw.startsWith('`')) closing = raw
      else if (!html && (wiki || markdown)) targets.add(wiki ?? markdown)
    }
  }
  return targets
}
