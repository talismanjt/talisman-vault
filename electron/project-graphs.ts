import { createHash } from 'node:crypto'
import type { ProjectGraph } from '../shared/contracts.js'

// Graphify records headings as well as files. A few hundred project notes
// can produce thousands of nodes. All projects still share vault.ts's 16 MiB.
const maxGraphBytes = 2 * 1024 * 1024
const maxGraphNodes = 2_000
const maxGraphEdges = 6_000

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && !!value.trim() &&
    !/[\p{Cc}\p{Bidi_Control}]/u.test(value)
}

function location(value: unknown) {
  return typeof value === 'string' && /^L[1-9]\d{0,7}(?:-L?[1-9]\d{0,7})?$/.test(value) ? value : undefined
}

// Compare only indexed Markdown. Never open paths supplied by a manifest.
export function compareManifest(bytes: Buffer, indexed: ReadonlyMap<string, string>): ProjectGraph['manifest'] {
  const manifest: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!record(manifest) || !indexed.size) return 'unknown'
  const paths = Object.keys(manifest).filter(path => /\.md$/i.test(path))
  if (!paths.length) return 'unknown'
  if (paths.length !== indexed.size) return 'differs'
  let incomplete = false
  for (const path of paths) {
    const checksum = indexed.get(path)
    if (!checksum) return 'differs'
    const item = manifest[path]
    if (!record(item)) return 'unknown'
    const hash = item.ast_hash || item.semantic_hash
    if (typeof hash !== 'string' || !/^[0-9a-f]{32}$/.test(hash)) incomplete = true
    else if (hash !== checksum) return 'differs'
  }
  return incomplete ? 'unknown' : 'matches'
}

export async function readProjectGraph(
  project: string,
  base: string,
  readFile: (path: string, maxBytes: number) => Promise<Buffer>,
  checkNote: (path: string) => Promise<unknown>,
): Promise<ProjectGraph | null> {
  const sourcePath = `${base}/graphify-out/graph.json`
  const bytes = await readFile(sourcePath, maxGraphBytes)
  const graph: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!record(graph) || typeof graph.directed !== 'boolean' || graph.multigraph !== false ||
      !Array.isArray(graph.nodes) || graph.nodes.length > maxGraphNodes ||
      !Array.isArray(graph.links) || graph.links.length > maxGraphEdges) {
    throw new Error('Unsupported project graph')
  }

  // A source path is never a URL or a vault-relative path here. Resolve only
  // literal, project-relative Markdown names and apply the vault note checks.
  const checkedPaths = new Map<string, string | null>()
  async function notePath(path: string) {
    if (!text(path, 512) || !path.endsWith('.md') || /[\\:]/.test(path) ||
        /^(?:00 Human|01 Machine)\//.test(path) ||
        path.split('/').some(part => !part || part.startsWith('.'))) return null
    if (!checkedPaths.has(path)) {
      const fullPath = `${base}/${path}`
      try {
        await checkNote(fullPath)
        checkedPaths.set(path, fullPath)
      } catch {
        checkedPaths.set(path, null)
      }
    }
    return checkedPaths.get(path) ?? null
  }

  const ids = new Set<string>()
  const retained = new Set<string>()
  const nodes: ProjectGraph['nodes'] = []
  const edges: ProjectGraph['edges'] = []
  for (const value of graph.nodes as unknown[]) {
    if (!record(value) || !text(value.id, 512) || ids.has(value.id) ||
        !text(value.label, 512) || typeof value.source_file !== 'string') {
      throw new Error('Invalid project graph node')
    }
    ids.add(value.id)
    const path = await notePath(value.source_file)
    if (!path) continue
    nodes.push({ id: value.id, label: value.label, path, location: location(value.source_location) })
    retained.add(value.id)
  }

  const pairs = new Set<string>()
  for (const value of graph.links as unknown[]) {
    if (!record(value) || typeof value.source !== 'string' || !ids.has(value.source) ||
        typeof value.target !== 'string' || !ids.has(value.target) || !text(value.relation, 80) ||
        typeof value.source_file !== 'string' ||
        (value.confidence !== 'EXTRACTED' && value.confidence !== 'INFERRED' && value.confidence !== 'AMBIGUOUS')) {
      throw new Error('Invalid project graph edge')
    }
    const { source: from, target: to } = value
    const pair = JSON.stringify(graph.directed || from <= to ? [from, to] : [to, from])
    if (pairs.has(pair)) throw new Error('Duplicate project graph edge')
    pairs.add(pair)
    if (from === to || !retained.has(from) || !retained.has(to)) continue
    const path = await notePath(value.source_file)
    if (!path) continue
    edges.push({ from, to, relation: value.relation, confidence: value.confidence, path, location: location(value.source_location) })
  }

  if (!nodes.length) return null
  return { project, sourcePath, sha256: createHash('sha256').update(bytes).digest('hex'), directed: graph.directed, nodes, edges }
}
