import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import guide from '../../../docs/Help.md?raw'
import { SettingsMarkdown } from './settings-markdown'
import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/shared/search-field'
import './settings-guide.css'

// Use the document's own fragments (including GitHub's punctuation rules).
// Index the topic bodies, not the repeated list of links in Contents.
const [introduction, contents = '', ...sections] = guide.replace(/\r\n/g, '\n').split(/^## /m)
const intro = introduction.replace(/^# .*\n/, '').trim()
const anchors = new Map(Array.from(contents.matchAll(/\[([^\]]+)\]\(#([^)]+)\)/g), match => [match[1], match[2]]))
const topics = sections.map(section => {
  const [title, ...lines] = section.trim().split('\n')
  const id = anchors.get(title) ?? title.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-')
  const search = section.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`|\*\*/g, '').toLowerCase()
  return { id, title, text: lines.join('\n'), search }
})
type Topic = typeof topics[number]

export function AboutGuide() {
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState<Topic>()
  const search = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const phrase = query.toLowerCase().trim().replace(/\s+/g, ' ')
  const terms = phrase.split(' ')
  // Enter opens the first topic. Prefer the named topic, then an exact phrase
  // such as a button label, before matches scattered through unrelated prose.
  const rank = (item: Topic) => item.title.toLowerCase() === phrase ? 0 : item.search.includes(phrase) ? 1 : 2
  const results = phrase ? topics.filter(item => terms.every(term => item.search.includes(term)))
    .sort((a, b) => rank(a) - rank(b)) : topics
  const next = topic && topics[topics.indexOf(topic) + 1]

  useLayoutEffect(() => {
    if (!topic) return
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'start' })
  }, [topic])

  function showContents() {
    setTopic(undefined)
    search.current?.focus()
    search.current?.scrollIntoView({ block: 'center' })
  }

  function topicLink(item: Topic, label: string, arrow = false) {
    // As in Shell's skip link, keep the file URL unchanged for IPC checks.
    return <a href={`#guide-${item.id}`} onClick={event => {
      event.preventDefault()
      setTopic(item)
    }}>{label}{arrow && <ChevronRight size={16} aria-hidden="true" />}</a>
  }

  return <section className="settings-panel settings-guide" aria-labelledby="offline-guide">
    <h2 id="offline-guide">Offline guide</h2>
    {intro ? <SettingsMarkdown text={intro} /> : <p className="muted">Read without a vault, account or internet connection.</p>}
    <form role="search" aria-label="Offline guide" onSubmit={event => {
      event.preventDefault()
      if (results.length) setTopic(results[0])
    }}>
      <SearchField ref={search} aria-label="Search guide" placeholder="Search guide" value={query}
        onChange={event => { setQuery(event.currentTarget.value); setTopic(undefined) }} />
      {query && <Button onClick={() => { setQuery(''); showContents() }}>Clear search</Button>}
    </form>
    <p role="status" className={topic ? 'sr-only' : 'muted'}>{topic ? '' : !query.trim() ? 'Contents' : results.length
      ? `${results.length} ${results.length === 1 ? 'topic' : 'topics'} found`
      : 'No matching topics. Try another word or clear the search.'}</p>
    {topic ? <article>
      <div className="guide-topic-heading">
        <h3 id={`guide-${topic.id}`} ref={heading} tabIndex={-1}>{topic.title}</h3>
        <Button variant="ghost" onClick={showContents}><ArrowLeft aria-hidden="true" />
          {query.trim() ? 'Back to results' : 'Back to contents'}
        </Button>
      </div>
      <SettingsMarkdown text={topic.text} link={(label, target) => {
        if (target === '#contents') return <Button variant="link" type="button" onClick={showContents}>{label}</Button>
        const destination = topics.find(item => `#${item.id}` === target)
        return destination && topicLink(destination, label)
      }} />
      <div className="settings-actions">
        <Button onClick={showContents}>{query.trim() ? 'Search results' : 'Contents'}</Button>
        {next && <Button variant="ghost" onClick={() => setTopic(next)}>
          Next: {next.title} <ArrowRight aria-hidden="true" />
        </Button>}
      </div>
    </article> : <nav aria-label="Guide contents">
      <ul>{results.map(item => <li key={item.id}>{topicLink(item, item.title, true)}</li>)}</ul>
    </nav>}
  </section>
}
