# Architecture

## Today, search and Memory

`SimpleToday` reuses the Planner projection and local calendar day. It ranks actionable goals and deadlines, current Machine tasks, active cards, reviews and recent sources. It deduplicates by source and skips a locked Planner. Full dashboards load on demand. The mode preference is scoped to the vault and workspace.

`shared/recall.ts` builds an in-memory search index on first use. The workspace supplies eligible documents, cards and thoughts. Expanding the search adds eligible records from the other workspace while keeping its thoughts and personal cards out. The return position includes the original workspace, query, scope, limit and result identity. Ambiguous headings fall back to the note.

`electron/profile-memory.ts` keeps plain JSON under `memory/<vaultId>/<workspace>.json` in the canonical app profile. The ID derives from the vault path. The store checks ownership, permissions, file identity, schema, size and revisions. It serializes local changes and publishes a complete staged file. It provides no encryption or cloud sync. A source reference carries a relative note path and an optional heading or block. Planner can use that reference without copying the thought.

## Starter and project sharing

`electron/starter.ts` verifies the 13 packaged Markdown files by path and digest before creating a new `Talisman Starter` folder. A collision stops creation. On failure, cleanup checks file identity and contents before removing an example. A partial directory may remain for manual review.

`shared/handoff.ts` selects a single indexed Machine project’s purpose, open tasks and dated records. `electron/briefs.ts` reconstructs the selected Markdown from a fresh Machine inventory before clipboard copy or confirmed export. Clipboard use is independent of the export store.

The separate `project-briefs/<vaultId>/briefs.json` contains only confirmed snapshots. `integrations/talisman-briefs.mjs` is a standalone Node stdio process. It reopens and validates that one file for each tool call. A replacement changes the snapshot ID. Settings requests metadata across stores only on demand and can revoke one ID without opening its vault. See [OpenCode](OpenCode.md) for client permissions and retention.

## Coding projects

`electron/projects.ts` resolves `kind: coding-project` shortcuts in `01 Machine/Coding Projects/` against indexed project folders and their full Context links. A shortcut adds membership to the existing project. Kanban, To-dos and Planner reference the same ordered notes. The Machine board remembers explicit choices by vault; a direct task jump temporarily reveals the task's owner.

`electron/coding-projects.ts` handles confirmed links and new records separately from Planner. Native folder selection returns an opaque token and a display name. The association stays in the local profile. It grants no checkout access to the renderer. The main process refreshes the inventory after creation. Graph generation remains external.

## Board writes

Planner saves return the exact card ID after a verified rescan. Duplicate titles can coexist. New cards have a title alias for Obsidian while their UUID filenames remain stable. The receipt opens the indexed card and the source action opens the linked note. Undo on a Planner move uses the saved card’s revision.

New archived revisions keep the original bytes under `Archive/<workspace>/` with a `.md.txt` suffix. Obsidian indexes the active Markdown note once. The backup ZIP includes the text copies as attachments. Restoration and batch Undo check the same receipt IDs and revisions for both the current suffix and legacy `.md` archives. Two matches for a single archive ID require review. Older clients lack support for restoring the new copies. No existing archive is renamed.

`electron/project-tasks.ts` accepts only create, move and latest-move Undo for the connected vault. It checks the project, available task names and original file revisions against a new scan. `electron/task-markdown.ts` patches the status scalar and relocates one unambiguous index item, retaining its alias. A new task gets a readable filename and links to its project and index. The renderer receives a random Undo handle; the original bytes stay in main-process memory.

On rejection, `ProjectBoard` remembers the submitting control. A layout effect runs once React has enabled the form. It restores focus only if the page body has focus, falling back to task search outside a dialog when the original control is unavailable. Planner resolves the saved card by ID in a layout effect after rendering the destination lane. Both boards preserve focus if the user selected another control during the save.

`electron/task-journal.ts` stages the pair beside the destinations under a Projects directory lock. A private profile journal records paths, identities and hashes. The index is published first so an interrupted creation can roll back without deleting a task. On reconnect, verified complete pairs are kept and incomplete pairs are rolled back. A conflicting external edit pauses project writes for review. The two files can be visible at different stages to an external reader; this is local recovery, not a distributed lock across sync clients.

## Application boundaries

Modular Electron desktop application. Main process owns vault access; the sandboxed React/Vite renderer receives typed records and bounded commands through preload. Markdown files remain authoritative.

Today, Library, Planner and the maps share the main process inventory. The renderer can request an indexed source in Obsidian and create a separate follow-up. The [user guide](Help.md) explains which actions change files.

