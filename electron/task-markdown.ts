import { posix } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { isMap, isScalar, parseDocument } from 'yaml'
import type { TaskStatus } from '../shared/contracts.js'
import { indexStatus, taskLinks } from './projects.js'

export class TaskError extends Error {}
export const taskConflict = () => new TaskError('The task or Tasks.md changed. Refresh the vault and review both notes before trying again.')
const manualIndex = () => new TaskError('Check Tasks.md in Obsidian. Use one list item for this task and one heading per status, then refresh.')
const header = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)^---[ \t]*\r?$(?:\n|$)/m

export function newTaskText(project: string, title: string, status: TaskStatus, body: string) {
  const base = `01 Machine/Projects/${project}`
  const slug = project.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  const tags = slug ? `machine/task, machine/project/${slug}` : 'machine/task'
  const links = `[[${base}/Tasks|Task index]] · [[${base}/Context|Project context]]`
  return `---\nproject: ${JSON.stringify(project)}\nkind: task\nstatus: ${status}\ntags: [${tags}]\n---\n# ${title}\n\n${links}\n${body ? `\n${body}\n` : ''}`
}

/** Patch only the YAML status scalar. A move must preserve the owner's prose,
 * comments, extra fields, quoting, BOM and line endings. */
export function moveTaskText(text: string, project: string, from: TaskStatus, to: TaskStatus) {
  const match = header.exec(text)
  if (!match || match.index !== 0) throw taskConflict()
  const doc = parseDocument(match[2])
  if (doc.errors.length || !isMap(doc.contents)) throw taskConflict()
  const fields = doc.toJS({ maxAliasCount: 0 })
  const current = fields.status === 'Blocked / needs owner' ? 'Blocked' : fields.status
  if (fields.kind !== 'task' || fields.project !== project || current !== from || from === to) throw taskConflict()
  const value = doc.get('status', true)
  if (!isScalar(value) || !value.range || value.anchor || value.tag ||
      value.type === 'BLOCK_FOLDED' || value.type === 'BLOCK_LITERAL') {
    throw new TaskError('Use a plain status in the task’s Obsidian properties, then refresh.')
  }
  const [start, end] = value.range
  const replacement = value.type === 'QUOTE_SINGLE' ? `'${to}'` : value.type === 'QUOTE_DOUBLE' ? `"${to}"` : to
  const yaml = match[2].slice(0, start) + replacement + match[2].slice(end)
  const check = parseDocument(yaml)
  if (check.errors.length || !isDeepStrictEqual(check.toJS({ maxAliasCount: 0 }), { ...fields, status: to })) throw taskConflict()
  return match[1] + yaml + text.slice(match[1].length + match[2].length)
}

/** Insert at the top of the destination. Leave all other lines byte-for-byte
 * intact. Never guess how to split a composite or nested list item. */
export function updateTaskIndex(text: string, base: string, path: string, to: TaskStatus, candidates: ReadonlySet<string>, create: boolean) {
  const match = header.exec(text)
  const prefix = match?.index === 0 ? match[0] : text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const body = text.slice(prefix.length)
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const rows = body.split(/(?<=\n)/)
  const { lines, links, uncertain } = taskLinks(base, body, candidates)
  const matches = links.filter(link => link.path === path)
  const name = posix.basename(path, '.md').normalize('NFC').toLowerCase()
  const ambiguous = links.some(link => {
    if (link.path) return false
    const target = link.target.split('#')[0].trim()
    const same = (value: string) => posix.basename(value).replace(/\.md$/i, '').normalize('NFC').toLowerCase() === name
    if (!target.includes('%')) return same(target)
    try { return same(target) || same(decodeURIComponent(target)) } catch { return true }
  })
  if (uncertain || ambiguous || matches.length > 1 || (create && matches.length)) throw manualIndex()
  const headings = lines.flatMap((line, index) => indexStatus(line) === to ? [index] : [])
  if (headings.length > 1 || headings.some(at => !/^##[ \t]+/.test(rows[at]) || indexStatus(rows[at]) !== to)) throw manualIndex()
  let entry = `- [[${path.slice(0, -3)}]]`
  if (matches.length) {
    const item = matches[0]
    const raw = rows[item.line]?.replace(/\r?\n$/, '')
    const following = rows.slice(item.line + 1).find(row => row.trim())
    if (!item.status || !/^[-*+] +/.test(raw) || raw.replace(/^[-*+] +/, '').trimEnd() !== item.raw
      || (following && !/^(?:[-*+] |#{1,6}[ \t]|<!--|%%|```|~~~)/.test(following))) throw manualIndex()
    if (item.status === to) return text
    entry = raw
    rows[item.line] = ''
  } else if (/[[\]|#]/.test(path)) {
    throw manualIndex()
  }
  if (headings.length) {
    const at = headings[0]
    if (!rows[at].endsWith('\n')) rows[at] += newline
    rows.splice(at + 1, 0, entry + newline)
  } else {
    const label = to === 'Blocked' ? 'Blocked / needs owner' : to
    if (text && !text.endsWith('\n')) rows.push(newline)
    rows.push(`${text ? newline : ''}## ${label}${newline}${entry}${newline}`)
  }
  const next = rows.join('')
  const result = taskLinks(base, next, candidates).links.filter(link => link.path === path)
  if (result.length !== 1 || result[0].status !== to) throw manualIndex()
  return prefix + next
}
