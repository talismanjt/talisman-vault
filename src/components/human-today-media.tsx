import { ArrowRight, ExternalLink, NotebookPen, Video } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { VaultSnapshot } from '../../shared/contracts'
import { markdownProse } from '../../shared/markdown'
import { useCalendarDay } from '../hooks/use-calendar-day'
import { Button } from './ui/button'
import { VideoCard } from './video-library'

interface HumanTodayMediaProps {
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
  onShowVideos: (id?: string, day?: string) => void
}

const starterTopics = ['Music', 'Coding', 'Finance', 'Stoicism']
const topicKey = 'talisman-vault.tidbit-topics'
const videoFolder = '00 Human/2 - Source Material/Videos/YouTube/'
type Tidbit = { path: string; title: string; text: string }

function readPins(key: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(saved)) return saved.filter((value): value is string => typeof value === 'string').slice(0, 8)
  } catch {
    // Default topics remain available when storage cannot be read.
  }
  return starterTopics
}

function writtenExcerpt(body: string) {
  return markdownProse(body).split(/\r?\n/).map(line => line.trim()).find(line =>
    line.length >= 32 && !/^(?:#|%%|[-*_]{3,}|!|>|Tags:|Source:|\d{4}-\d\d-\d\d|Add a timestamp|Add your|https?:)/i.test(line)
  )?.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias ?? target)
    .replace(/[*_`]/g, '').slice(0, 210).trim()
}

function collectTidbits(snapshot: VaultSnapshot) {
  const pools = new Map<string, Tidbit[]>()
  const add = (tags: string[], tidbit: Tidbit) => {
    for (const tag of tags) {
      const group = pools.get(tag) ?? []
      group.push(tidbit)
      pools.set(tag, group)
    }
  }
  const notes = new Map(snapshot.humanNotes.map(note => [note.path, note]))
  for (const note of snapshot.humanNotes) {
    if (!note.tags?.length || note.path.startsWith(videoFolder)) continue
    const text = writtenExcerpt(note.body)
    if (text) add(note.tags, { path: note.path, title: note.title, text })
  }
  for (const video of snapshot.videos) {
    if (!video.summaryPath || !video.summary.trim()) continue
    add(video.topics, { path: video.summaryPath, title: video.title, text: video.summary.trim().slice(0, 210) })
  }
  for (const review of snapshot.reviews) {
    const tags = [...new Set(review.evidence.flatMap(path => notes.get(path)?.tags ?? []))]
    add(tags, { path: review.path, title: 'Review prompt', text: review.question })
  }
  return pools
}

export function HumanTodayMedia({ snapshot, onOpenSource, onShowVideos }: HumanTodayMediaProps) {
  const watchDay = useCalendarDay('Asia/Manila')
  const key = `${topicKey}:${snapshot.vaultId}`
  const [pins, setPins] = useState(() => readPins(key))
  const [storageError, setStorageError] = useState(false)
  const pools = useMemo(() => collectTidbits(snapshot), [snapshot])
  const watched = snapshot.videos.filter(video => video.watchDates.includes(watchDay))
  const dayIndex = Math.floor(Date.parse(`${watchDay}T00:00:00Z`) / 86_400_000)
  const used = new Set<string>()
  const tidbits = pins.map(topic => {
    const options = pools.get(topic)?.filter(item => !used.has(item.path)) ?? []
    const item = options.length ? options[dayIndex % options.length] : undefined
    if (item) used.add(item.path)
    return { topic, item }
  })

  function togglePin(topic: string) {
    const next = pins.includes(topic) ? pins.filter(pin => pin !== topic) : [...pins, topic]
    setPins(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }

  return <>
    <section className="human-surface" aria-labelledby="today-tidbits">
      <div className="machine-section-header">
        <div><h2 id="today-tidbits"><NotebookPen size={20} aria-hidden="true" /> Today’s Tidbits</h2>
          <p>Small ideas and review prompts from your tagged Obsidian notes.</p></div>
      </div>
      <ul className="human-topic-grid">
        {tidbits.map(({ topic, item }) => <li key={topic} className="human-tidbit">
          <h3>{topic}</h3>
          {item ? <>
            <p>{item.text}</p>
            <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(item.path)}>
              <ExternalLink aria-hidden="true" /> <span>{item.title}<span className="sr-only"> (open in Obsidian)</span></span>
            </Button>
          </> : <p className="muted">No written tidbit available for this topic today.</p>}
        </li>)}
      </ul>
      {!pins.length && <p className="muted">Pin an Obsidian topic to see a tidbit here.</p>}
      <details className="video-filters">
        <summary>Pin topics</summary>
        <div className="video-topic-buttons" role="group" aria-label="Pin up to eight topics">
          {[...new Set([...starterTopics, ...pins, ...[...pools.keys()].sort()])].map(topic => <Button key={topic} variant="outline"
            disabled={pins.length >= 8 && !pins.includes(topic)} aria-pressed={pins.includes(topic)} onClick={() => togglePin(topic)}>{topic}</Button>)}
        </div>
      </details>
      {storageError && <p role="status">Topic preferences could not be saved on this Mac.</p>}
    </section>
    <section className="human-surface" aria-labelledby="watched-today">
      <div className="machine-section-header">
        <div><h2 id="watched-today"><Video size={20} aria-hidden="true" /> Watched Today</h2>
          <p><time dateTime={watchDay}>{watchDay}</time> · Asia/Manila · {watched.length} recorded</p></div>
        <Button variant="ghost" onClick={() => onShowVideos(undefined, watchDay)}>View today’s history <ArrowRight /></Button>
      </div>
      {watched.length ? <ul className="video-results" data-layout="grid">
        {watched.slice(0, 3).map(video => <li key={video.id}>
          <VideoCard video={video} day={watchDay} onRead={() => onShowVideos(video.id, watchDay)} />
        </li>)}
      </ul> : <p className="muted">No watches have been recorded for today. Recent watches may still be waiting for an import.</p>}
    </section>
  </>
}
