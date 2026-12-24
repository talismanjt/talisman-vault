<p align="center">
  <img src="docs/screenshots/talisman.png" width="84" height="84" alt="Keystone: an olive V with a T cut into the center" />
</p>

<h1 align="center">Talisman Vault</h1>
<p align="center"><strong>Find the note. Remember the idea. Plan the next step.</strong></p>
<p align="center">
  <a href="https://github.com/talismanjt/talisman-vault/releases/latest"><img src="docs/marketing/release.svg" alt="Latest public release: v2.16.0" /></a>
  <img src="docs/marketing/platform.svg" alt="macOS · Apple silicon" />
  <a href="LICENSE"><img src="docs/marketing/license.svg" alt="License: MIT" /></a>
</p>

**[Download 2.16.0 for Mac · Apple silicon](https://github.com/talismanjt/talisman-vault/releases/download/v2.16.0/Talisman-Vault-2.16.0-mac-arm64.zip)** · **[Download the Obsidian starter](https://github.com/talismanjt/talisman-vault/releases/download/v2.16.0/Talisman-Starter-2.16.0.zip)**

[Quick start](#quick-start) · [Product tour](docs/Tour.md) · [Help](docs/Help.md) · [Changelog](CHANGELOG.md)

Talisman Vault is an open-source Mac companion for Obsidian. Use **Human** for reading, learning and personal plans. Switch to **Machine** to see project tasks, decisions and progress. Your original Human notes stay read-only. Planner saves separate Markdown files you can inspect in Obsidian.

**New here?** Choose **Try a starter vault** in the Mac app, or open the [13 fictional Lantern Bay notes](docs/Starter.md) in Obsidian. The starter works in its own folder without a plugin, account or AI service.

![Human Today in 2.16.0 offers the Lantern Bay starter guide, a thought capture shortcut and a book to resume](docs/screenshots/lantern-today.png)

## What’s new in 2.16.0

- **Today** suggests one action with its reason and source. Choose **Full dashboard** any time.
- **Search** with `⌘K` for a phrase inside a note, or type `>` to find an action.
- **[Memory](docs/Help.md#capture-and-review-thoughts)** saves thoughts on this Mac. Press `⌘⇧M` or save a passage from a note and come back to it tomorrow.
- **[Planner and Kanban](docs/releases/v2.15.0.md)** let you add a card in a lane, open its Markdown file and undo a move. Machine Kanban can create project tasks. If Obsidian has a newer edit, [review the conflict](docs/Help.md#check-project-progress) before retrying.
- **[OpenCode and MCP](docs/OpenCode.md)** can use a short, cited handoff from one Machine project. Review the text, then copy it or explicitly share a read-only snapshot.

## Quick start

1. **Get the app.** On an Apple silicon Mac, compare the app ZIP’s SHA-256 checksum with the [published checksums](https://github.com/talismanjt/talisman-vault/releases/tag/v2.16.0). Unzip it and move **Talisman Vault.app** into Applications. Builds are ad hoc signed and lack Apple notarization.
2. **Choose a vault.** Select **Try a starter vault** and choose a folder outside your existing vaults. The app includes the sample. To use your own notes, select **Connect vault** and choose the folder containing `00 Human` and `01 Machine`.
3. **Find a passage.** In the starter’s Human workspace, press `⌘K` and search for `amber sundials`. Open **West wall at dusk**. Select a sentence and choose **Save to Memory**, or **Plan a follow-up** to schedule it.

> **Upgrading from 2.4.0?** If automatic installation is enabled, 2.4.0 can install the next release without asking. Choose **Settings → Update → Off** in 2.4.0 to decide when to upgrade. Newer releases change automatic installation to checks only and keep Off unchanged. [Upgrade guide](docs/Help.md#install-and-update)

**Updating from 2.11.0 or earlier?** Use the Mac ZIP above for this upgrade. Quit the app and keep the previous copy in a separate folder for rollback. Starting with 2.12.0, use [verified downloads in Settings](docs/Help.md#install-and-update) for future updates.

## Screenshots

The [tour](docs/Tour.md) starts with passage search and Memory in 2.16.0. The Field Guide screenshots below show version 2.7.0 running on Apple silicon.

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

## Where your data goes

- **In your vault:** Edit Human notes in Obsidian. Planner cards live in `01 Machine/Planner/Human/` or `01 Machine/Planner/Machine/`. From 2.15.0, Machine Kanban writes to the selected project’s `Tasks/` folder and `Tasks.md`. Your vault’s sync settings apply.
- **In your app profile:** Memory uses local plain text, separate for each workspace and vault location. Vault ZIP backups exclude thoughts and shared snapshots. Protect your Mac account and backups.
- **Shared by you:** Copying puts text on the system clipboard. The optional MCP helper reads only snapshots you export for one vault. A connected client can send results to its provider. [Review and revoke sharing](docs/Help.md#share-a-project-handoff).
- **Coding projects:** In **Machine → Projects**, [link an existing project or create one](docs/Help.md#check-project-progress). Review its task notes as a board or list. Shortcuts live in `01 Machine/Coding Projects/` and point to the original project records.
- **Your history:** With a compatible importer, you can undo removal of dated Machine watch records. Your YouTube account history stays intact. Backup ZIPs are unencrypted and exclude hidden recovery records. [Recovery guide](docs/Help.md#back-up-and-recover)
- **Your connections:** GitHub sign-in is optional. Public update checks and source setup work while signed out. Book covers and video thumbnails can contact external services. [Privacy and appearance](docs/Help.md#adjust-appearance-and-privacy)

Press `⌘K` to search, `⌘N` to capture a card and `⌘,` for Settings. Open **About → Offline guide** for searchable help, even before connecting a vault.

## Build from source

Use Node.js 22.24.0 and pnpm 12.30.1. This checkout uses Electron 45, React 19, TypeScript 6, Vite 8, Tailwind CSS 4 and Radix-based shadcn/ui components. See [package.json](package.json) for exact versions.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Run `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:desktop` before submitting changes. `electron/` owns file access, `shared/` defines the contracts, `src/` renders the workspace, and `tests/` contains isolated fixtures and journeys.

[Contribute](CONTRIBUTING.md) · [Security](SECURITY.md) · [Development](docs/Development.md) · [Architecture](docs/Architecture.md) · [Design](DESIGN.md) · [Publishing](docs/Publishing.md)

Released under the [MIT license](LICENSE). Your vault content remains yours. Third-party software and fonts retain their own licenses.