| Concern | Source and behavior |
|---|---|
| Learning | `electron/books.ts` builds ordered reading logs using the existing inventory. The template’s opening book link takes precedence over incidental references. Ambiguous and unresolved logs remain available in All logs. Only a unique linkless folder match gets the legacy label. The renderer compares new, linked paths from the same vault after an Obsidian handoff. No session store or new write command is involved. |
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

Settings use the authorized preload boundary for metadata measurements, local backup, repository status, releases, GitHub account state and notification delivery. Appearance and notification preferences persist on this Mac. Managed source setup validates the public clone before recording it. Backup uses an explicitly chosen destination outside the vault. Recovery accepts the recorded app-created ZIP, extracts into a new folder outside the vault and compares every extracted file with the archive before keeping it.

Profile checks the active GitHub CLI identity. For an explicit sign-in, the CLI manages device authorization and credentials; Electron opens the fixed GitHub device page in the system browser. Progress and the temporary code go only to the initiating window. Verify the account through the CLI before displaying a connected profile. A browser launch alone cannot prove authorization. Public source setup and release checks are independent.

Vite bundles `docs/Help.md` and the versioned release notes as text. About indexes the guide by topic and renders a small subset of Markdown with React text nodes and local topic links. This content needs no connected vault, external fetch, HTML injection or new filesystem access. Promotional images stay in the repository outside the renderer bundle.

Desktop Glass alone requests native macOS vibrancy and a transparent window background. Illustrated and Layered Glass put the wallpaper and navigation blur over an opaque renderer and window background, so old scroll content cannot show through the wallpaper.

Planner writes are serialized. Per-workspace locks and an excluded `.recovery` journal protect publication. A removal receipt identifies a restorable archive. Restore checks the original bytes and refuses an occupied ID. Recovery runs before indexing; a conflicted workspace remains readable with edits paused. The post-write scan checks the expected ID and revision.

The compact board derives lane counts from the same filtered cards as the wide board. Container width controls lane visibility. A move or restore selects its destination using the saved record, and changing filters defaults to the first matching lane.

Video bookmarks use a vault-specific local storage key. The old profile-wide list has no vault identity. Only an explicit import copies IDs that match indexed videos; this preserves the original list and existing bookmarks.

In `src/modules/videos`, subject filters use normalized indexed tags. Exact subjects precede explicit aliases; ties use the displayed subject order. A clip matches every applicable filter but has one primary heading when grouped. Unmatched clips appear under Other. Rows retain the Manila date separately from that heading. Single removal sends only the reviewed record through the existing recovery API.

My take stores a validated status and up to 10,000 characters per vault and video ID in local storage. It never writes to a note, creates a watch or triggers playback. The reader reuses the thumbnail policy and shows saved text without fetching a description.

## Renderer controls

`src/components/ui` owns the local shadcn/ui primitives. `src/components/shared` combines them into search fields and responsive view controls. Planner owns the selected view and pending card status. Both layouts use the same state. Library owns the query and facets; closing the disclosure only hides the choices. Native selects expose their original form values and focus targets.

`src/app/use-workspace.ts` owns navigation, selection, shortcuts, history and workspace resets. `src/app/App.tsx` composes screens, with lazy entries for Learning, Graph, Operations, Planner and Settings. `src/components/shell` frames both workspaces. Each `src/modules/<feature>/index.ts` exposes its public components. Projects owns Kanban and task status; Today consumes the Videos and Health entry points. Library supplies the shared lazy note reader for both workspaces.

`src/lib/calendar.ts` supplies calendar display and validation. Shared date arithmetic lives in `shared/scheduling.ts`. Both processes use `shared/attachment-targets.ts` for pure matching. Only Electron authorizes and reads an attachment.

For a new screen, keep its components, styles and feature-specific logic together in `src/modules/<feature>`. Export only the components and types other modules need through `index.ts`. Import those with `@/modules/<feature>` and use relative paths for siblings. Keep shared controls independent of screen state.

Planner's `personal-planner.tsx` coordinates filters, writes and recovery. `planner-board.tsx` lays out lanes, `planner-card.tsx` holds the pending destination, `planner-editor.tsx` manages drafts and `use-planner-drag.ts` handles pointer capture and cancellation. Move and drag feed the same write path.

## Knowledge graph

