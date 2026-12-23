// This is a preview grammar, not an HTML converter. Keep source line boundaries
// until after passage selection so the same limits apply to code, comments and prose.
export interface ReaderLine {
  text: string
  quoted: boolean
  code?: 'open' | 'body' | 'close' | 'indented'
  heading?: { depth: number; title: string }
  item?: { indent: number; start?: number; checked?: boolean; text: string }
  embed?: string
  id?: string
}

const normal = (text: string) => text.normalize('NFC').trim().toLowerCase()
const codeSpan = /(`+)(?!`)(.*?)(?<!`)\1(?!`)|`+.*/
const commentTokens = new RegExp(`${codeSpan.source}|\\\\.|<!--|%%`, 'g')
const wiki = /!?\[\[([^[\]\n]+)\]\]/
const markdown = /!?\[([^[\]\n]*)\]\((?:<([^>\n]+)>|([^()\n]+))\)/
const formatting = /\\[\\`*_!%[\]|<>]|\*\*?|__?/
export const inlineTokens = new RegExp(
  `${codeSpan.source}|${wiki.source}|${markdown.source}|${formatting.source}`, 'g',
)

function readLines(raw: string[]) {
  let fence = ''
  let fenceQuoted = false
  let comment = ''

  // Comments may span lines. A space prevents joining an opener on one side
  // of a comment to a target on the other side. Never strip code contents.
  function prose(line: string) {
    let text = ''
    let start = 0
    commentTokens.lastIndex = 0
    while (start < line.length) {
      if (comment) {
        const end = line.indexOf(comment, start)
        if (end === -1) return text
        start = end + comment.length
        commentTokens.lastIndex = start
        comment = ''
      }
      const token = commentTokens.exec(line)
      if (!token) break
      if (token[0] === '<!--' || token[0] === '%%') {
        text += line.slice(start, token.index)
        if (text && !text.endsWith(' ')) text += ' '
        comment = token[0] === '%%' ? '%%' : '-->'
        start = commentTokens.lastIndex
      }
    }
    return text + line.slice(start)
  }

  return raw.map((line): ReaderLine => {
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)
    const quoted = !!quote
    const value = line.slice(quote?.[0].length ?? 0)
    const marker = /^\s*(?:[-+*]\s+|\d+[.)]\s+)?(`{3,}|~{3,})(.*)$/.exec(value)
    if (fence) {
      if (quoted === fenceQuoted && marker?.[1].startsWith(fence) && !marker[2].trim() && value.trim() === marker[1]) {
        fence = ''
        return { quoted, text: '', code: 'close' }
      }
      return { quoted: fenceQuoted, text: fenceQuoted ? value : line, code: 'body' }
    }
    if (!comment && marker) {
      fence = marker[1]
      fenceQuoted = quoted
      return { quoted, text: '', code: 'open' }
    }
    if (!comment && /^(?: {4}|\t)/.test(value)) {
      return { quoted, text: value.replace(/^(?: {4}|\t)/, ''), code: 'indented' }
    }
    const visible = prose(value)
    const id = /(?:^|\s)(\^[\w-]+)\s*$/.exec(visible)
    const text = id ? visible.slice(0, id.index) : visible
    const heading = /^ {0,3}(#{1,6})\s+(.+)$/.exec(text)
    const item = /^( *)(?:[-*+]|(\d{1,9})[.)])\s+(?:\[([ xX])\]\s+)?(.+)$/.exec(text)
    const embed = /^\s*!\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]\s*$/.exec(text)
    return {
      quoted, text, id: id?.[1], embed: embed?.[1],
      heading: heading ? { depth: heading[1].length, title: heading[2].trimEnd().replace(/\s#+$/, '').trim() } : undefined,
      item: item ? {
        indent: item[1].length, start: item[2] ? Number(item[2]) : undefined,
        checked: item[3] ? item[3] !== ' ' : undefined, text: item[4],
      } : undefined,
    }
  })
}

function passage(lines: ReaderLine[], fragment: string) {
  if (!fragment) return lines
  if (fragment.startsWith('^')) {
    let end = lines.findIndex(line => line.id === fragment)
    if (end < 0) return []
    const standalone = !lines[end].text.trim()
    while (end > 0 && !lines[end].text.trim() && !lines[end].code) end--
    let start = end
    const last = lines[end]
    if (standalone && last.code === 'close') {
      while (start > 0 && lines[start].code !== 'open') start--
      return lines.slice(start, end + 1)
    }
    if (standalone && (last.quoted || last.item || last.code === 'indented')) {
      while (start > 0) {
        const prev = lines[start - 1]
        if (last.quoted ? !prev.quoted : last.item ? !prev.item || prev.quoted : prev.code !== 'indented') break
        start--
      }
      return lines.slice(start, end + 1)
    }
    while (start > 0 && !last.heading && !last.item && !last.embed) {
      const prev = lines[start - 1]
      if (prev.code || prev.heading || prev.item || prev.embed || !prev.text.trim() || prev.quoted !== last.quoted) break
      start--
    }
    return lines.slice(start, end + 1)
  }
  const name = normal(fragment)
  const start = lines.findIndex(({ heading, quoted }) => !quoted && heading &&
    (normal(heading.title) === name || normal(heading.title.replace(/[*_`]/g, '')) === name))
  if (start < 0) return []
  const depth = lines[start].heading!.depth
  const end = lines.findIndex((line, i) => i > start && !line.quoted && line.heading && line.heading.depth <= depth)
  return lines.slice(start, end < 0 ? undefined : end)
}

export function previewLines(body: string, fragment: string, limit: number) {
  const source = readLines(body.split(/\r?\n/, fragment ? undefined : limit + 1))
  const section = passage(source, fragment)
  return { lines: section.slice(0, limit), truncated: section.length > limit }
}

const separators = new RegExp(`${codeSpan.source}|${wiki.source}|\\\\.|\\|`, 'g')

/** A pipe inside code or a wiki alias isn't a column boundary. */
export function tableCells(text: string) {
  const cells: string[] = []
  const line = text.trim()
  let start = 0
  for (const token of line.matchAll(separators)) {
    if (token[0] !== '|') continue
    if (token.index) cells.push(line.slice(start, token.index).trim())
    start = token.index + 1
    if (cells.length > 64) return []
  }
  if (!start) return []
  if (start < line.length) cells.push(line.slice(start).trim())
  return cells
}
