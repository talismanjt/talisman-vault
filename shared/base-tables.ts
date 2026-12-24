import { parseDocument } from 'yaml'
import type { VaultNote } from './contracts.js'
import { createLinkResolver, linkedTargets } from './graph.js'

type Source = { note: VaultNote; links: (field?: string) => Set<string>; hasFile: (path: string) => boolean }
type Value = string | string[] | number | boolean | undefined
type Getter = (source: Source) => Value
type Predicate = { test: (source: Source) => boolean; readsBody?: boolean }
type Row = { path: string; cells: string[]; group?: string }

class BaseError extends Error {}
function fail(message: string): never { throw new BaseError(message) }
function bounded(ok: boolean) {
  if (!ok) fail('This Base exceeds the read-only preview limits.')
}

function mapping(value: unknown, keys?: string[]): Map<string, unknown> {
  if (!(value instanceof Map) || (keys && [...value.keys()].some(key => !keys.includes(key)))) {
    fail('Unsupported Base settings.')
  }
  return value
}

function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || !value.length) fail('Expected a non-empty Base list.')
  bounded(value.length <= max)
  return value
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) fail('Expected a Base name or expression.')
  bounded(value.length <= 1024)
  return value
}

const filename = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.(md|base)$/i, '')
const fields = new Set(['category', 'genre', 'status', 'author', 'rating', 'kind', 'priority', 'due',
  'estimated_cost', 'pages', 'project', 'updated', 'horizon', 'scheduledDay', 'goalDate', 'aliases', 'tags'])

function property(key: string): Getter {
  switch (key) {
    case 'file.name': return ({ note }) => filename(note.path)
    case 'file.folder': return ({ note }) => note.path.slice(0, note.path.lastIndexOf('/'))
    case 'file.path': return ({ note }) => note.path
    case 'file.ext': return ({ note }) => note.path.slice(note.path.lastIndexOf('.') + 1)
    case 'file.tags': return ({ note }) => note.tags
  }
  const field = key.replace(/^note\./, '')
  if (!fields.has(field)) fail('This property is not available in the note index.')
  return ({ note }) => note.properties?.[field]
}

function folderPrefix(folder: string) {
  const path = folder.replace(/\/$/, '')
  if (path.split('/').some(part => !part || part.startsWith('.'))) fail('Unsupported Base folder.')
  return `${path}/`
}

// Restrict candidates by folder/metadata before spending the link budget on Markdown.
const cheapFirst = (a: Predicate, b: Predicate) => Number(!!a.readsBody) - Number(!!b.readsBody)

// Parse the entire selected filter tree before scanning, including short-circuited branches.
function filter(value: unknown, context: VaultNote, depth = 0): Predicate {
  bounded(depth <= 8)
  if (typeof value !== 'string') {
    const group = mapping(value, ['and', 'or', 'not'])
    if (group.size !== 1) fail('Unsupported Base filter group.')
    const [[operator, items]] = group
    const tests = list(items, 32).map(item => filter(item, context, depth + 1)).sort(cheapFirst)
    const readsBody = tests.some(item => item.readsBody)
    if (operator === 'and') return { readsBody, test: source => tests.every(item => item.test(source)) }
    if (operator === 'or') return { readsBody, test: source => tests.some(item => item.test(source)) }
    return { readsBody, test: source => !tests.some(item => item.test(source)) }
  }
  const expression = text(value).trim()
  if (expression === 'file.name == note.project') {
    return { test: ({ note }) => filename(note.path) === note.properties?.project }
  }
  // The Machine directory Base checks for a same-named shortcut. Only inspect indexed rows.
  if (expression === 'link("01 Machine/Coding Projects/" + note.project + ".md").asFile().isTruthy()') {
    return { test: ({ note, hasFile }) => {
      const project = note.properties?.project
      return typeof project === 'string' && !project.includes('/') && hasFile(`01 Machine/Coding Projects/${project}.md`)
    } }
  }
  const folder = /^file\.inFolder\(\s*"([^"\\]+)"\s*\)$/.exec(expression)
  if (folder) {
    const prefix = folderPrefix(folder[1])
    return { test: ({ note }) => note.path.startsWith(prefix) }
  }
  if (/^file\.hasLink\(\s*this\.file\s*\)$/.test(expression)) {
    return { readsBody: true, test: source => source.links().has(context.path) }
  }
  const link = /^(?:note\.)?(\w+)\s*==\s*this\.file\.asLink\(\)$/.exec(expression)
  if (link && fields.has(link[1])) return { test: source => source.links(link[1]).has(context.path) }
  const match = /^([\w.]+)\s*(==|!=)\s*"([^"\\]*)"$/.exec(expression)
  if (!match) fail('Unsupported Base filter expression.')
  const get = property(match[1])
  return { test: source => (get(source) === match[3]) === (match[2] === '==') }
}

