import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { baseViewNames, evaluateBase } from '../../../shared/base-tables'
import type { VaultNote, VaultSnapshot } from '../../../shared/contracts'
import { createLinkResolver, linkedTargets } from '../../../shared/graph'
import { useAttachmentPreview } from './attachment-preview'
import { inlineTokens, previewLines, tableCells, type ReaderLine } from './reader-markdown'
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

const callout = /^\[!([\w-]+)\][+-]?\s*/
const headings = ['h3', 'h4', 'h5', 'h6'] as const

// Render a small, inert subset. No HTML injection, URL loading, or plugin execution.
function content(note: VaultNote, fragment: string, notes: VaultNote[], resolve: ReturnType<typeof createLinkResolver>,
  indexed: Map<string, VaultNote>, follow: Follow, preview?: ReturnType<typeof useAttachmentPreview>): ReactNode {
  const embedded = !preview
  if (/\.base$/i.test(note.path)) return <BaseTable base={note} context={note} view={fragment} notes={notes} indexed={indexed} follow={follow} />
  const { lines, truncated } = previewLines(note.body, fragment, embedded ? 80 : 2000)
  if (!lines.length) return <p>Section unavailable. Open the full note or check its source.</p>
  // The inspector already supplies the document's level-two title.
  const first = lines.find(line => line.code || line.text.trim())
  const skipTitle = !fragment && !first?.quoted && first?.heading?.depth === 1 && first.heading.title === note.title
  const hasRoot = lines.some(line => (!skipTitle || line !== first) && !line.quoted && line.heading?.depth === 1)
  let embeds = 0
  let images = 0
  // The physical line limit alone cannot bound a single line full of links.
  let tokensLeft = 8192
  function inline(text: string) {
    const nodes: ReactNode[] = []
    const marks: { delimiter: string; pos: number }[] = []
    let last = 0
    for (const match of text.matchAll(inlineTokens)) {
      if (--tokensLeft < 0) break
      const [raw, , code, wiki, label, angle, destination] = match
      const key = match.index
      if (key > last) nodes.push(text.slice(last, key))
      last = key + raw.length
      if (raw.startsWith('`')) nodes.push(code === undefined ? raw : <code key={key}>{code}</code>)
      else if (raw.startsWith('\\')) nodes.push(raw.slice(1))
      else if (raw.startsWith('*') || raw.startsWith('_')) {
        const before = text[key - 1] ?? ''
        const after = text[last] ?? ''
        const open = marks.at(-1)
        if (raw.startsWith('_') && /\w/.test(before) && /\w/.test(after)) nodes.push(raw)
        else if (open?.delimiter === raw && before.trim()) {
          marks.pop()
          const Tag = raw.length === 2 ? 'strong' : 'em'
          const children = nodes.splice(open.pos)
          nodes.push(<Tag key={key}>{children.slice(1)}</Tag>)
        } else {
          if (after.trim() && marks.length < 4) marks.push({ delimiter: raw, pos: nodes.length })
          nodes.push(raw)
        }
      } else {
        const markdown = angle ?? destination
        const [target, alias] = wiki ? wiki.replaceAll('\\|', '|').split('|') : [markdown]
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

  function blocks(group: ReaderLine[], quoted = false): ReactNode[] {
    const output: ReactNode[] = []
    let i = 0
    function list(): ReactNode {
      const key = i
      const { start, indent } = group[i].item!
      const List = start === undefined ? 'ul' : 'ol'
      const children: ReactNode[] = []
      while (group[i]?.item && group[i].quoted === quoted) {
        const item = group[i].item!
        if (item.indent !== indent || (item.start === undefined) !== (start === undefined)) break
        const index = i++
        const label = inline(item.text)
        while (group[i] && group[i].quoted === quoted && !group[i].code && !group[i].heading &&
          !group[i].item && !group[i].embed && group[i].text.startsWith(' '.repeat(indent + 1)) && group[i].text.trim()) {
          label.push(<Fragment key={`wrap:${i}`}> {inline(group[i].text.trim())}</Fragment>)
          i++
        }
        const nested: ReactNode[] = []
        while (group[i]?.item && group[i].quoted === quoted && group[i].item!.indent > indent) nested.push(list())
        children.push(<li key={index} className={item.checked === undefined ? undefined : 'reader-task'}>
          {item.checked === undefined ? label : <SourceTask checked={item.checked}>{label}</SourceTask>}
          {nested}
        </li>)
      }
      return <List key={key} start={start}>{children}</List>
    }

    function tableHeader(index: number) {
      const next = group[index + 1]
      if (!next || next.quoted !== quoted || next.code || !next.text.includes('---') || !group[index].text.includes('|')) return
      const divider = tableCells(next.text)
      if (!divider.length || !divider.every(cell => /^:?-{3,}:?$/.test(cell))) return
      const header = tableCells(group[index].text)
      if (header.length === divider.length) return header
    }

    while (i < group.length) {
      const key = i
      const line = group[i]
      const { text, heading, embed } = line
      if (line.quoted && !quoted) {
        const title = !line.code && callout.exec(text)
        i++
        while (group[i]?.quoted && (group[i].code || !callout.test(group[i].text))) i++
        output.push(<blockquote key={key} className={title ? 'reader-callout' : undefined}>
          {title && <div className="reader-callout-title">
            <strong>{title[1]}</strong> {inline(text.slice(title[0].length))}
          </div>}
          {blocks(group.slice(title ? key + 1 : key, i), true)}
        </blockquote>)
      } else if (line.code) {
        if (line.code === 'open') i++
        const start = i
        const kind = line.code === 'indented' ? 'indented' : 'body'
        while (group[i]?.code === kind && group[i].quoted === quoted) i++
        output.push(<pre key={key}><code>{group.slice(start, i).map(row => row.text).join('\n')}</code></pre>)
        if (group[i]?.code === 'close') i++
      } else if (!text.trim()) i++
      else if (heading) {
        i++
        if (skipTitle && line === first) continue
        const level = Math.max(3, heading.depth + (hasRoot ? 2 : 1))
        const Heading = headings[Math.min(level - 3, 3)]
        output.push(<Heading key={key} aria-level={level} data-depth={heading.depth}>{inline(heading.title)}</Heading>)
      } else if (line.item) output.push(list())
      else if (embed && !imageName.test(embed) && !embedded && embeds++ < 4) {
        i++
        let anchor = ''
        const target = resolve(note.path, embed, value => { anchor = value })
        const source = target.status === 'resolved' && indexed.get(target.path)
        if (!source || source.path === note.path) output.push(<p key={key}>{inline(text)} · Embed unavailable</p>)
        else if (/\.base$/i.test(source.path)) {
          output.push(<BaseTable key={key} base={source} view={anchor} context={note} notes={notes} indexed={indexed} follow={follow} />)
        } else output.push(<section className="reader-inset" key={key}>
          <Button variant="link" onClick={() => follow(source.path, anchor)}>{source.title}</Button>
          {content(source, anchor, notes, resolve, indexed, follow)}
        </section>)
      } else {
        const header = tableHeader(i)
        if (header) {
          i += 2
          const rows: string[][] = []
          while (group[i] && group[i].quoted === quoted && !group[i].code) {
            const row = tableCells(group[i].text)
            if (!row.length) break
            rows.push(row)
            i++
          }
          output.push(<div className="reader-table" tabIndex={0} key={key}>
            <table><thead><tr>{header.map((cell, j) => <th scope="col" key={j}>{inline(cell)}</th>)}</tr></thead>
              <tbody>{rows.map((row, n) => <tr key={n}>{row.map((cell, j) => <td key={j}>{inline(cell)}</td>)}</tr>)}</tbody>
            </table>
          </div>)
          continue
        }
        i++
        while (!embed && i < group.length) {
          const next = group[i]
          if (!next.text.trim() || next.quoted !== quoted || next.code || next.heading || next.embed || next.item || tableHeader(i)) break
          i++
        }
        output.push(<p key={key}>{group.slice(key, i).map(({ text }, j) =>
          <Fragment key={j}>{j > 0 && (group[key + j - 1].text.endsWith('  ') ? <br /> : ' ')}{inline(text.trim())}</Fragment>)}</p>)
      }
    }
    return output
  }
  const output = blocks(lines)
  if (truncated || tokensLeft < 0) output.push(<p key="more">Preview limit reached. Open the source for the rest.</p>)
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
  const logs = snapshot.readingLogs?.filter(log => log.bookPath === note.path) ?? []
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
      <Button variant="ghost" data-source={source} onClick={() => setSource(!source)}>{source ? 'Reading view' : 'Source'}</Button>
      {fragment && <Button onClick={() => follow(note.path)}>Full note</Button>}
    </div>
    <div className="note-reading" data-raw={source} ref={pane} tabIndex={0} role="region" aria-label="Note preview">
      <div className="reader-measure">
        {source ? <><small>Indexed body · open in Obsidian for full properties</small><pre>{note.body}</pre></> : <>
          {content(note, fragment, notes, resolve, indexed, follow, preview)}
          {!!logs.length && <details>
            <summary>Reading history · {logs.length}</summary>
            {logs.map(log => <p key={log.path}>
              <Button variant="link" title={log.path} onClick={() => follow(log.path)}>
                {log.date || 'Undated'}{log.pages && ` · Pages: ${log.pages}`} · {log.path.split('/').at(-1)}
              </Button>
              {log.match === 'folder' && <small className="muted"> · Folder-only match</small>}
            </p>)}
          </details>}
        </>}
        <details><summary>Backlinks · {backlinks.length}</summary>
          {backlinks.map(item => <p key={item.path}><Button variant="link" onClick={() => follow(item.path)}>{item.title} · {item.path}</Button></p>)}
        </details>
      </div>
    </div>
    <div className="reader-results-return">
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
