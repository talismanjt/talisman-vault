import { Fragment, type ReactNode } from 'react'

type LinkRenderer = (label: string, target: string) => ReactNode

// Only bundled help and release notes. Never pass a Markdown destination to
// the browser, render raw HTML, or load images. Unknown links keep their label.
function inline(text: string, link?: LinkRenderer) {
  const tokens = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[([^\]\n]+)\]\(([^()\n]+)\)|(⌘[A-Za-z,])/g
  const nodes: ReactNode[] = []
  let start = 0
  for (const match of text.matchAll(tokens)) {
    const [raw, code, strong, label, target, shortcut] = match
    nodes.push(text.slice(start, match.index))
    start = match.index + raw.length
    let content: ReactNode
    if (strong) content = <strong>{inline(strong, link)}</strong>
    else if (shortcut || (code && /^[⌘⌥⇧⌃]|^(Enter|Return|Esc|Escape|Tab|Space)$/.test(code))) content = <kbd>{shortcut || code}</kbd>
    else if (code) content = <code>{code}</code>
    else content = raw.startsWith('!') ? label : link?.(label, target) ?? label
    nodes.push(<Fragment key={match.index}>{content}</Fragment>)
  }
  nodes.push(text.slice(start))
  return nodes
}

export function SettingsMarkdown({ text, link }: { text: string; link?: LinkRenderer }) {
  const blocks: ReactNode[] = []
  const lines = text.trim().split(/\r?\n/)
  const item = /^([-*]|\d+\.)\s+(.+)/
  const heading = /^#{2,3}\s+(.+)/
  for (let i = 0; i < lines.length;) {
    const key = i
    const line = lines[i++].trim()
    if (!line) continue
    const title = heading.exec(line)
    if (title) {
      blocks.push(<h3 key={key}>{inline(title[1], link)}</h3>)
      continue
    }
    const first = item.exec(line)
    if (first) {
      const List = first[1].endsWith('.') ? 'ol' : 'ul'
      const items = [first[2]]
      while (i < lines.length && lines[i].trim()) {
        const next = item.exec(lines[i])
        if (next) {
          if (next[1].endsWith('.') !== (List === 'ol')) break
          items.push(next[2])
        } else if (/^\s/.test(lines[i])) items[items.length - 1] += ` ${lines[i].trim()}`
        else break
        i++
      }
      blocks.push(<List key={key}>{items.map((value, index) => <li key={index}>{inline(value, link)}</li>)}</List>)
      continue
    }
    let paragraph = line
    while (i < lines.length && lines[i].trim() && !item.test(lines[i]) && !heading.test(lines[i])) {
      paragraph += ` ${lines[i++].trim()}`
    }
    blocks.push(<p key={key}>{inline(paragraph, link)}</p>)
  }
  return <div className="settings-prose">{blocks}</div>
}
