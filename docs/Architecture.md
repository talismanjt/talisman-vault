# Architecture

Modular Electron desktop application. Main process owns vault access; the sandboxed React/Vite renderer receives typed records and bounded commands through preload. Markdown files remain authoritative.

The first slice reads project tasks and dated intelligence records, shows them in Today and Kanban, and dispatches exact indexed paths to Obsidian. The release order and write boundaries live in the owning Machine project.

| Concern | Source and behavior |
|---|---|
| Task identity and status | Individual task note's full relative path, heading and frontmatter. The task index supplies ordering, even if its sections disagree with the note. |
| Workflow summary | The workflow README is documented evidence. A single same-project workflow is shown as project context; no task causality is inferred. |
| Brief | Newest valid dated brief. Its referenced review and connection notes are opened by known path. |
| Human | Local Markdown library. Templates, hidden directories, obvious secret files and symlink traversal are excluded. |
| Planner | App-managed Markdown records in `01 Machine/Planner/Human` and `01 Machine/Planner/Machine`. Original Human notes and imported checkboxes remain read-only. Only indexed planner IDs can be updated or removed. |
| YouTube | Dated watch logs, linked video sources and saved summary notes merge by video ID. Thumbnails are requested from `i.ytimg.com`; note text stays local. |
| Preferences | The chosen folder is persisted under Electron user data, outside the vault. The index is rebuilt in memory and rescanned on request. |

Main restricts IPC to its own renderer. Planner commands validate the payload, derive the path from the workspace and UUID, and compare the note revision. Updates stage the new file and preserve the displaced revision in `01 Machine/Planner/Archive`; removals move the note into that archive. A conflict preserves the newer note and requires refresh. Path checks reject symlinks; Node’s path-based filesystem API does not guarantee confinement against concurrent structural changes to ancestor directories. Local persistence is separate from iCloud synchronization. Obsidian and YouTube links open through narrow IPC methods that validate known paths or IDs.

The macOS bundle identifies itself as `com.talismantimpac.talisman-vault`. Electron, the compiled app, fonts, and the YAML runtime ship inside it. Vault contents and the local vault selection are external to the bundle.

Settings use the same authorized preload boundary for metadata measurements, local backup, repository status, releases and notification delivery. Appearance and notification preferences persist on this Mac. Backup uses an explicitly chosen destination outside the vault. Source sync can only advance a clean checkout of the designated repository; release discovery does not run repository code or replace the installed bundle.
