# Talisman Vault — agent instructions

Owning Machine project: `01 Machine/Projects/Talisman Vault/` in `~/Library/Mobile Documents/iCloud~md~obsidian/Documents/TalismanTimpac`.

- Read the repository README, Design, Architecture, Development and the Machine project's configuration and recent activity. Follow `01 Machine/Workflows/Web Project Onboarding/README.md`, adapted for desktop.
- Verify current stable versions and compatibility before changing dependencies. Confirm architecture or design direction changes with the owner.
- Keep Human data read-only. Use synthetic vault data in committed tests, screenshots and external design tools. Never commit private vault content, credentials, build products or local paths in application defaults.
- Test both Today views. Check search scope on a vault switch, page-two keyboard return and cited follow-ups. Keep private thoughts in the active workspace’s profile store and out of Planner drafts, handoffs and vault backups.
- Share only the exact selected Machine excerpts after checking a fresh inventory. Check offline revocation and stale IDs. Use a disposable OpenCode profile. Keep the helper read-only, offline and restricted to a single export file.
- Keep `starter-vault` fictional. Verify its allowlist and digests when changing any example. Test collisions, interruptions and recovery outside existing vaults.
- Compute graph routes from resolved in-workspace links and the active filter set. Keep tag suggestions, project membership, cross-workspace references and Graphify snapshots out of traversal. Verify graph return after a refresh and keyboard access to List.
- Check that a compact graph route remains visible after closing its panel and that returning from Library focuses the selected List result beyond the first page.
- Keep graph decoration separate from hit targets and note counts. Test selection with motion enabled, paused and reduced, including offscreen and inactive windows. Use the same scale on both axes.
- Keep planner mutations scoped to app-managed Markdown under `01 Machine/Planner`. Test writes on disposable vaults, including conflicts and archive recovery.
- Machine Kanban may create a named task and move a project task with its `Tasks.md` link. Keep this separate from Planner. Require an indexed project, current revisions, a safe single entry, and a verified pair after writing. Test interruptions, intervening edits, session-bound Undo and the read-only Human boundary. Never delete project tasks or run project automation.
- Check keyboard recovery after a rejected Machine task move and a Planner quick save. Verify focus as the controls become available and preserve any new focus the user chose while waiting.
- Keep coding shortcuts and new project creation separate from Planner. Validate membership against indexed Context paths, use exclusive writes in Machine and keep optional local folder associations out of the vault. Never execute repository or vault scripts from the app.
- Bind Planner and note requests to the current vault. Treat removal receipts as untrusted until validated. Preserve existing source links when a note is temporarily offline. Test both the locked workspace and the unaffected one.
- Keep the reader inert. Restrict embeds and navigation to indexed paths, show unsupported Base views explicitly and leave all Human saves to the owner in Obsidian.
- Use the shared reading log records in Library and Learning. Test new linked paths after handoff, delayed sync and vault switches. Never run Daily Reading on the owner’s behalf or change book status.
- Treat Human video notes, Machine watch logs and saved summaries as distinct sources. Preserve dates and provenance; an unlogged video note is not evidence of a watch. Preserve the project MIT license and bundled third-party notices in releases.
- Keep personal video opinions and status local to each vault and clip. A single removal must target only the reviewed video ID, Manila day and verified revision, even during bulk selection.
- Keep settings backups outside the vault and developer sync fast-forward-only. Software Update downloads a verified ZIP on request and preserves Gatekeeper quarantine. Never expose builds, bundle replacement or arbitrary download URLs and paths through IPC. Use fixture vaults and clean disposable clones for verification; never include private vault files in screenshots or source commits.
- Scheduled checks may fetch metadata only. Verify the staged signature, application identity, version and clean source commit before replacing a bundle. Keep GitHub, the system browser and update targets isolated in desktop tests.
- Every update gets a version: bump `package.json`, add `docs/releases/v<version>.md`, and run `pnpm check:release` before packaging. Do not reuse a version that was already packaged.
- Before packaging parallel work, follow the branch and worktree checks in `docs/Publishing.md`. Start new sessions from the combined `main` so older feature checkouts cannot silently drop a shipped feature.
- Update `CHANGELOG.md` and distinguish local packages from published tags. Follow `docs/Publishing.md` for the owner approval gates. Keep `docs/Help.md` usable as both the offline guide and the GitHub guide. Match every level-two topic heading to one link in Contents.
- Derive the Keystone artwork from `src/assets/talisman.svg`. Use `pnpm capture:marketing` only with the isolated Field Guide fixture. Review renderer images at full size for account data, paths and stale controls before committing.
- Use bounded agency design, implementation and verification assignments. Record actual tests and remaining gaps.
- Keep app docs current. Commit verified slices and run `graphify update .` in this repository after scaffolding and milestones. Keep its graph separate from the Obsidian project graph. Do not push without approval.
- Check the first actionable Planner card at minimum window size. Verify keyboard moves across compact lanes and drag controls on wider boards.
- Use `src/components/ui` for local shadcn/ui primitives and new Radix imports. Compose reusable controls in `src/components/shared`. Preserve native form values and DOM refs. Separate feature moves from visual changes.
- Add screens under `src/modules/<feature>` with a small `index.ts`. Import another feature through `@/modules/<feature>`. Coordinate routes in `src/app` and navigation layout in `src/components/shell`. Run the renderer boundary tests when changing these rules.
- The only raw renderer inputs outside `ui` are Appearance's range and wallpaper file pickers. Document and test any new exception. Check `docs/Development.md` for the native behaviors to retain.
- Test Planner return across workspaces and temporary Today visits. Never restore a pending batch or destructive focus. Compare optional Graphify manifests against indexed inputs only; never open a manifest-supplied path.
- Test calendar projections against the original series. Keep receipt hashes and active revisions bound to Undo. Never pass a projected occurrence to a whole-card write.
- Watch removal requires both compatible importer markers and the existing macOS importer lock. Use synthetic fixtures for recovery tests; never execute code from a connected vault. Do not delete suppression receipts or real backup ZIPs.
- Check native materials with synthetic content only. Keep explicit Solid, reduced-motion and transparency preferences. Never capture the desktop for visual tests.
- Update the Machine project, daily note and project graph after substantive work.
