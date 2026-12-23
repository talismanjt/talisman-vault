<img src="docs/screenshots/vault-keeper.png" width="88" height="88" align="right" alt="The Vault Keeper: an otter holding an olive vault door" />

# Talisman Vault

**A local Mac workspace for your Obsidian vault.** See what to work on today, browse Human notes, and follow Machine tasks and workflows back to the records that explain them.

[GitHub releases](https://github.com/talismanjt/talisman-vault/releases) · [v2.3.0 release notes](docs/releases/v2.3.0.md) · [Development](docs/Development.md) · [MIT license](LICENSE)

![Talisman Vault Today dashboard with a recommended task and the latest brief, using synthetic vault data](docs/screenshots/today.png)

## What it does

| Workspace | What you can do |
| --- | --- |
| **Today & Health** | Start with an overview of Human’s daily goals, refreshable tidbits from tagged notes, today’s recorded watches and a suggested reading shelf with online book covers; switch to Machine for current project work and dated health evidence. |
| **Kanban** | Filter **Next**, **Now**, **Blocked**, and **Done** by project. Inspect a task, see its project workflow, and open the original note in Obsidian. |
| **Human Library** | Browse read-only personal Markdown notes and use `⌘K` to find sources. |
| **Planner** | Create, edit, move and archive tasks, goals, projects, needs, wants and things. Link Human notes or create separate cards from source checkboxes. A project selector shows each Machine project's purpose and Now/Next/Blocked/Done groups, read-only. |
| **Human → Videos** | Browse Human video notes and Machine’s dated watch records. Filter by Obsidian tags, creator, date range or summary, bookmark a video, open the source, and preview removing selected watch records. |
| **Operations** | Explore a workflow’s trigger, definition and reported run evidence on a node canvas. |
| **Knowledge graph** | Explore links among indexed notes in each workspace. |
| **Settings** | Configure appearance, notifications, backups, recovery and updates. **Profile** shows the GitHub account detected from the GitHub CLI, with a blank profile when signed out, and can connect the source repository. **Update** fetches the source repository and installs a newer build from it, with optional automatic checks or installs. About shows the running build, offline help, release notes and licensing. Open with `⌘,`. |

Book covers and video thumbnails load from the internet when available and always fall back to local placeholders; no images are added to the vault. Obsidian Markdown remains the source of truth. Planner changes are restricted to `01 Machine/Planner`; remove archives a copy outside the active boards. `00 Human` stays read-only. The project Kanban and scheduler integration still use recorded evidence; they do not run scripts or modify schedules.

## Install on macOS

1. Download and unzip `Talisman-Vault-1.0.0-mac-arm64.zip` from the release.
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
