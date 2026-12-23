import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { baseViewNames, evaluateBase } from '../../../shared/base-tables'
import type { VaultNote, VaultSnapshot } from '../../../shared/contracts'
import { createLinkResolver, linkedTargets } from '../../../shared/graph'
import { useAttachmentPreview } from './attachment-preview'
import { imageName } from '../../../shared/attachment-targets'
import { Button } from '@/components/ui/button'
import './note-reader.css'

type Follow = (path: string, fragment?: string) => void
interface ReaderProps {
  note: VaultNote
  snapshot: VaultSnapshot
  fragment: string
  onFollow: (path: string, fragment: string, scroll: number) => void
}

function BaseTable({ base, view, context, notes, indexed, follow }: {
  base: VaultNote; view: string; context: VaultNote; notes: VaultNote[]; indexed: Map<string, VaultNote>; follow: Follow
}) {
  const [selected, setSelected] = useState(view)
  const names = useMemo(() => {
    try { return baseViewNames(base) } catch { return [] }
  }, [base])
  const current = selected || names[0] || ''
  const result = useMemo(() => {
    try {
      return { table: evaluateBase(base, current, context, notes) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'This view is unavailable.' }
    }
  }, [base, current, context, notes])
  const { table } = result
  return <section className="reader-inset">
    {names.length > 0 && <label>{base.title} <NativeSelect aria-label={`View of ${base.title}`} value={current} onChange={event => setSelected(event.target.value)}>
      {!names.includes(current) && <option disabled value={current}>{current} (missing)</option>}
      {names.map(name => <option key={name}>{name}</option>)}
    </NativeSelect></label>}
    <p role="status" className="muted">{table
      ? <>{table.rows.length < table.total && `First ${table.rows.length} of `}{table.total} matching {table.total === 1 ? 'note' : 'notes'} in the index</>
      : `${result.error} Open the Base in Obsidian to inspect this view.`}</p>
    {!table && base.path !== context.path && <Button onClick={() => follow(base.path)}>View Base source</Button>}
    {table && <div className="reader-table" role="region" aria-label={table.title} tabIndex={0}>
      <table><thead><tr>{table.columns.map((name, i) => <th scope="col" key={i}>{name}</th>)}</tr></thead>
        <tbody>{table.rows.map(({ path, cells, group }, i) => {
          const title = indexed.get(path)?.title || path
          return <Fragment key={path}>
            {group !== undefined && table.rows[i - 1]?.group !== group && <tr><th colSpan={table.columns.length}>{group || 'Ungrouped'}</th></tr>}
            <tr>{cells.map((cell, j) => <td key={j}>{j ? cell : <Button variant="link" title={path}
              aria-label={cell && cell !== title ? `${cell} · ${title}` : title}
              onClick={() => follow(path)}>{cell || title}</Button>}</td>)}</tr>
          </Fragment>
        })}</tbody>
      </table>
    </div>}
  </section>
}

function SourceTask({ checked, children }: { checked: boolean; children: ReactNode }) {
  const label = useId()
  return <><Checkbox disabled checked={checked} aria-labelledby={label} /> <span id={label}>{children}</span></>
}

const heading = /^(#{1,6})\s+(.+)$/
const normal = (text: string) => text.normalize('NFC').trim().toLowerCase()
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())

function excerpt(body: string, anchor: string) {
  const lines = body.split(/\r?\n/)
  if (!anchor) return lines
  if (anchor.startsWith('^')) {
    const block = lines.find(line => line.trimEnd().endsWith(` ${anchor}`))
    return block ? [block] : []
  }
  const start = lines.findIndex(line => normal(heading.exec(line)?.[2] ?? '') === normal(anchor))
  if (start < 0) return []
  const depth = heading.exec(lines[start])![1].length
  const end = lines.findIndex((line, i) => i > start && (heading.exec(line)?.[1].length ?? 7) <= depth)
  return lines.slice(start, end < 0 ? undefined : end)
}

