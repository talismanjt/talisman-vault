import { ExternalLink } from 'lucide-react'
import changelog from '../../../CHANGELOG.md?raw'
import projectLicense from '../../../LICENSE?raw'
import { version as candidate } from '../../../package.json'
import type { AboutLink, AppInfo } from '../../../shared/contracts.js'
import talisman from '@/assets/talisman.svg'
import { SettingsMarkdown } from './settings-markdown'
import { Button } from '@/components/ui/button'

// Only official tag links in the newest-first changelog establish publication
// offline. A bundled note alone is not evidence of a public release.
const publicTag = /\(https:\/\/github\.com\/talismanjt\/talisman-vault\/releases\/tag\/v(\d+\.\d+\.\d+)\)/g
const publishedAtBuild = Array.from(changelog.matchAll(publicTag), match => match[1])
function availability(version: string, latest?: string) {
  if (publishedAtBuild.includes(version) || version === latest?.replace(/^v/, '')) return 'Published'
  return version === candidate ? 'Release candidate' : 'Local build'
}

const releaseNotes = Object.entries(import.meta.glob<string>('../../../docs/releases/v*.md', {
  eager: true, import: 'default', query: '?raw',
})).map(([path, text]) => ({
  version: path.split('/').at(-1)!.slice(1, -3),
  text: text.replace(/^#[^\n]*\n+/, '').trim(),
})).sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))

function platformLabel({ platform, arch }: AppInfo) {
  if (platform === 'darwin') return arch === 'arm64' ? 'macOS · Apple silicon (arm64)'
    : arch === 'x64' ? 'macOS · Intel (x64)' : `macOS · ${arch}`
  return `${platform === 'win32' ? 'Windows' : platform === 'linux' ? 'Linux' : platform} · ${arch}`
}

export function AboutIdentity({ info, latest }: { info: AppInfo | null | undefined; latest?: string }) {
  return <section className="settings-panel">
    <div className="settings-about-brand">
      <img src={talisman} width={60} height={60} alt="" />
      <div>
        <h2>Talisman Vault</h2>
        <p className="muted">A local Obsidian companion for deciding what to do today, revisiting Human notes, and tracing Machine work to its sources.</p>
      </div>
    </div>
    <dl className="settings-values">
      <div><dt>{info?.packaged && !info.pendingRestart ? 'Installed version' : 'Running version'}</dt>
        <dd>{info?.version ?? (info === null ? 'Unavailable' : 'Reading…')}</dd></div>
      {info && <>
        <div><dt>Build</dt><dd>{availability(info.version, latest)} · {info.packaged ? 'Packaged app' : 'Source checkout'}</dd></div>
        <div><dt>Platform</dt><dd>{platformLabel(info)} · Electron {info.electron}</dd></div>
      </>}
      <div><dt>Latest public release at build time</dt><dd>{publishedAtBuild.length ? `v${publishedAtBuild[0]}` : 'Not recorded'}</dd></div>
    </dl>
  </section>
}

export function AboutNotes({ version, latest }: { version?: string; latest?: string }) {
  return <section className="settings-panel">
    <h2>Release notes</h2>
    <p className="muted">These notes describe each version when it was built. For current instructions, use the offline guide above.</p>
    {version && !releaseNotes.some(note => note.version === version) && <p className="muted">No bundled notes match the running version.</p>}
    {releaseNotes.map(note => <details key={note.version} id={`release-${note.version}`} className="settings-disclosure">
      <summary>v{note.version} · {availability(note.version, latest)}{note.version === version ? ' · Running' : ''}</summary>
      <SettingsMarkdown text={note.text} link={releaseLink} />
    </details>)}
  </section>
}

function releaseLink(label: string, target: string) {
  const note = releaseNotes.find(item => target === `v${item.version}.md`)
  if (!note) return label
  return <Button variant="link" type="button" onClick={() => {
    const disclosure = document.getElementById(`release-${note.version}`)
    if (!(disclosure instanceof HTMLDetailsElement)) return
    disclosure.open = true
    disclosure.querySelector('summary')?.focus()
    disclosure.scrollIntoView({ block: 'start' })
  }}>{label}</Button>
}

export function AboutCredits({ packaged, busy, onOpen }: {
  packaged?: boolean
  busy: boolean
  onOpen: (link: AboutLink) => void
}) {
  return <section className="settings-panel">
    <h2>License and acknowledgments</h2>
    <p className="muted">Talisman Vault is licensed under MIT. The source repository is public.</p>
    <details className="settings-disclosure">
      <summary>Read the MIT project license</summary>
      <pre>{projectLicense}</pre>
    </details>
    <p>Built with Electron and Chromium, React, Radix UI, shadcn/ui, Tailwind CSS, Lucide, and YAML. The app bundles the Commissioner, Red Hat Display and Red Hat Mono fonts.</p>
    <div className="settings-actions">
      <Button disabled={busy} onClick={() => onOpen('repository')}>Open GitHub repository <ExternalLink aria-hidden="true" /></Button>
      {packaged && <>
        <Button disabled={busy} onClick={() => onOpen('dependencies')}>Dependency licenses</Button>
        <Button disabled={busy} onClick={() => onOpen('electron')}>Electron license</Button>
      </>}
      <Button disabled={busy} onClick={() => onOpen('chromium')}>Chromium notices</Button>
    </div>
    {packaged === false && <p className="muted">The macOS distribution includes the Electron license and compiled dependency notices as offline files.</p>}
  </section>
}
