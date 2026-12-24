# Development

## Memory and the starter

After `pnpm build`, run `pnpm test:desktop memory.desktop help.desktop` using the disposable profiles. Set `TALISMAN_MEMORY_PROOF=1` for fictional renderer screenshots. Exercise both Today modes, passage search, source return, private drafts, restart, sharing and revocation. The [starter](Starter.md) is a build input. If you change an example, review its contents, update the matching SHA-256 in `electron/starter.ts` and rerun the starter tests.

To check [OpenCode V2](OpenCode.md), run `node scripts/check-opencode.mjs /absolute/path/to/opencode`. Pass the absolute path to `Contents/Resources/talisman-briefs.mjs` as a second argument to check an extracted app. This creates an isolated home, fictional export and temporary loopback service, checks discovery and revokes the fixture. No model call or live configuration is needed. `pnpm test` separately exercises the two tools over stdio.

## Planner and project tasks

After building, run `pnpm exec playwright test boards.desktop.spec.mjs` with a disposable profile. Verify both Planner destinations, duplicate titles, a different linked source, saved steps, compact lanes, project selection, moves, Undo, conflicts and restart. Check the exact `obsidian://open` URI. The automated tests intercept the handoff; opening a note in a native Obsidian window needs a separate check.

For keyboard recovery, run `pnpm exec playwright test boards.desktop --grep 'rejected move|newer Obsidian edits|compact Planner announces|Planner keeps titles'`. Check both files after a real conflict. Verify focus as the form unlocks and when the first saved card becomes available. Also move to search during a save to check focus stays there.

Run `pnpm test` for the project writer and recovery cases. `tests/project-tasks.test.mjs` interrupts a child process during publication and checks both files after recovery. Use only synthetic vaults. An interruption before the profile journal is published may leave hidden staging files; the active notes have not changed at that point. Keep recovery files if the app reports a conflict and review both notes before retrying.

For Machine project changes, use synthetic vaults with both coding and other projects. Test empty indexes, duplicate shortcuts, stale selection, new task discovery and active-vault changes. Check the native folder dialog through an isolated fixture and compare existing notes before and after linking. Verify both narrow and wide layouts with `pnpm test:desktop coding-projects workspace`.

The project writer requires a local filesystem with same-directory hard links. It stages and syncs complete files, then publishes each name exclusively. Directory checks reduce the risk of concurrent replacement; Node does not provide directory-relative `mkdirat` or `linkat`. Use trusted local vault folders. An abrupt shutdown between linking and removing the staging name can leave two links to one inode. The reader rejects such files. Preserve both names and verify identity and contents before manual recovery.

## Build and verify

