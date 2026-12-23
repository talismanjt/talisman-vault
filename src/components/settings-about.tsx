import { ExternalLink } from 'lucide-react'
import projectLicense from '../../LICENSE?raw'
import type { AboutLink, AppInfo } from '../../shared/contracts.js'
import keeper from '../assets/vault-keeper.svg'
import { Button } from './ui/button'

const releaseNotes = Object.entries(import.meta.glob<string>('../../docs/releases/v*.md', {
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

export function AboutIdentity({ info }: { info: AppInfo | null | undefined }) {
  return <section className="settings-panel">
    <div className="settings-about-brand">
      <img src={keeper} width={60} height={60} alt="Vault Keeper, an otter holding a vault door" />
      <div>
        <h2>Talisman Vault</h2>
        <p className="muted">A local Obsidian companion for deciding what to do today, revisiting Human notes, and tracing Machine work to its sources.</p>
      </div>
    </div>
    <dl className="settings-values">
      <div><dt>Installed version</dt><dd>{info?.version ?? (info === null ? 'Unavailable' : 'Reading…')}</dd></div>
      {info && <>
        <div><dt>Platform</dt><dd>{platformLabel(info)}</dd></div>
        <div><dt>Build</dt><dd>{info.packaged ? 'Packaged app' : 'Source checkout'} · Electron {info.electron}</dd></div>
      </>}
    </dl>
  </section>
}

export function AboutNotes({ version }: { version?: string }) {
  const current = releaseNotes.find(notes => notes.version === version)
  const other = releaseNotes.filter(notes => notes !== current)
  return <section className="settings-panel">
    <h2>Release notes</h2>
    <p className="muted">These notes ship with the app and may describe local builds that were never published on GitHub.</p>
    {current
      ? <ReleaseNotes key={current.version} version={current.version} text={current.text} installed />
      : <p className="muted">No bundled notes match the installed version.</p>}
    {other.map(notes => <ReleaseNotes key={notes.version} {...notes} />)}
  </section>
}

function ReleaseNotes({ version, text, installed }: { version: string, text: string, installed?: boolean }) {
  return <details className="settings-disclosure">
    <summary>v{version}{installed ? ' · Installed version' : ''}</summary>
    <pre className="settings-release-text">{text}</pre>
  </details>
}

export function AboutGuide() {
  return <section className="settings-panel">
    <h2>Offline guide</h2>
    <p className="muted">No internet connection or connected vault is required to read this guide.</p>
    <details className="settings-disclosure">
      <summary>Getting started</summary>
      <p>Choose the Obsidian vault root containing <code>00 Human</code> and <code>01 Machine</code>. Open Today to choose a next action, or press <kbd>⌘K</kbd> to find an indexed note. Choose <strong>Open in Obsidian</strong> to work in the original note.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Human and Machine boundaries</summary>
      <p><strong>Human</strong> is the owner’s library. Talisman Vault does not modify its original notes. Editing a planner card changes a separate Markdown record in <code>01 Machine/Planner</code>. The project board and workflow canvas reflect recorded evidence; viewing them does not run workflows.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Backups and recovery</summary>
      <p>In <strong>Storage &amp; Memory</strong>, choose <strong>Backup now</strong> and pick a folder outside the vault. The checked ZIP is unencrypted and excludes hidden, credential-like and generated files. It is not a full disk backup. Store it somewhere private and expand it into a separate folder before deciding what to restore.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Updating the app</summary>
      <p><strong>Vault &amp; Sync</strong> refreshes the index of files available on this Mac; it does not manage iCloud. <strong>Profile</strong> shows the GitHub CLI account, or a blank profile when signed out, and can connect the source repository. <strong>Update</strong> fetches the official source repository, fast-forwards only a clean checkout and, after confirmation, builds and installs a newer version on this Mac. The connected Obsidian vault is never changed. Automatic checks and optional automatic installs run from Settings → Update. A published GitHub release is a label for a version; the app installs from your local source checkout.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Privacy and internet use</summary>
      <p>Notes are indexed on this Mac. The app does not send their text with release checks or thumbnail requests. Video thumbnails may contact YouTube. Opening a link hands it to Obsidian or your browser; checking releases uses your existing GitHub CLI sign-in.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Troubleshooting</summary>
      <p>For missing notes, confirm the vault root, let iCloud download the affected files in Finder, and choose <strong>Refresh index</strong>. If a source does not open, open the same vault in Obsidian first. If release checks fail, confirm GitHub CLI is installed and signed in; the source repository is public.</p>
    </details>
  </section>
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