// Two closed forms only: a chain of literal ifs, or unique links in one folder minus a link field.
function formula(expression: string): Getter {
  const topics = /^file\.links\.filter\(\s*value\.asFile\(\)\s*&&\s*value\.asFile\(\)\.inFolder\("([^"\\]+)"\)\s*&&\s*value\s*!=\s*(?:note\.)?(\w+)\s*\)\.unique\(\)$/.exec(expression)
  if (topics && fields.has(topics[2])) {
    const prefix = folderPrefix(topics[1])
    return source => {
      const excluded = source.links(topics[2])
      return [...source.links()].filter(path => path.startsWith(prefix) && !excluded.has(path)).map(filename)
    }
  }
  const branches: { get: Getter; expected: string; result: string }[] = []
  let rest = expression
  while (rest.startsWith('if(')) {
    const branch = /^if\(\s*([\w.]+)\s*==\s*"([^"\\]*)"\s*,\s*"([^"\\]*)"\s*,\s*/.exec(rest)
    if (!branch) fail('Unsupported Base conditional formula.')
    bounded(branches.length < 8)
    branches.push({ get: property(branch[1]), expected: branch[2], result: branch[3] })
    rest = rest.slice(branch[0].length)
  }
  const end = /^"([^"\\]*)"((?:\s*\))+)$/u.exec(rest)
  if (!end || end[2].replace(/\s/g, '').length !== branches.length) fail('Unsupported Base formula.')
  return source => branches.find(branch => branch.get(source) === branch.expected)?.result ?? end[1]
}

function strings(value: Value): string[] {
  return Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
}

// Link parsing is lazy and shared across this row's predicates, sorts and columns.
function makeSources(notes: VaultNote[], context: VaultNote) {
  let paths: Set<string> | undefined
  function hasFile(path: string) {
    paths ??= new Set(notes.map(note => note.path))
    return paths.has(path)
  }
  let resolve: ReturnType<typeof createLinkResolver> | undefined
  let remaining = 16 * 1024 * 1024
  let targets = 100_000
  function resolver() {
    let segments = 150_000
    const index = [...notes, context]
    for (const note of index) {
      segments -= note.path.split('/').length + (note.aliases ?? strings(note.properties?.aliases)).length
      bounded(segments >= 0)
    }
    return createLinkResolver(index)
  }
  return (note: VaultNote): Source => {
    const cache = new Map<string | undefined, Set<string>>()
    function links(field?: string): Set<string> {
      const cached = cache.get(field)
      if (cached) return cached
      const paths = new Set<string>()
      cache.set(field, paths)
      function add(target: string) {
        bounded(--targets >= 0)
        resolve ??= resolver()
        const result = resolve(note.path, target)
        if (result.status === 'resolved') paths.add(result.path)
      }
      if (field) {
        for (const value of strings(note.properties?.[field])) {
          if (/^\[\[[^[\]\n]+\]\]$/.test(value)) add(value)
        }
      } else {
        if (note.body.includes('[')) {
          remaining -= note.body.length
          bounded(remaining >= 0 && note.body.length <= 512 * 1024)
          for (const target of linkedTargets(note.body)) add(target)
        }
        for (const key of Object.keys(note.properties ?? {})) {
          if (fields.has(key) && key !== 'aliases') for (const path of links(key)) paths.add(path)
        }
      }
      return paths
    }
    return { note, links, hasFile }
  }
}

function display(value: Value) {
  const cell = Array.isArray(value) ? value.join(', ') : String(value ?? '')
  bounded(cell.length <= 4096)
  return cell
}

const collator = new Intl.Collator(undefined, { numeric: true })
function compare(a: string | number, b: string | number, direction: number) {
  if (a === '' || b === '') return Number(a === '') - Number(b === '')
  if (typeof a === 'number' && typeof b === 'number') return direction * (a - b)
  return direction * collator.compare(String(a), String(b))
}

function parseBase(base: VaultNote) {
  bounded(base.body.length <= 16_384)
  let data: unknown
  try {
    const doc = parseDocument(base.body, { schema: 'core', stringKeys: true, resolveKnownTags: false, prettyErrors: false })
    if (!doc.errors.length && !doc.warnings.length) data = doc.toJS({ mapAsMap: true, maxAliasCount: 0 })
  } catch {
    // Never expose parser diagnostics, which may contain excerpts of private source.
  }
  if (!data) fail('Invalid or unsupported Base YAML.')
  const config = mapping(data, ['filters', 'properties', 'formulas', 'views'])
  const views = new Map<string, Map<string, unknown>>()
  for (const item of list(config.get('views'), 32)) {
    const view = mapping(item)
    const name = text(view.get('name'))
    if (views.has(name)) fail('That Base view name is ambiguous.')
    views.set(name, view)
  }
  return { config, views }
}

