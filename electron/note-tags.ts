import { markdownProse } from '../shared/markdown.js'

const structuralTags = new Set(['video', 'videos', 'youtube', 'log', 'summary', 'limited-evidence'])

export function mergeTags(...groups: string[][]) {
  const tags = new Map<string, string>()
  for (const tag of groups.flat()) {
    const key = tag.normalize('NFKC').toLowerCase()
    if (!tags.has(key)) tags.set(key, tag)
  }
  return [...tags.values()]
}

export function noteTags(body: string, property: unknown): string[] {
  const lines = markdownProse(body).match(/^Tags:[ \t]*[^\r\n]*/gim) ?? []
  const authored = lines.flatMap(line => [...line.matchAll(/\[\[([^|\]#]+)(?:#[^|\]]*)?(?:\|([^\]]+))?\]\]/g)]
    .map(([, target, alias]) => alias ?? target.split('/').at(-1) ?? ''))
  const frontmatter = Array.isArray(property) ? property : typeof property === 'string' ? property.split(',') : []
  return mergeTags([...authored, ...frontmatter].flatMap(tag => {
    if (typeof tag !== 'string') return []
    const label = tag.trim().replace(/^#?(?:(?:youtube|video)\/)?/i, '')
    return label && label.length <= 80 && !/[\p{Cc}]/u.test(label) && !structuralTags.has(label.toLowerCase()) ? [label] : []
  }))
}
