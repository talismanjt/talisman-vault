# Talisman Vault

A local macOS desktop workspace for the TalismanTimpac Obsidian vault. The first slice is Today → Kanban → task details → Open in Obsidian.

## macOS release

Open **Talisman Vault** from `~/Applications` for the local 1.0.0 install. The Apple silicon build and ZIP are in `release/v1.0.0/` in this repository. This release is signed ad hoc for local use.

## Run from source

Use Node 22.24.0 and pnpm 12.30.1. From this directory:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Choose **Connect vault** and select `TalismanTimpac`, the folder containing `00 Human` and `01 Machine`. Open a Now task on Kanban and use the inspector to open its source in Obsidian. Use **Refresh vault** to pick up changes.

The first slice reads the Human library, Machine tasks, documented workflow status and the latest Machine Intelligence brief. The brief's review links are a dated sample, not a calculated full review queue. The app saves only the selected folder in its local user settings. Task write-back, live scheduling, graphs, and workflow execution are future milestones.

- `electron/`: local reader and Electron main/preload.
- `shared/`: typed read-only data contract.
- `src/`: Stitch-styled React workspace.
- `tests/`: synthetic vault fixtures and desktop checks.

- [Design](DESIGN.md)
- [Architecture](docs/Architecture.md)
- [Development](docs/Development.md)