// Render a small, inert subset. No HTML injection, URL loading, or plugin execution.
function content(note: VaultNote, fragment: string, notes: VaultNote[], resolve: ReturnType<typeof createLinkResolver>,
  indexed: Map<string, VaultNote>, follow: Follow, preview?: ReturnType<typeof useAttachmentPreview>): ReactNode {
  const embedded = !preview
  if (/\.base$/i.test(note.path)) return <BaseTable base={note} context={note} view={fragment} notes={notes} indexed={indexed} follow={follow} />
  const lines = excerpt(note.body, fragment)
  if (!lines.length) return <p>Section unavailable. Open the full note or check its source.</p>
  const output: ReactNode[] = []
  let embeds = 0
  let images = 0
  function inline(text: string) {
    const tokens = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[\[([^[\]\n]+)\]\]|!?\[([^[\]\n]*)\]\(([^()\n]+)\)/g
    const nodes: ReactNode[] = []
    let last = 0
    for (const match of text.matchAll(tokens)) {
      const [raw, code, strong, wiki, label, markdown] = match
      const key = match.index
      nodes.push(text.slice(last, key))
      last = key + raw.length
      if (code) nodes.push(<code key={key}>{code}</code>)
      else if (strong) nodes.push(<strong key={key}>{strong}</strong>)
      else {
        const [target, alias] = (wiki ?? markdown).split('|')
        if (raw.startsWith('!') && imageName.test(target)) {
          const caption = alias || label || target
          nodes.push(preview ? preview(target, caption, images++) :
            <span className="muted" key={key}>{caption} · Open the note to view this image</span>)
          continue
        }
        const link = markdown && !/^(?:00(?: |%20)Human\/|01(?: |%20)Machine\/|\.|#)/i.test(target) ? `./${target}` : target
        let anchor = ''
        const result = resolve(note.path, link, value => { anchor = value })
        const caption = alias || label || target
        if (result.status !== 'resolved') {
          nodes.push(<span className="muted" key={key}>{caption} ({result.status === 'ambiguous' ? 'ambiguous' : 'unavailable here'})</span>)
        } else {
          nodes.push(<Button variant="link" key={key} title={result.path} onClick={() => follow(result.path, anchor)}>{caption}</Button>)
        }
      }
    }
    nodes.push(text.slice(last))
    return nodes
  }
  const limit = embedded ? 80 : 2000
  let i = 0
  while (i < lines.length && i < limit) {
    const key = i
    const line = lines[i++]
    if (!line.trim()) continue
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)
    const title = heading.exec(line)
    const embed = /^\s*!\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]\s*$/.exec(line)
    const item = /^\s*([-*+]|\d+\.)\s+(?:\[([ xX])\]\s+)?(.+)$/.exec(line)
    if (fence) {
      const start = i
      while (i < lines.length && i < limit && !lines[i].trim().startsWith(fence[1])) i++
      output.push(<pre key={key}><code>{lines.slice(start, i).join('\n')}</code></pre>)
      if (i < limit) i++
    } else if (title) {
      if (key || title[2] !== note.title || fragment) output.push(<h3 key={key} data-depth={title[1].length}>{inline(title[2])}</h3>)
    } else if (embed && !imageName.test(embed[1]) && !embedded && embeds++ < 4) {
      let anchor = ''
      const target = resolve(note.path, embed[1], value => { anchor = value })
      const source = target.status === 'resolved' && indexed.get(target.path)
      if (!source || source.path === note.path) output.push(<p key={key}>{inline(line)} · Embed unavailable</p>)
      else if (/\.base$/i.test(source.path)) {
        output.push(<BaseTable key={key} base={source} view={anchor} context={note} notes={notes} indexed={indexed} follow={follow} />)
      } else output.push(<section className="reader-inset" key={key}>
        <Button variant="link" onClick={() => follow(source.path, anchor)}>{source.title}</Button>
        {content(source, anchor, notes, resolve, indexed, follow)}
      </section>)
    } else if (line.includes('|') && /^\s*\|?\s*:?-{3,}:?\s*\|/.test(lines[i] ?? '')) {
      i++
      const rows: string[][] = []
      while (i < limit && lines[i]?.includes('|')) rows.push(cells(lines[i++]))
      output.push(<div className="reader-table" tabIndex={0} key={key}>
        <table><thead><tr>{cells(line).map((cell, j) => <th key={j}>{inline(cell)}</th>)}</tr></thead>
          <tbody>{rows.map((row, n) => <tr key={n}>{row.map((cell, j) => <td key={j}>{inline(cell)}</td>)}</tr>)}</tbody>
        </table>
      </div>)
    } else if (line.startsWith('>')) {
      const quote = [line.slice(1).trim()]
      while (i < limit && lines[i]?.startsWith('>')) quote.push(lines[i++].slice(1).trim())
      const callout = /^\[!([\w-]+)\][+-]?\s*/.exec(quote[0])
      if (callout) quote[0] = quote[0].slice(callout[0].length)
      output.push(<blockquote key={key}>{callout && <strong>{callout[1]}</strong>}
        {quote.map((text, j) => <p key={j}>{inline(text)}</p>)}</blockquote>)
    } else if (item) {
      const List = /^\d/.test(item[1]) ? 'ol' : 'ul'
      output.push(<List key={key} start={List === 'ol' ? parseInt(item[1]) : undefined}>
        <li>{item[2] ? <SourceTask checked={item[2] !== ' '}>{inline(item[3])}</SourceTask> : inline(item[3])}</li>
      </List>)
    } else output.push(<p key={key}>{inline(line)}</p>)
  }
  if (i < lines.length) output.push(<p key="more">Preview limit reached. Open the source for the rest.</p>)
  return output.length ? output : <p className="muted">No text below the title.</p>
}

