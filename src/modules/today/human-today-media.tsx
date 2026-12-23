import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { ArrowRight, ExternalLink, NotebookPen, RefreshCw, Video, X } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { useMemo, useRef, useState } from 'react'
import type { VaultSnapshot } from '../../../shared/contracts'
import { markdownProse } from '../../../shared/markdown'
import { useCalendarDay } from '@/hooks/use-calendar-day'
import { pinKey, readPins, savePins as persistPins, starterTopics } from '@/lib/tidbit-pins'
import {
  mappingLimit, readMappings, saveMappings, topicCandidates, validTopicLabel, type TopicMapping,
} from '@/lib/topic-mapping'
import { Button } from '@/components/ui/button'
import { VideoCard } from '@/modules/videos'
import './human-today-media.css'

interface HumanTodayMediaProps {
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
  onShowVideos: (id?: string, day?: string) => void
}

const videoFolder = '00 Human/2 - Source Material/Videos/YouTube/'
const previewLimit = 6_000
type Tidbit = { path: string; title: string; text: string; preview: string; truncated: boolean; answer?: string }

function writtenExcerpt(body: string) {
  return markdownProse(body).split(/\r?\n/).map(line => line.trim()).find(line =>
    line.length >= 32 && !/^(?:#|%%|[-*_]{3,}|!|>|Tags:|Source:|\d{4}-\d\d-\d\d|Add a timestamp|Add your|https?:)/i.test(line)
  )?.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias ?? target)
    .replace(/[*_`]/g, '').slice(0, 210).trim()
}

function previewOf(body: string) {
  // Rendered as React text, never HTML. Links become labels so the preview stays readable.
  const text = body
    .replace(/%%[\s\S]*?(?:%%|(?![\s\S]))/g, '')
    .replace(/<!--[\s\S]*?(?:-->|(?![\s\S]))/g, '')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) =>
      alias ?? (target.split('#')[0].split('/').at(-1) || target))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { preview: text.slice(0, previewLimit), truncated: text.length > previewLimit }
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
    if (text) add(note.tags, { path: note.path, title: note.title, text, ...previewOf(note.body) })
  }
  for (const video of snapshot.videos) {
    if (!video.summaryPath || !video.summary.trim()) continue
    add(video.topics, { path: video.summaryPath, title: video.title, text: video.summary.trim().slice(0, 210), ...previewOf(video.summary) })
  }
  for (const review of snapshot.reviews) {
    const tags = [...new Set(review.evidence.flatMap(path => notes.get(path)?.tags ?? []))]
    add(tags, { path: review.path, title: 'Review prompt', text: review.question, ...previewOf(review.question), answer: previewOf(review.answer).preview })
  }
  return pools
}

interface TopicMappingsProps {
  vaultId: string
  pins: string[]
  tags: string[]
  saved: TopicMapping[]
  onSaved: (mappings: TopicMapping[]) => void
}

function TopicMappings({ vaultId, pins, tags, saved, onSaved }: TopicMappingsProps) {
  const [draft, setDraft] = useState(saved)
  const [selected, setSelected] = useState('')
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)
  // An unpinned topic or temporarily missing tag can still be disconnected.
  const topics = [...new Set([...pins.filter(validTopicLabel), ...saved.map(pair => pair.topic), ...draft.map(pair => pair.topic)])]
  const topic = topics.includes(selected) ? selected : topics[0]
  const checked = new Set(draft.filter(pair => pair.topic === topic).map(pair => pair.tag))
  const previous = saved.filter(pair => pair.topic === topic).map(pair => pair.tag)
  const available = new Set(tags)
  const choices = [...new Set([...previous, ...tags, ...checked])].filter(tag => tag !== topic)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)

  function toggle(tag: string) {
    setMessage('')
    setDraft(checked.has(tag)
      ? draft.filter(pair => pair.topic !== topic || pair.tag !== tag)
      : [...draft, { topic, tag }])
  }

  function save() {
    try {
      saveMappings(vaultId, draft)
      onSaved(draft)
      setMessage('Topic mappings saved.')
    } catch {
      setMessage('Mappings could not be saved on this Mac. Try again or revert your changes.')
    }
  }

  return <details className="video-filters tidbit-mappings" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Map tags to topics{dirty && ' · Unsaved mappings'}</summary>
    <p className="muted">Include extra tags in a saved topic’s tidbits. Mappings stay on this Mac for this vault. Notes never change.</p>
    {!topics.length ? <p>Save a pinned topic first.</p> : <>
      <div className="video-facets">
        <label>Saved topic
          <NativeSelect value={topic} onChange={event => setSelected(event.target.value)}>
            {topics.map(name => <option key={name} value={name}>
              {name}{!pins.includes(name) && ' (unpinned)'} · {draft.filter(pair => pair.topic === name).length}
            </option>)}
          </NativeSelect>
        </label>
      </div>
      {!pins.includes(topic) && <p className="muted">These mappings are inactive until you pin this topic again.</p>}
      {choices.length ? <fieldset>
        <legend>Extra tags for {topic}</legend>
        <div className="tidbit-mapping-tags">
          {open && choices.map(tag => <label key={tag}>
            <Checkbox checked={checked.has(tag)} onChange={() => toggle(tag)}
              disabled={!checked.has(tag) && (draft.length >= mappingLimit || (!previous.includes(tag) && !pins.includes(topic)))} />
            <span>{tag}{!available.has(tag) && ' (no current tidbits)'}</span>
          </label>)}
        </div>
      </fieldset> : <p className="muted">No other tags have written tidbits yet.</p>}
    </>}
    {draft.length >= mappingLimit && <p>Remove a mapping to add another. Limit: {mappingLimit} per vault.</p>}
    <div className="tidbit-pin-actions">
      <Button variant="primary" disabled={!dirty} onClick={save}>Save mappings</Button>
      <Button variant="ghost" disabled={!dirty} onClick={() => { setDraft(saved); setMessage('') }}>Revert mappings</Button>
    </div>
    <p role="status">{message}</p>
  </details>
}

export function HumanTodayMedia({ snapshot, onOpenSource, onShowVideos }: HumanTodayMediaProps) {
  const watchDay = useCalendarDay('Asia/Manila')
  const key = pinKey(snapshot.vaultId)
  const [pins, setPins] = useState(() => readPins(key))
  const [draft, setDraft] = useState(pins)
  const [mappings, setMappings] = useState(() => readMappings(snapshot.vaultId))
  const [cursor, setCursor] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const [storageError, setStorageError] = useState(false)
  const [preview, setPreview] = useState<Tidbit | null>(null)
  const [revealed, setRevealed] = useState(false)
  const previewTrigger = useRef<HTMLButtonElement | null>(null)
  const previewTitle = useRef<HTMLHeadingElement>(null)
  const pools = useMemo(() => collectTidbits(snapshot), [snapshot])
  const tags = useMemo(() => [...pools.keys()].sort(), [pools])
  const watched = snapshot.videos.filter(video => video.watchDates.includes(watchDay))
  const dayIndex = Math.floor(Date.parse(`${watchDay}T00:00:00Z`) / 86_400_000)
  const used = new Set<string>()
  const tidbits = draft.map(topic => {
    const options = topicCandidates(pools, topic, mappings).filter(item => !used.has(item.path))
    const item = options.length ? options[((dayIndex + cursor) % options.length + options.length) % options.length] : undefined
    if (item) used.add(item.path)
    return { topic, item }
  })
  const dirty = draft.join('\0') !== pins.join('\0')

  function togglePin(topic: string) {
    setDraft(current => current.includes(topic) ? current.filter(pin => pin !== topic) : [...current, topic])
  }

  function savePins() {
    try {
      persistPins(key, draft)
      setPins(draft)
      setStorageError(false)
      setAnnouncement('Pinned topics saved.')
    } catch {
      setStorageError(true)
    }
  }

  function refresh() {
    setCursor(value => value + 1)
    setAnnouncement('Tidbits refreshed.')
  }

  function openPreview(item: Tidbit, trigger: HTMLButtonElement) {
    previewTrigger.current = trigger
    setRevealed(false)
    setPreview(item)
  }

  return <>
    <section className="human-surface" aria-labelledby="today-tidbits">
      <div className="machine-section-header">
        <div><h2 id="today-tidbits"><NotebookPen size={20} aria-hidden="true" /> Today’s Tidbits</h2>
          <p>Small ideas and review prompts from your tagged Obsidian notes.</p></div>
        <Button variant="ghost" onClick={refresh}><RefreshCw aria-hidden="true" /> Refresh tidbits</Button>
      </div>
      <p className="sr-only" role="status">{announcement}</p>
      <ul className="human-topic-grid">
        {tidbits.map(({ topic, item }) => <li key={topic} className="human-tidbit">
          <h3>{topic}</h3>
          {item ? <>
            <p>{item.text}</p>
            <div className="human-tidbit-actions">
              <Button variant="ghost" className="human-evidence-link" aria-label={`Preview ${item.title}`}
                onClick={event => openPreview(item, event.currentTarget)}>Preview</Button>
              <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(item.path)}>
                <ExternalLink aria-hidden="true" /> <span>{item.title}<span className="sr-only"> (open in Obsidian)</span></span>
              </Button>
            </div>
          </> : <p className="muted">No written tidbit available for this topic today.</p>}
        </li>)}
      </ul>
      {!draft.length && <p className="muted">Pin an Obsidian topic to see a tidbit here.</p>}
      <details className="video-filters">
        <summary>Pin topics</summary>
        <div className="video-topic-buttons" role="group" aria-label="Pin up to eight topics">
          {[...new Set([...starterTopics, ...pins, ...draft, ...tags])].map(topic => <Button key={topic} variant="outline"
            disabled={draft.length >= 8 && !draft.includes(topic)} aria-pressed={draft.includes(topic)} onClick={() => togglePin(topic)}>{topic}</Button>)}
        </div>
        <div className="tidbit-pin-actions">
          <Button variant="primary" disabled={!dirty} onClick={savePins}>Save pins</Button>
          <Button variant="ghost" disabled={!dirty} onClick={() => setDraft(pins)}>Revert</Button>
          {dirty && <span className="muted" role="status">Unsaved changes</span>}
        </div>
      </details>
      {storageError && <p role="status">Topic preferences could not be saved on this Mac.</p>}
      <TopicMappings vaultId={snapshot.vaultId} pins={pins} tags={tags.filter(validTopicLabel)}
        saved={mappings} onSaved={setMappings} />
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
    <Dialog.Root open={Boolean(preview)} onOpenChange={open => { if (!open) { setPreview(null); setRevealed(false) } }}>
      <Dialog.Portal>
        <Dialog.Overlay />
        {preview && <Dialog.Content className="tidbit-preview" aria-describedby={undefined}
          onOpenAutoFocus={event => { event.preventDefault(); previewTitle.current?.focus() }}
          onCloseAutoFocus={event => { event.preventDefault(); previewTrigger.current?.focus() }}>
          <div className="video-reader-top">
            <Dialog.Title ref={previewTitle} tabIndex={-1}>{preview.title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close preview"><X aria-hidden="true" /></Button>
            </Dialog.Close>
          </div>
          <p className="tidbit-preview-path mono">{preview.path}</p>
          <pre className="tidbit-preview-text">{preview.preview || 'This note has no readable text preview.'}</pre>
          {preview.truncated && <p className="muted">Preview truncated. Open the note in Obsidian for the full text.</p>}
          {preview.answer && (revealed
            ? <p className="tidbit-preview-answer">{preview.answer}</p>
            : <Button onClick={() => setRevealed(true)}>Reveal answer</Button>)}
          <div className="human-tidbit-actions tidbit-preview-actions">
            <Button onClick={() => onOpenSource(preview.path)}><ExternalLink aria-hidden="true" /> Open in Obsidian</Button>
            <Dialog.Close asChild><Button variant="primary">Close</Button></Dialog.Close>
          </div>
        </Dialog.Content>}
      </Dialog.Portal>
    </Dialog.Root>
  </>
}
