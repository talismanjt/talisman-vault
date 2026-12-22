<img src="docs/screenshots/vault-keeper.png" width="88" height="88" align="right" alt="The Vault Keeper: an otter holding an olive vault door" />

# Talisman Vault

**A local Mac workspace for your Obsidian vault.** See what to work on today, browse Human notes, and follow Machine tasks and workflows back to the records that explain them.

[Published v1.0.0 download](https://github.com/talismanjt/talisman-vault/releases/tag/v1.0.0) · [v1.1.0 release notes](docs/releases/v1.1.0.md) · [Development](docs/Development.md)

![Talisman Vault Today dashboard with a recommended task and the latest brief, using synthetic vault data](docs/screenshots/today.png)

## What it does

| Workspace | What you can do in v1 |
| --- | --- |
| **Today** | Pick up a task marked **Now** or open review and connection notes from the latest dated Machine Intelligence brief. |
| **Kanban** | Filter **Next**, **Now**, **Blocked**, and **Done** by project. Inspect a task, see its project workflow, and open the original note in Obsidian. |
| **Human Library** | Browse read-only personal Markdown notes and use `⌘K` to find sources. |
| **Operations** | Inspect workflow status, schedule cadence, and reported runs from Machine notes. |

Obsidian Markdown remains the source of truth. The app reads vault records locally. Interactive graphs, task write-back, script execution, and live schedule controls are later milestones.

## Install on macOS

1. Download and unzip `Talisman-Vault-1.0.0-mac-arm64.zip` from the private release.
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

![Operations list with workflow schedule and recorded outcome in the inspector](docs/screenshots/operations.png)

</details>

Screenshots show the 1.1.0 visual refresh using a synthetic demo vault.

## Run from source

Use Node 22.24.0 and pnpm 12.30.1. From this directory:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

## Project notes

- `electron/`: local reader and Electron main/preload.
- `shared/`: typed read-only data contract.
- `src/`: Stitch-styled React workspace.
- `tests/`: synthetic vault fixtures and desktop checks.

[Design](DESIGN.md) · [Architecture](docs/Architecture.md) · [Development and checks](docs/Development.md) · [Agent workflow](AGENTS.md) · [v1.0.0 notes](docs/releases/v1.0.0.md)

The Talisman Vault project in Obsidian retains decisions, tasks, daily activity and its project Graphify graph. The application repository has a separate code graph and excludes release outputs and private vault data.
