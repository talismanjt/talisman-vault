<p align="center">
  <img src="docs/screenshots/talisman.png" width="84" height="84" alt="Keystone: an olive V with a T cut into the center" />
</p>

<h1 align="center">Talisman Vault</h1>
<p align="center"><strong>Turn an Obsidian note into a plan for the week.</strong></p>
<p align="center">
  <a href="https://github.com/talismanjt/talisman-vault/releases/latest"><img src="docs/marketing/release.svg" alt="Latest public release: v2.14.0" /></a>
  <img src="docs/marketing/platform.svg" alt="macOS · Apple silicon" />
  <a href="LICENSE"><img src="docs/marketing/license.svg" alt="License: MIT" /></a>
</p>

**[Download 2.14.0 for Mac · Apple silicon](https://github.com/talismanjt/talisman-vault/releases/download/v2.14.0/Talisman-Vault-2.14.0-mac-arm64.zip)** · [Quick start](#quick-start) · [Product tour](docs/Tour.md) · [Help](docs/Help.md) · [Changelog](CHANGELOG.md)

Talisman Vault is a local Mac companion for Obsidian. Pick a focus, read the note that inspired it, and schedule a follow-up. Your original note stays in place. The card lives in a separate Markdown file you can inspect in your vault.

![Human Today shows a morning walk on Cedar Ridge, related field notes and a reading shelf against Emerald Peaks](docs/screenshots/today.png)

## What’s new in [2.14.0](https://github.com/talismanjt/talisman-vault/releases/tag/v2.14.0)

Open **Machine → Projects → Coding Projects** to [choose a project, link an existing one or create an empty board](docs/Help.md#check-project-progress). Switch between Kanban and To-dos. Planner shows the same project notes alongside your editable cards.

**Preview in the [2.15.0 source build](docs/releases/v2.15.0.md):** Add a card directly in a Planner lane and open its saved Markdown file in Obsidian. Machine Kanban also creates project task notes and moves them between statuses.

### Included from [2.13.0](https://github.com/talismanjt/talisman-vault/releases/tag/v2.13.0)

Explore rounded knowledge maps in both workspaces. Select a ring to follow its links and press `C` to center it at your current zoom.

### Included from [2.12.0](https://github.com/talismanjt/talisman-vault/releases/tag/v2.12.0)

Open **Settings → Update** to read release notes and download future updates without Git, Node.js or a GitHub account. You can cancel or retry a download. The app checks the ZIP’s size and SHA-256 checksum before you finish installation in Finder.

### Included from [2.11.0](https://github.com/talismanjt/talisman-vault/releases/tag/v2.11.0)

- **Find a video.** In [Human → Videos](docs/Help.md#manage-videos-and-watch-history), filter by six subjects and preview a clip before opening YouTube.
- **Save your take.** Record your opinion and watch status on this Mac for the current vault.
- **Correct watch history.** Remove one dated watch and undo it, even after restarting.

### Included from [2.10.2](https://github.com/talismanjt/talisman-vault/releases/tag/v2.10.2)

- **Plan with shared controls.** Switch views in compact windows and confirm card status changes with **Move**.
- **Follow a thread.** [Explore the full-workspace maps](docs/Help.md#explore-the-knowledge-graph), keep paths visible while panning, and return to the same note in List after reading.
- **Pick up where you left off.** Browse sources in Library, open a book’s history in Learning and [log a reading session in Obsidian](docs/Help.md#log-a-reading-session).
- **Scroll in Layered Glass.** Watch history and other lists no longer leave trails while scrolling.

> **Upgrading from 2.4.0?** If automatic installation is enabled, 2.4.0 can install the next release without asking. Choose **Settings → Update → Off** in 2.4.0 to decide when to upgrade. Newer releases change automatic installation to checks only and keep Off unchanged. [Upgrade guide](docs/Help.md#install-and-update)

## Quick start

1. **Get the app.** On an Apple silicon Mac, download the macOS ZIP and compare its SHA-256 checksum with the [release notes](https://github.com/talismanjt/talisman-vault/releases/tag/v2.14.0). Unzip it and move **Talisman Vault.app** into Applications. The app bundles Electron. Builds are ad hoc signed and lack Apple notarization.
2. **Choose a vault.** Talisman Vault expects two folders at the root: `00 Human` for your notes and `01 Machine` for project records and Planner data. Try a separate vault with one sample note before connecting your own.
3. **Find your note.** Choose **Connect vault**, select the parent folder, then open **Human → Library**. Choose **Plan a follow-up**, add a date and open **Planner → Week**.

**Updating from 2.11.0 or earlier?** Use the Mac ZIP above for this upgrade. Quit the app and keep the previous copy in a separate folder for rollback. Starting with 2.12.0, use [verified downloads in Settings](docs/Help.md#install-and-update) for future updates.

## Screenshots

Follow the fictional Field Guide vault from a morning walk to a finished map. The screenshots show version 2.7.0 running on Apple silicon.

### Keep the source beside the task

Read the route, follow a waypoint link or open the original in Obsidian. A linked card takes you back to the passage when it’s time to work.

![Library preview of the Cedar Ridge trail note, with a tip and a table of waypoints](docs/screenshots/library.png)

### Make time without moving the deadline

Give “Draw the trail map” two hours on Thursday. Check the rest of the week for overlaps, move a single repeat or preview a batch of changes before saving.

![Planner Week with time set aside for drawing the trail map after the walk](docs/screenshots/week.png)

### See why notes belong together

Focus on one note to inspect direct links and shared neighbors. Human and Machine each have their own map and searchable list. Notes with no links stay visible.

![Human knowledge graph focused on Cedar Ridge with evidence for its connection to Fern hollow](docs/screenshots/graph.png)

**[Continue the tour →](docs/Tour.md)** Explore a project task, compact planning and the same board in light and dark.

## What stays on your Mac

- **Your writing:** Human notes stay read-only in the app. Edit them in Obsidian. Planner cards live in `01 Machine/Planner/Human/` or `01 Machine/Planner/Machine/`. In 2.15.0, Machine Kanban writes to the selected project’s `Tasks/` folder and `Tasks.md`. Operations shows recorded evidence.
- **Coding projects:** In **Machine → Projects**, [link an existing project or create one](docs/Help.md#check-project-progress). Review its task notes as a board or list. Shortcuts live in `01 Machine/Coding Projects/` and point to the original project records.
- **Your history:** With a compatible importer, you can undo removal of dated Machine watch records. Your YouTube account history stays intact. Backup ZIPs are unencrypted and exclude hidden recovery records. [Recovery guide](docs/Help.md#back-up-and-recover)
- **Your connections:** GitHub sign-in is optional. In 2.7.0, public update checks and source setup work while signed out. Book covers and video thumbnails can contact external services. [Privacy and appearance](docs/Help.md#adjust-appearance-and-privacy)

Press `⌘K` to search, `⌘N` to capture a card and `⌘,` for Settings. In 2.7.0, open **About → Offline guide** for searchable help, even before connecting a vault.

## Build from source

Start a screen in `src/modules/<feature>` and expose it through `index.ts`. Connect its route in `src/app`. The shell, shared controls and local shadcn/ui components live in `src/components`. See [Architecture](docs/Architecture.md) and [Development](docs/Development.md) for the boundaries and checks.

Use Node.js 22.24.0 and pnpm 12.30.1. This checkout uses Electron 45, React 19, TypeScript 6, Vite 8, Tailwind CSS 4 and Radix-based shadcn/ui components. See [package.json](package.json) for exact versions.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Run `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:desktop` before submitting changes. `electron/` owns file access, `shared/` defines the contracts, `src/` renders the workspace, and `tests/` contains isolated fixtures and journeys.

[Contribute](CONTRIBUTING.md) · [Security](SECURITY.md) · [Development](docs/Development.md) · [Architecture](docs/Architecture.md) · [Design](DESIGN.md) · [Publishing](docs/Publishing.md)

Released under the [MIT license](LICENSE). Your vault content remains yours. Third-party software and fonts retain their own licenses.
