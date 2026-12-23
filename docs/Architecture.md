# Architecture

Modular Electron desktop application. Main process owns vault access; the sandboxed React/Vite renderer receives typed records and bounded commands through preload. Markdown files remain authoritative.

The first slice reads project tasks and dated intelligence records, shows them in Today and Kanban, and dispatches exact indexed paths to Obsidian. The release order and write boundaries live in the owning Machine project.

| Concern | Source and behavior |
|---|---|
| Task identity and status | Individual task note's full relative path, heading and frontmatter. The task index supplies ordering, even if its sections disagree with the note. |
| Workflow summary | The workflow README is documented evidence. A single same-project workflow is shown as project context; no task causality is inferred. |
| Brief | Newest valid dated brief. Its referenced review and connection notes are opened by known path. |
| Inventory | One main-process pass reads eligible Markdown and Base files, prioritizing active cards. It reuses unchanged records from the previous scan of the same canonical root. Limits: 512 KiB per document, 96 MiB total, 100,000 entries and 64 levels. Diagnostics surface incomplete scans. Hidden paths, templates, archive folders, obvious secret names, symlinks and hard links are excluded. |
| Library and maps | Shared indexed paths and link resolution across both workspaces. The reader renders inert elements, with up to four single-level embeds, 2,000 lines per main preview and 250 rows per supported Base view. The source tab shows the indexed body. Backlinks and direct graph links use Markdown prose. Optional project snapshots supplement the Machine map. |
| Planner | App-managed Markdown in `01 Machine/Planner/Human` and `01 Machine/Planner/Machine`. Only indexed IDs and revisions can be changed. Source paths and optional section anchors are separate. Project context uses the same task status and order as Kanban. Human sources and their checkboxes stay read-only. |
| Videos | Human video notes are indexed independently of Machine watch logs and summaries. The catalog joins by validated YouTube ID, preserves source links and distinct recorded watch days, and filters by authored tag links, frontmatter tags and import categories. Today uses the importer’s Asia/Manila day. Only videos with a logged watch request `i.ytimg.com` thumbnails; unlogged notes use local placeholders. Note text stays local. |
| Goal properties | Human planner records can carry a horizon, a dated personal goal separate from its due date, and editable topic tags. Obsidian source tags are indexed separately and remain read-only. |
| Reading shelf | Book notes under `00 Human/2 - Source Material/Books` (excluding reading logs) are indexed read-only with their frontmatter status and genre and a body author line. The renderer looks covers up by title and author at Open Library and hotlinks the image; nothing is downloaded into the vault. Offline, a missing cover or a failed request all show a local fallback. |
| Tidbits | Tagged Human notes, recorded video summaries and review prompts feed the picks for pinned topics. Refresh cycles the pick, and a preview dialog shows bounded note text as text, never HTML. Pinned topics stay a draft until Save stores them on this Mac. |
| Preferences | The chosen folder is persisted under Electron user data, outside the vault. The index is rebuilt in memory and rescanned on request. |

The renderer CSP allows images only from the app itself, `data:`, `i.ytimg.com` and `covers.openlibrary.org`, and network requests only to `openlibrary.org`. Book lookups send only the title and author.

Main restricts IPC to its own renderer. Planner commands validate the payload, derive the path from the workspace and UUID, and compare the note revision. Updates stage the new file and preserve the displaced revision in `01 Machine/Planner/Archive`; removals move the note into that archive. A conflict preserves the newer note and requires refresh. Path checks reject symlinks; Node’s path-based filesystem API does not guarantee confinement against concurrent structural changes to ancestor directories. Local persistence is separate from iCloud synchronization. Obsidian and YouTube links open through narrow IPC methods that validate known paths or IDs.

The macOS bundle identifies itself as `com.talismantimpac.talisman-vault`. Electron, the compiled app, fonts, and the YAML runtime ship inside it. Vault contents and the local vault selection are external to the bundle.

Settings use the authorized preload boundary for metadata measurements, local backup, repository status, releases, GitHub account state and notification delivery. Appearance and notification preferences persist on this Mac. The GitHub CLI owns browser authorization and credentials. The app returns validated identity fields to the renderer. Managed source setup validates the public clone before recording it. Backup uses an explicitly chosen destination outside the vault. Recovery accepts the recorded app-created ZIP, extracts into a new folder outside the vault and compares every extracted file with the archive before keeping it.

Planner writes are serialized. Per-workspace locks and an excluded `.recovery` journal protect publication. A removal receipt identifies a restorable archive. Restore checks the original bytes and refuses an occupied ID. Recovery runs before indexing; a conflicted workspace remains readable with edits paused. The post-write scan checks the expected ID and revision.

The compact board derives lane counts from the same filtered cards as the wide board. Container width controls lane visibility. A move or restore selects its destination using the saved record, and changing filters defaults to the first matching lane.

Video bookmarks use a vault-specific local storage key. The old profile-wide list has no vault identity. Only an explicit import copies IDs that match indexed videos; this preserves the original list and existing bookmarks.

The scheduler checks public stable release metadata anonymously and shares the settings operation lock. Legacy `install` preferences become `check`. A manual update requires native consent for sync and again for build and installation. The published tag must resolve to an ancestor of the clean, synchronized main branch with a matching package version. Build a fresh detached copy of that tag, then check the remote tag again. Before swapping, verify the staged code signature, bundle ID, product, versions, clean flag and embedded commit. Ad hoc signing alone cannot identify a publisher. Keep displaced bundles for recovery.
