import { Check } from 'lucide-react'
import { useId, useState } from 'react'
import type { VideoRecord } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState, ErrorMessage } from '@/components/shared/feedback'
import { validYouTubeId } from './preferences'
import { SummaryRequest, Thumbnail, type useVideoActivity } from './preferences-ui'
import { opinionLimit, type Take } from './takes'
import './video-preview.css'

interface VideoPreviewProps {
  video: VideoRecord
  category: string
  day: string
  activity: ReturnType<typeof useVideoActivity>
  take: Take | null
  onRetry: () => void
  onSave: (take: Take) => boolean
  onDirty: (dirty: boolean) => void
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' })
const sections = [
  ['summary', 'Summary'],
  ['insight', 'Insight'],
  ['practice', 'Practice'],
  ['coverage', 'Source coverage'],
] as const

function excerpt(text: string) {
  if (text.length <= 180) return text
  const end = text.lastIndexOf(' ', 180)
  return text.slice(0, end > 90 ? end : 180).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…'
}

function MyTake({ take, onSave, onDirty }: Pick<VideoPreviewProps, 'onSave' | 'onDirty'> & { take: Take }) {
  const question = useId()
  const opinion = useId()
  const [draft, setDraft] = useState(take)
  const [feedback, setFeedback] = useState<'saved' | 'error' | ''>('')
  const dirty = draft.status !== take.status || draft.opinion !== take.opinion

  function edit(next: Take) {
    setDraft(next)
    setFeedback('')
    onDirty(next.status !== take.status || next.opinion !== take.opinion)
  }

  function save() {
    if (!dirty) return
    if (!onSave(draft)) {
      setFeedback('error')
      return
    }
    onDirty(false)
    setFeedback('saved')
  }

  return (
    <section className="video-reader-section video-take">
      <h3>My take</h3>
      <div className="video-take-row" role="group" aria-labelledby={question}>
        <span id={question}>Have you watched it?</span>
        <Button aria-pressed={draft.status === 'watched'} onClick={() => edit({ ...draft, status: 'watched' })}>
          {draft.status === 'watched' && <Check aria-hidden="true" />} Watched
        </Button>
        <Button aria-pressed={draft.status === 'later'} onClick={() => edit({ ...draft, status: 'later' })}>
          {draft.status === 'later' && <Check aria-hidden="true" />} Not yet
        </Button>
        <Button variant="ghost" title="Clear watch status" disabled={!draft.status}
          onClick={() => edit({ ...draft, status: '' })}>Clear</Button>
      </div>
      <label htmlFor={opinion}>Your opinion</label>
      <Textarea id={opinion} rows={2} maxLength={opinionLimit}
        placeholder="What did you think?" value={draft.opinion}
        onChange={event => edit({ ...draft, opinion: event.target.value })} />
      <div className="video-take-row">
        {feedback === 'error'
          ? <ErrorMessage>Could not save your take on this Mac. Try again.</ErrorMessage>
          : <p role="status">{feedback === 'saved' ? 'Saved on this Mac.' : 'Only on this Mac. Does not change watch history.'}</p>}
        <Button variant="primary" aria-disabled={!dirty} onClick={save}>Save</Button>
      </div>
    </section>
  )
}

export function VideoPreview({ video, category, day, activity, take, onRetry, onSave, onDirty }: VideoPreviewProps) {
  const summary = video.summary.trim()
  const aboutKey = summary ? 'summary' : 'insight'
  const about = excerpt(video[aboutKey].trim())
  return (
    <>
      <div className="video-preview">
        <Thumbnail id={video.id} recorded={video.watchDates.length > 0} />
        <div className="video-preview-info">
          <p className="video-preview-creator">{video.creator.trim() || 'Creator not recorded'}</p>
          <div className="video-reader-meta">
            <span className="video-badge">{category}</span>
            {day && <span>Recorded <time dateTime={day}>{dateFormat.format(new Date(`${day}T00:00:00Z`))}</time></span>}
          </div>
          <h3>About this video</h3>
          {about
            ? <p className="video-reader-text">{about}</p>
            : <EmptyState className="video-reader-no-text">No summary or insight recorded.</EmptyState>}
          {!summary && validYouTubeId(video.id) && <SummaryRequest activity={activity} video={video} />}
        </div>
      </div>
      {take ? <MyTake take={take} onSave={onSave} onDirty={onDirty} /> :
        <section className="video-reader-section">
          <h3>My take</h3>
          <ErrorMessage>Could not read your saved opinion on this Mac.</ErrorMessage>
          <Button onClick={onRetry}>Retry My take</Button>
        </section>}
      {sections.map(([key, label]) => {
        const text = video[key].trim()
        if (!text || (key === aboutKey && text === about)) return null
        return (
          <section className="video-reader-section" key={key}>
            <h3>{label}</h3>
            <p className="video-reader-text">{text}</p>
          </section>
        )
      })}
    </>
  )
}