The map projects both axes at one scale and measures its control area before fitting. `particles.ts` supplies the shared theme palettes, decorative squares and ring strokes. Only indexed notes enter the hit list. A pointer-transparent CSS overlay follows the selected Canvas position without repainting the map on animation frames.

The active path depends on the endpoints and visible notes, independently of the drawer. On return from a List note, the selected path determines the current page and focus, even if the order changed during a refresh.

`shared/graph.ts` resolves prose links against the inventory, recording direction, cross-workspace references and unresolved targets. It retrieves excerpts on demand with the same parser. `shared/graph-explore.ts` walks the allowed workspace paths breadth-first and ranks Human suggestions separately by shared neighbors and specific tags. The renderer joins Machine tasks by exact indexed path.

`src/modules/graph` owns deterministic component placement, the Canvas viewport, List, link review and source panels. Layout uses bounded local repulsion and link forces. Dense maps can simplify background lines while inspection and traversal use the full index. The app holds a return session in memory scoped to the vault and workspace. Navigation uses the existing Library, Kanban, Planner and Obsidian actions.

## Planner and recovery

Planner stores a reading position per vault and workspace. It matches the active filters and view before restoring the lane, vertical offset and visible item. Temporary Today and capture sessions bypass that preference. Bulk selections, dialogs and drafts remain in memory.

For optional Machine graph evidence, the inventory retains Graphify-compatible change checksums for project Markdown in the main process. Graphs have priority in the shared 16 MiB allowance. Each graph can contain up to 2 MiB, 2,000 nodes and 6,000 edges. With remaining space, main reads a fixed project-local manifest of up to 512 KiB and compares its Markdown keys and checksums to the indexed files. This does not authenticate the graph or check non-Markdown inputs. Missing evidence cannot suppress a node.

Following a card’s same-workspace link opens the reader beside the existing board. Closing it returns focus to the source button. A book with a unique title can show notes from its matching Reading Logs subfolder. The reader only loads images on request. Main requires a literal indexed embed, a same-owner path and a supported static PNG, JPEG or WebP header. Limits are 4 MiB, 8,192 pixels on either axis and 16 megapixels total.

`scheduledDay` is a civil date. A timed card adds `scheduledTime` and an IANA `timeZone`. A time must resolve to exactly one instant. Deadlines and goal dates remain independent. A repeating card has one UUID. Its original occurrence dates identify exceptions across moves; scheduled and completion-relative rules expand in bounded windows. Week and Month project those dates back to the original card for edits. Use Repeating work for individual dates. Scheduled notifications are opt-in, grouped and checked while running, including a roughly month-long lookback for repeated alerts on return.

`planningDetails` version 1 holds steps, goal and dependency IDs, milestones, next actions, blockers, comparisons and reminders. Cycles are rejected. Bulk status and rollover changes cover 1–100 cards. Undo checks the previewed receipt revision, active index and disk revisions under the workspace lock. Interrupted operations verify the allowed transformation before restoring prior bytes. A conflicting journal pauses writes. Bulk rollover excludes series.

## Watch history and backups

On macOS, `watch-files`, `watch-records` and `watch-recovery` use the importer lock, validated dated records and the hidden YouTube Import recovery directory. The application reads compatibility markers and never runs vault scripts. A pending transaction is reconciled before scanning. An interrupted uncommitted removal rolls back; interrupted Undo finishes forward. Active receipts suppress exactly the removed Manila date and ID. A later watch is independent. Only a completed metadata intake updates the optional `.last-intake.json` evidence. A revisit records a request to open a video.

Backup history and schedules are local to a vault and destination. Automatic copies default off and require a confirmed prior destination. The app keeps ten history entries per vault. It leaves cleanup to the owner. Local Planner and watch locks coordinate cooperating processes on a single Mac. They cannot arbitrate iCloud edits from other devices.

The scheduler checks public stable release metadata anonymously and shares the settings operation lock. Legacy `install` preferences become `check`. Source sync remains a separate confirmed fast-forward operation. No IPC operation installs a bundle or runs package scripts.

`electron/download.ts` owns one cancellable transfer across Settings visits. The renderer requests a version. Main checks GitHub again for the latest immutable stable release, a matching Apple silicon asset, official URL, size up to 512 MiB and SHA-256. Only GitHub's release asset host can receive a redirect. Main writes a private partial file outside the connected vault, reads it back, checks its digest and sets macOS quarantine before making the ZIP visible. Finder reveal rechecks the file. A matching checksum confirms the bytes GitHub serves; it cannot establish an Apple developer identity. The owner keeps the previous app and completes installation in Finder.
