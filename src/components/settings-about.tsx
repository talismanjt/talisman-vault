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
      <p>Use ⌘N to capture a card. Open a note or project task and choose <strong>Plan a follow-up</strong> to keep its link. Save edits to notes in Obsidian, then check for changes in Library.</p>
      <p>Week and Month show scheduled time. A deadline stays fixed when you move work. Use <strong>Repeating work</strong> to complete, move or skip a date. Done ends the whole series. Turn on scheduled alerts in Notifications and allow them in macOS. Leave the app open for timely alerts.</p>
      <p>List and Review let you preview a batch of up to 100 cards. Check hidden selections before confirming. Batch history offers Undo while those versions are still current.</p>
      <p>In Watch history, preview the selected Manila dates before removal. With a compatible importer, <strong>Removed watches</strong> can restore them after restart. Keep the importer recovery folder. Only Machine records change.</p>
      <p>Backup ZIPs are unencrypted. Choose a private destination outside the vault. Scheduling is optional and needs the app open. Recover to a separate folder and review the files before copying anything back.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Backups and recovery</summary>
      <p>In <strong>Storage &amp; Memory</strong>, choose <strong>Backup now</strong> and pick a folder outside the vault. The checked ZIP is unencrypted and excludes hidden, credential-like and generated files. It is not a full disk backup. Store it somewhere private and expand it into a separate folder before deciding what to restore.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Updating the app</summary>
      <p><strong>Vault &amp; Sync</strong> refreshes the local index. <strong>Profile</strong> shows the GitHub CLI account and can connect the source repository. Automatic checks leave the installed app unchanged. Choose <strong>Update</strong> to fetch the official source and fast-forward a clean checkout. Building and installing a newer version requires a second confirmation. The connected Obsidian vault stays unchanged.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Privacy and internet use</summary>
      <p>Notes are indexed on this Mac. Release checks use public GitHub metadata. Book covers and video thumbnails can contact Open Library and YouTube. Desktop Glass and Layered Glass can show colors from other windows. Choose Solid under Appearance for privacy.</p>
    </details>
    <details className="settings-disclosure">
      <summary>Troubleshooting</summary>
      <p>For missing notes, confirm the vault root, let iCloud download the affected files in Finder, and choose <strong>Refresh index</strong>. If a source does not open, open the same vault in Obsidian first. If release checks fail, check your connection and retry. You can check public releases while signed out.</p>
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