export default function NoteReader({ note, snapshot, fragment, onFollow }: ReaderProps) {
  const [source, setSource] = useState(false)
  const preview = useAttachmentPreview(snapshot.vaultId, note)
  const pane = useRef<HTMLDivElement>(null)
  const { notes, indexed, resolve } = useMemo(() => {
    const notes = [...snapshot.humanNotes, ...snapshot.machineNotes ?? []]
    return { notes, indexed: new Map(notes.map(item => [item.path, item])), resolve: createLinkResolver(notes) }
  }, [snapshot])
  const backlinks = useMemo(() => notes.filter(other => other.path !== note.path && /\.md$/i.test(other.path)
    && linkedTargets(other.body).some(target => {
      const link = resolve(other.path, target)
      return link.status === 'resolved' && link.path === note.path
    })), [notes, resolve, note.path])
  const logs = useMemo(() => {
    const books = snapshot.books ?? []
    const book = books.find(item => item.path === note.path)
    if (!book || books.some(item => item.path !== book.path && item.title === book.title)) return []
    const folder = `00 Human/2 - Source Material/Books/Reading Logs/${book.title}/`
    return snapshot.humanNotes.filter(item => item.path.startsWith(folder) && /\.md$/i.test(item.path))
      .sort((a, b) => b.path.localeCompare(a.path, undefined, { numeric: true }))
  }, [snapshot, note.path])
  function follow(path: string, anchor = '') {
    onFollow(path, anchor, pane.current?.scrollTop ?? 0)
  }
  const position = `reader:${snapshot.vaultId}:${note.path}:${fragment}`
  useLayoutEffect(() => {
    const node = pane.current
    if (!node || source) return
    try { node.scrollTop = Number(sessionStorage.getItem(position)) || 0 } catch { /* Optional position. */ }
    return () => {
      try { sessionStorage.setItem(position, String(node.scrollTop)) } catch { /* Optional position. */ }
    }
  }, [position, source])
  return <section className="reader">
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" aria-pressed={source} onClick={() => setSource(!source)}>{source ? 'Reading view' : 'Source'}</Button>
      {fragment && <Button onClick={() => follow(note.path)}>Full note</Button>}
    </div>
    <div className="note-reading" ref={pane} tabIndex={0} role="region" aria-label="Note preview">
      {source ? <><small>Indexed body · open in Obsidian for full properties</small><pre>{note.body}</pre></> : <>
        {note.properties && <dl className="detail-fields">{Object.entries(note.properties).map(([key, value]) =>
          <div key={key}><dt>{key}</dt><dd>{Array.isArray(value) ? value.join(', ') : String(value)}</dd></div>)}</dl>}
        {content(note, fragment, notes, resolve, indexed, follow, preview)}
        {!!logs.length && <details>
          <summary>Reading history · {logs.length}</summary>
          <p>From the matching Reading Logs folder, by filename.</p>
          {logs.map(log => <p key={log.path}><Button variant="link" onClick={() => follow(log.path)}>{log.title} · {log.path.split('/').at(-1)}</Button></p>)}
        </details>}
      </>}
      <details><summary>Backlinks · {backlinks.length}</summary>
        {backlinks.map(item => <p key={item.path}><Button variant="link" onClick={() => follow(item.path)}>{item.title} · {item.path}</Button></p>)}
      </details>
    </div>
    <div className="mt-2 hidden [.library-area_&]:block">
      <Button variant="ghost" onClick={event => {
        const library = event.currentTarget.closest('.library-area')?.querySelector('.library-browser')
        const target = library?.querySelector<HTMLButtonElement>('.note-row[aria-pressed="true"]')
          ?? library?.querySelector<HTMLButtonElement>('.note-row')
          ?? library?.querySelector<HTMLInputElement>('input[type="search"]')
        target?.focus()
      }}>Return to Library results</Button>
    </div>
  </section>
}
