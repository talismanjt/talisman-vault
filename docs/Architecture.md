# Architecture

Modular Electron desktop application. Main process owns vault access; the sandboxed React/Vite renderer receives typed, read-only records through preload. Markdown files remain authoritative. No HTTP backend or Laravel.

The first slice reads project tasks and dated intelligence records, shows them in Today and Kanban, and opens exact indexed paths via Obsidian. The release order and write boundaries live in the owning Machine project.
