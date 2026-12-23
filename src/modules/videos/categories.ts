import type { VideoRecord } from '../../../shared/contracts.js'

export const categories = ['Music', 'Coding', 'Stoicism', 'Finance', 'Psychology', 'Productivity'] as const
export type Category = typeof categories[number]

const aliases: Record<Category, string[]> = {
  Music: ['piano', 'guitar', 'music-theory'],
  Coding: ['programming', 'software-development', 'web-development', 'javascript', 'python', 'typescript'],
  Stoicism: ['stoic', 'stoic-philosophy'],
  Finance: ['investing', 'personal-finance', 'budgeting'],
  Psychology: ['psych', 'behavioral-psychology', 'cognitive-psychology'],
  Productivity: ['time-management', 'deep-work', 'getting-things-done'],
}

// Exact labels take precedence over aliases. Keep every match for filtering.
export function videoCategories(topics: string[]) {
  const keys = new Set(topics.map(topic => topic.normalize('NFKC').trim().toLowerCase().replace(/[\s_]+/g, '-')))
  const exact = categories.filter(category => keys.has(category.toLowerCase()))
  return [...exact, ...categories.filter(category =>
    !exact.includes(category) && aliases[category].some(key => keys.has(key)))]
}

export interface VideoRow {
  video: VideoRecord
  day: string
  type: Category | 'Other'
}

export function groupRows(rows: VideoRow[], byType: boolean) {
  const byDate = new Map<string, VideoRecord[]>()
  const display = new Map<string, VideoRow[]>()
  if (byType) for (const label of [...categories, 'Other']) display.set(label, [])
  for (const row of rows) {
    const { day, video } = row
    const key = byType ? row.type : day
    if (!display.has(key)) display.set(key, [])
    display.get(key)!.push(row)
    if (day) {
      if (!byDate.has(day)) byDate.set(day, [])
      byDate.get(day)!.push(video)
    }
  }
  const sections = [...display].filter(([, items]) => items.length)
  if (byType) {
    // Library and Saved are already newest-first. History can include repeat watches.
    for (const [, items] of sections) items.sort((a, b) => b.day.localeCompare(a.day))
  } else sections.sort(([a], [b]) => b.localeCompare(a))
  return { sections, byDate: [...byDate].sort(([a], [b]) => b.localeCompare(a)), count: rows.length }
}
