# Architecture

Modular Electron desktop application. Main process owns vault access; the sandboxed React/Vite renderer receives typed, read-only records through preload. Markdown files remain authoritative. No HTTP backend or Laravel.

The first slice reads project tasks and dated intelligence records, shows them in Today and Kanban, and dispatches exact indexed paths to Obsidian. The release order and write boundaries live in the owning Machine project.

| Concern | Source and behavior |
|---|---|
| Task identity and status | Individual task note's full relative path, heading and frontmatter. The task index supplies ordering, even if its sections disagree with the note. |
| Workflow summary | The workflow README is documented evidence. A single same-project workflow is shown as project context; no task causality is inferred. |
| Brief | Newest valid dated brief. Its referenced review and connection notes are opened by known path. |
| Human | Local Markdown library. Templates, hidden directories, obvious secret files and symlink traversal are excluded. |
| Preferences | The chosen folder is persisted under Electron user data, outside the vault. The index is rebuilt in memory and rescanned on request. |

The renderer receives `snapshot`, `chooseVault`, `refresh`, and `openNote` through preload. The main process restricts calls to its own renderer and verifies published note paths before handing off to Obsidian. Markdown is shown as text; no remote embeds are loaded. Scanning uses path checks and read-only handles; it does not provide atomic confinement against hostile concurrent changes to ancestor directories. The OS handoff passes a path to another application.

The macOS bundle identifies itself as `com.talismantimpac.talisman-vault`. Electron, the compiled app, fonts, and the YAML runtime ship inside it. Vault contents and the local vault selection are external to the bundle.
