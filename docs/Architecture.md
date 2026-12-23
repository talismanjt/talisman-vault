# Architecture

Modular Electron desktop application. Main process owns vault access; the sandboxed React/Vite renderer receives typed records and bounded commands through preload. Markdown files remain authoritative.

The first slice reads project tasks and dated intelligence records, shows them in Today and Kanban, and dispatches exact indexed paths to Obsidian. The release order and write boundaries live in the owning Machine project.

| Concern | Source and behavior |
|---|---|
| Task identity and status | Individual task note's full relative path, heading and frontmatter. The task index supplies ordering, even if its sections disagree with the note. |
| Workflow summary | The workflow README is documented evidence. A single same-project workflow is shown as project context; no task causality is inferred. |
| Brief | Newest valid dated brief. Its referenced review and connection notes are opened by known path. |
| Human | Local Markdown library. Templates, hidden directories, obvious secret files and symlink traversal are excluded. |
| Planner | App-managed Markdown records in `01 Machine/Planner/Human` and `01 Machine/Planner/Machine`. Original Human notes and imported checkboxes remain read-only. Only indexed planner IDs can be updated or removed. A read-only project selector reads `Context.md` purpose and `Tasks.md` groups from `01 Machine/Projects` in the main process. |
| Videos | Human video notes are indexed independently of Machine watch logs and summaries. The catalog joins by validated YouTube ID, preserves source links and distinct recorded watch days, and filters by authored tag links, frontmatter tags and import categories. Today uses the importer’s Asia/Manila day. Only videos with a logged watch request `i.ytimg.com` thumbnails; unlogged notes use local placeholders. Note text stays local. |
| Goal properties | Human planner records can carry a horizon, a dated personal goal separate from its due date, and editable topic tags. Obsidian source tags are indexed separately and remain read-only. |
| Reading shelf | Book notes under `00 Human/2 - Source Material/Books` (excluding reading logs) are indexed read-only with their frontmatter status and genre and a body author line. The renderer looks covers up by title and author at Open Library and hotlinks the image; nothing is downloaded into the vault. Offline, a missing cover or a failed request all show a local fallback. |
| Tidbits | Tagged Human notes, recorded video summaries and review prompts feed the picks for pinned topics. Refresh cycles the pick, and a preview dialog shows bounded note text as text, never HTML. Pinned topics stay a draft until Save stores them on this Mac. |
| Preferences | The chosen folder is persisted under Electron user data, outside the vault. The index is rebuilt in memory and rescanned on request. |

The renderer CSP allows images only from the app itself, `data:`, `i.ytimg.com` and `covers.openlibrary.org`, and network requests only to `openlibrary.org`. Book lookups send only the title and author.

Main restricts IPC to its own renderer. Planner commands validate the payload, derive the path from the workspace and UUID, and compare the note revision. Updates stage the new file and preserve the displaced revision in `01 Machine/Planner/Archive`; removals move the note into that archive. A conflict preserves the newer note and requires refresh. Path checks reject symlinks; Node’s path-based filesystem API does not guarantee confinement against concurrent structural changes to ancestor directories. Local persistence is separate from iCloud synchronization. Obsidian and YouTube links open through narrow IPC methods that validate known paths or IDs.

The macOS bundle identifies itself as `com.talismantimpac.talisman-vault`. Electron, the compiled app, fonts, and the YAML runtime ship inside it. Vault contents and the local vault selection are external to the bundle.

Settings use the authorized preload boundary for metadata measurements, local backup, repository status, releases, GitHub account state and notification delivery. Appearance and notification preferences persist on this Mac. The GitHub CLI owns browser authorization and credentials. The app returns validated identity fields to the renderer. Managed source setup validates the public clone before recording it. Backup uses an explicitly chosen destination outside the vault. Recovery accepts the recorded app-created ZIP, extracts into a new folder outside the vault and compares every extracted file with the archive before keeping it.

The scheduler shares the settings operation lock and can only check a connected checkout and the release. Reading legacy `install` preferences normalizes them to `check`. A manual update requires native consent for sync and again for build and installation. Before swapping a staged bundle, check its code signature, bundle ID, product, versions, clean flag and embedded commit against the selected clean checkout. Ad hoc signing alone cannot identify a publisher. Keep displaced bundles for recovery.