/** Exact view names in source order, including views that require opening in Obsidian. */
export function baseViewNames(base: VaultNote): string[] {
  return [...parseBase(base).views.keys()]
}

function table(base: VaultNote, viewName: string, context: VaultNote, notes: VaultNote[]) {
  bounded(notes.length <= 20_000)
  const { config, views } = parseBase(base)
  const selected = viewName === '' ? views.values().next().value : views.get(viewName)
  if (!selected) fail('That Base view is missing.')
  const view = mapping(selected, ['type', 'name', 'filters', 'groupBy', 'groupOrder', 'order', 'sort'])
  if (view.get('type') !== 'table') fail('Only table views are supported.')
  const title = text(view.get('name'))
  const tests = [config, view].filter(item => item.has('filters')).map(item => filter(item.get('filters'), context)).sort(cheapFirst)
  const formulas = new Map<string, Getter>()
  if (config.has('formulas')) {
    for (const [key, expression] of mapping(config.get('formulas'))) {
      formulas.set(`formula.${text(key)}`, formula(text(expression).trim()))
    }
  }
  const getter = (key: string) => formulas.get(key) ?? property(key)
  const labels = new Map<string, string>()
  if (config.has('properties')) {
    for (const [key, settings] of mapping(config.get('properties'))) {
      labels.set(text(key).replace(/^note\./, ''), text(mapping(settings, ['displayName']).get('displayName')))
    }
  }
  const keys = view.has('order') ? list(view.get('order'), 24).map(text) : ['file.name']
  const columns = keys.map(key => labels.get(key.replace(/^note\./, '')) ?? key.replace(/^(file|formula|note)\./, ''))
  const cells = keys.map(getter)
  function ordering(item: unknown) {
    const settings = mapping(item, ['property', 'direction'])
    const direction = settings.has('direction') ? settings.get('direction') : 'ASC'
    if (direction !== 'ASC' && direction !== 'DESC') fail('Unsupported Base sort direction.')
    return { get: getter(text(settings.get('property'))), direction: direction === 'ASC' ? 1 : -1 }
  }
  const group = view.has('groupBy') ? ordering(view.get('groupBy')) : undefined
  const ranks = new Map<string, number>()
  if (view.has('groupOrder')) {
    if (!group) fail('A Base group order needs a grouping property.')
    list(view.get('groupOrder'), 64).map(text).forEach((name, i) => ranks.set(name, i))
  }
  const sort = view.has('sort') ? list(view.get('sort'), 6).map(ordering) : []
  const sourceFor = makeSources(notes, context)
  const matches = []
  for (const note of notes) {
    if (!/^(00 Human|01 Machine)\/.+\.md$/i.test(note.path) || /[\\:\p{Cc}\p{Bidi_Control}]/u.test(note.path) ||
      note.path.split('/').some(part => !part || part.startsWith('.'))) continue
    const source = sourceFor(note)
    if (!tests.every(item => item.test(source))) continue
    const name = group ? display(group.get(source)) : ''
    const rank = ranks.get(name) ?? ranks.size
    const values = sort.map(order => {
      const value = order.get(source)
      return typeof value === 'number' ? value : display(value)
    })
    matches.push({ source, name, rank, values })
  }
  matches.sort((a, b) => {
    if (group && a.name !== b.name) {
      return a.rank - b.rank || compare(a.name, b.name, group.direction) || (a.name < b.name ? -1 : 1)
    }
    for (const [i, { direction }] of sort.entries()) {
      const result = compare(a.values[i], b.values[i], direction)
      if (result) return result
    }
    return collator.compare(a.source.note.path, b.source.note.path)
  })
  const rows: Row[] = matches.slice(0, 250).map(({ source, name }) => ({
    path: source.note.path, cells: cells.map(get => display(get(source))), ...(group ? { group: name } : {}),
  }))
  return { title, columns, rows, total: matches.length }
}

/** Evaluate only the indexed Markdown rows. Never expose parser diagnostics or source text. */
export function evaluateBase(base: VaultNote, viewName: string, context: VaultNote, notes: VaultNote[]) {
  try {
    return table(base, viewName, context, notes)
  } catch (error) {
    if (error instanceof BaseError) throw error
    return fail('Invalid or unsupported Base data.')
  }
}
