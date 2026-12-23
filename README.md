<img src="docs/screenshots/vault-keeper.png" width="88" height="88" align="right" alt="The Vault Keeper: an otter holding an olive vault door" />

# Talisman Vault

**A local Mac workspace for your Obsidian vault.** See what to work on today, browse Human notes, and follow Machine tasks and workflows back to the records that explain them.

[GitHub releases](https://github.com/talismanjt/talisman-vault/releases) · [v2.6.1 release notes](docs/releases/v2.6.1.md) · [v2.6.0 overview](docs/releases/v2.6.0.md) · [Development](docs/Development.md) · [MIT license](LICENSE)

![Talisman Vault Today dashboard with a recommended task and the latest brief, using synthetic vault data](docs/screenshots/today.png)

## What it does

| Workspace | What you can do |
| --- | --- |
| **Today & Health** | Choose a daily focus, grade a review or revisit a book. Pin topics and map tags to them. In Machine, choose a date to inspect tasks, activity and health evidence. |
| **Kanban** | Filter **Next**, **Now**, **Blocked**, and **Done** by project. Inspect a task, see its project workflow, and open the original note in Obsidian. |
| **Library** | Browse collections as cards or a table. Save searches, revisit recent notes, bookmark sources and follow links through Markdown and supported Base tables. Create or edit your notes in Obsidian and check for changes on return. |
| **Planner** | Capture with ⌘N. Use Board, List, Agenda, Week, Month, Timeline or Review. Schedule recurring work, set estimates and reminders, compare needs and wants and review dependencies. Preview batch changes and undo them from history. |
| **Human → Videos** | Keep local revisit and summary requests separate from recorded watches. Preview removal by Manila day. Compatible importers support **Removed watches → Undo removal** after restart. |
| **Operations** | Inspect a workflow on the canvas, browse scripts and documented schedules, and check dated run evidence. |
| **Knowledge graph** | Explore each workspace’s indexed notes, including isolates. Focus on a note to inspect direct links, shared neighbors and separate Graphify evidence. Check Project manifests in Machine for changes to indexed Markdown. |
| **Settings** | Configure appearance, notifications, backups, recovery and updates. **Profile** shows the GitHub CLI account or a blank profile when signed out. **Update** supports automatic checks. Syncing the source and installing a new build require confirmation. About shows the running build, offline help, release notes and licensing. Open with `⌘,`. |

Choose **Solid** in Appearance for an opaque window. Desktop Glass can reveal colors from other windows. Six light/dark wallpaper pairs work offline. Book covers and video thumbnails can contact external services. You can disable thumbnails in Videos.

`00 Human` stays read-only. Planner cards live under `01 Machine/Planner`. Watch removal changes Machine history, generated logs, the YouTube index and the importer's private recovery records. Keep recovery folders when moving a vault. The app never removes a watch from YouTube. Project Kanban and Operations are read-only. Optional daily or weekly backups require explicit confirmation; ZIP files are unencrypted.

## Install on macOS

1. Download and unzip the Apple silicon ZIP from the desired GitHub release.
2. Move **Talisman Vault.app** into Applications and open it. The Apple silicon bundle is ad hoc signed for local use; it is not notarized.
3. Click **Connect vault**, choose the vault root containing `00 Human` and `01 Machine`, then choose a task on Today. Use **Refresh vault** after changing notes in Obsidian.

The release bundles Electron; you do not need Node or pnpm to run it.

## Screenshots

<details>
<summary>Kanban and the task inspector</summary>

![Four Machine task lanes with a selected task and its workflow evidence](docs/screenshots/kanban.png)

</details>

<details>
<summary>Operations and documented workflow status</summary>

![Operations canvas with workflow trigger, definition, and reported run evidence](docs/screenshots/operations.png)

</details>

<details>
<summary>Personal planner in light mode</summary>

![Human planner with status lanes and a task card](docs/screenshots/planner.png)

</details>

Screenshots show the 2.0.0 local build with a synthetic demo vault.

## Run from source

Use Node 22.24.0 and pnpm 12.30.1. From this directory:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

## Project notes

- `electron/`: local reader and Electron main/preload.
- `shared/`: typed records and bounded IPC contract.
- `src/`: Stitch-styled React workspace.
- `tests/`: synthetic vault fixtures and desktop checks.

[Design](DESIGN.md) · [Architecture](docs/Architecture.md) · [Development and checks](docs/Development.md) · [Agent workflow](AGENTS.md) · [v1.0.0 notes](docs/releases/v1.0.0.md)

The Talisman Vault project in Obsidian retains decisions, tasks, daily activity and its project Graphify graph. The application repository has a separate code graph and excludes release outputs and private vault data.