Use Node 22.24.0 (`.node-version`), pnpm 12.30.1 and the lockfile. From the repository root, run `pnpm install --frozen-lockfile`. Launch with `pnpm build` followed by `pnpm start`. There is no server to configure.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:desktop
pnpm check:release
graphify update .
```

The desktop check launches Electron against a synthetic vault and isolates its user settings. It intercepts the native folder dialog and external app handoff to verify that the app requests the correct source URI without touching private data. Opening the source inside Obsidian itself is a separate manual check.

Playwright resolves the Electron executable in global setup so a first-run binary download finishes before any timed test. Setting `TALISMAN_TEST_EXECUTABLE` checks the supplied executable instead. The workspace and compact Settings journeys each start with a fresh profile. The list reporter prints individual timings in CI.

The Appearance test scrolls a synthetic Watch history with Golden Coast and Layered Glass. It checks that the wallpaper remains active and that both the renderer background and native window are opaque.

After building, run `pnpm test:desktop video-library video-preferences recovery isolation workspace appearance` with the source checkout and again with `TALISMAN_TEST_EXECUTABLE` set to the disposable packaged executable. Check subject grouping, hidden selections, dated Undo, storage errors, thumbnail consent and keyboard focus using the disposable fixtures.

The compact Planner test opens an existing synthetic board at 1440 × 940 and 720 × 520. Check the initial card and Move button before interacting, then move the card by keyboard and check the destination lane and focus.

The recovery suite also leaves a scrolled compact board, switches workspaces, opens a temporary Today filter and relaunches. Check the restored title focus and scroll offset. For native hide/show checks, disable Playwright’s forced focus with `Emulation.setFocusEmulationEnabled` before hiding the window.

Planner tests use a disposable vault and cover persistence, archives, external revisions, read-only Human sources and symlink rejection. The desktop journey covers search focus, task inspection, the YouTube reader, documented workflow canvas and personal planner. The Obsidian and YouTube handoffs are intercepted during automated tests.

For native verification use an isolated Obsidian profile with a fictional vault. Pass `--use-mock-keychain` at launch for disposable macOS tests, including direct child processes. A temporary home directory alone can still trigger a login Keychain prompt. Stop if prompted. Keep the flag out of normal app launches. Search for a new card by its unique title in Quick Switcher after moving and undoing it. Check that only the active `.md` note matches and the two prior revisions remain readable in `Archive` as `.md.txt`. The recovery tests exercise old `.md` files, new copies and conflicting pairs.

## Graph checks

Exercise keyboard return on page two in both workspaces. On a compact map, close the path panel, zoom, reopen the evidence and read the source of a backlink.

Compare both maps at 1440 × 940 and 720 × 520. Verify that Center retains zoom and follows a dragged ring. Inspect the two orbit points with motion enabled and reduced, then pan the selection offscreen. Theme changes must keep note positions fixed.

Run `pnpm exec playwright test tests/graph.desktop.spec.mjs` after building. The synthetic Field Guide tests exercise paths, local depth, filters, source return, task status, refresh, the compact map and a 2,005-note overview. Set `TALISMAN_GRAPH_CAPTURES` to a separate output directory for renderer screenshots. Check keyboard-only use, reduced motion, Solid, glass and both navigation layouts. The unit suite covers 10,000 notes, dense components, label collisions and isolation.

## Add a screen or control

Add a feature under `src/modules`, export its public surface from `index.ts`, then wire it into `src/app` and the shell. Import other features by their public entry. Keep route changes, selection resets and shortcuts in `use-workspace.ts`. Check that lazy routes still produce separate chunks.

Use `src/components/ui` for primitives and `src/components/shared` for reusable combinations. NativeSelect keeps empty options, selected indexes and focus refs. Input keeps native number, time and date semantics. Checkbox and Radio preserve labels, keyboard actions and form values. Use the `item` Button for a whole row and `link` for actions embedded in prose. Keep real links and native `details` disclosures.

Two raw inputs remain in `settings/appearance.tsx`: the OS file chooser supplies local wallpaper files and the range control preserves slider stepping and keyboard behavior. Add any new exception by path and type with a reason and regression test. `pnpm lint` and `tests/renderer-boundaries.test.mjs` check direct Radix imports, access to feature internals and custom controls.

## Check reading and capture

After building, run `pnpm exec playwright test tests/reading.desktop.spec.mjs tests/reader.desktop.spec.mjs tests/library-collections.desktop.spec.mjs`. The reading journey intercepts the requested book URI and simulates a delayed editor save inside a disposable vault. Check focus after Back, page reflow and the separate list of unresolved sessions. Verify native handoff separately with a registered disposable vault configured for Daily Reading.

## Reproduce the Field Guide gallery

For a control comparison, build each revision and run `node scripts/capture-marketing.mjs --controls --output <separate-directory>` with a fresh destination for each. Compare compact and wide Planner and Library, including the shell. The compact view switches at 640 px of workspace width. Check keyboard selection, explicit Move, grip dragging, filter removal, saved searches and bookmark focus in the desktop suite.

The [tour](Tour.md) shows 2.7.0. Run `pnpm build`, then `pnpm capture:marketing` on a Mac with transparency available. To preview elsewhere use `node scripts/capture-marketing.mjs --output <directory>`. The fixture fixes September 16, 2026 in Manila, US English, motion off, fictional books and a disposable vault. It captures only the Electron renderer. Library uses light Solid. The light board uses light Illustrated Glass; other views use dark Illustrated Glass. Both use Emerald Peaks. Discard captures if the system has forced Solid for the illustrated views.

Review each PNG for privacy and clipping. Expect 1440 × 940 except the 720 × 520 compact board. With Google Chrome installed, run `node scripts/compose-marketing.mjs` to lay out the reviewed Today image with local fonts and Keystone. Check the 1600 × 900 feature and 1280 × 640 social image. To refresh the README mark run `sips -s format png -z 192 192 src/assets/talisman.svg --out docs/screenshots/talisman.png`.

## Build a local macOS release

Set the release version in `package.json`. On macOS, run `pnpm package:mac` to build a `.app` and archive for the host architecture under `release/v<version>/`. The script uses a disposable staging folder with only the compiled app and its YAML runtime dependency. It verifies the local code signature before producing the archive. It does not upload or notarize the release.

The packaging script uses macOS `sips` and `iconutil` to make the `.icns` from `src/assets/talisman.svg`, the same art used in the renderer. Check the T-shaped cutout at 16 and 32 px. The [publishing checklist](Publishing.md) covers clean builds, verification and approvals.

Settings → About reads the running version from Electron. Packaging puts the project’s MIT license and the bundled dependency, Electron and Chromium notices in the app’s `Contents/Resources/Licenses` folder so they travel with the ZIP.

Settings → Storage & Memory shows counts from the staged files used for each verified ZIP. **Recover backup** extracts a selected ZIP into a new folder outside the connected vault after native confirmation. It rejects traversal, symlinks, duplicates and encrypted entries, checks each file’s size and CRC, and keeps nothing if any check fails. Test destination replacement and scheduling with disposable folders. Restoring individual files remains the owner’s manual decision.

On macOS the watch tests require a synthetic import lock and both version markers. The external importer interoperability suite accepts the absolute path to `dist/main/electron/watch-recovery.js`: run `python3 -I -B youtube_recovery_test.py /absolute/path/to/dist/main/electron/watch-recovery.js` from the trusted Machine scripts directory. It copies scripts into a disposable fixture and makes no API requests. Never run a removal drill against the real vault.

Exercise Week, Month, the repeat queue, capacity limits, DST conflicts, batch history, interrupted Undo and compact keyboard moves. For glass checks use renderer-only captures of synthetic content. Native compositing and screen-reader behavior require separate manual inspection.

The Human overview also has a book shelf from the read-only book index. Its covers come from Open Library in the renderer and are never written to the vault; tests intercept `openlibrary.org` and `covers.openlibrary.org`, and go offline to confirm the fallback. Tidbit pins live in local storage under a vault-specific key and are only written by **Save pins**.

Verify the packaged executable with `TALISMAN_TEST_EXECUTABLE="/path/to/Talisman Vault.app/Contents/MacOS/Talisman Vault" pnpm test:desktop`. A packaged app runs without Node or pnpm installed separately. Release outputs stay outside Git and the application Graphify index.

The app graph belongs to this repository. The Machine project graph is refreshed separately with the vault's project graph workflow.

Use **Settings → Storage & Memory** to verify a ZIP with a disposable vault. Extract into a new folder to inspect recovery.

**Settings → Profile** shows the verified GitHub CLI identity when signed in. Device authorization opens the fixed GitHub device page externally. Keep the real CLI session intact during testing. Use the fixture handlers for cancel, retry and expiry. Public source setup and release checks work independently.

**Settings → Update** downloads a verified ZIP on request. Automatic checks fetch public metadata when due at launch and daily while running. Off persists across Settings visits. Only the separate developer action syncs source. Use `pnpm test:desktop download workspace` after building. Keep the synthetic release, download folder and Finder stub isolated. Test cancelled transfers, verification failures, retry, keyboard navigation and showing a verified file.

After packaging a clean commit, run `ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/check-bundle.mjs 2.6.1` with a locally packaged baseline, or omit the baseline to skip rollback. This checks ASAR rejection, cleanup, staged installation and a synthetic book preview. With a baseline it disables the disposable copy’s executable, checks for a failed launch, explicitly rolls back and opens the book again. The native restart prompt and unattended recovery are outside this drill.

Every update gets a version. Set it in `package.json`, add `docs/releases/v<version>.md`, and run `pnpm check:release` before packaging. Compare the embedded source commit with the reviewed commit before approving distribution.

## Maintain the offline guide

Edit [Help](Help.md) once for GitHub and the packaged app. Keep the title, then `## Contents` with one local anchor per topic, in reading order. Use level-two headings for topics, short paragraphs, single-level lists, bold labels and inline code. Links inside the guide can jump to other topics. Avoid HTML, external media and complex Markdown. About also formats the release notes. Exercise both without a vault or network, including keyboard search, no matches, return focus and narrow windows.
