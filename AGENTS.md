# Talisman Vault — agent instructions

Owning Machine project: `01 Machine/Projects/Talisman Vault/` in `~/Library/Mobile Documents/iCloud~md~obsidian/Documents/TalismanTimpac`.

- Read the repository README, Design, Architecture, Development and the Machine project's configuration and recent activity. Follow `01 Machine/Workflows/Web Project Onboarding/README.md`, adapted for desktop.
- Verify current stable versions and compatibility before changing dependencies. Confirm architecture or design direction changes with the owner.
- Keep Human data read-only. Use synthetic vault data in committed tests, screenshots and external design tools. Never commit private vault content, credentials, build products or local paths in application defaults.
- Keep planner mutations scoped to app-managed Markdown under `01 Machine/Planner`. Test writes on disposable vaults, including conflicts and archive recovery.
- Treat Human video notes, Machine watch logs and saved summaries as distinct sources. Preserve dates and provenance; an unlogged video note is not evidence of a watch. Preserve the project MIT license and bundled third-party notices in releases.
- Keep settings backups outside the vault and repository sync fast-forward-only. Use fixture vaults and clean disposable clones for verification; never include private vault files in screenshots or source commits.
- Use bounded agency design, implementation and verification assignments. Record actual tests and remaining gaps.
- Keep app docs current. Commit verified slices and run `graphify update .` in this repository after scaffolding and milestones. Keep its graph separate from the Obsidian project graph. Do not push without approval.
- Update the Machine project, daily note and project graph after substantive work.
