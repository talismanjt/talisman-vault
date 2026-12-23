# Development

Use Node 22.24.0 (`.node-version`), pnpm 12.30.1 and the lockfile. See [README](../README.md) to launch the built renderer. There is no server to configure.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:desktop
graphify update .
```

The desktop check launches Electron against a synthetic vault and isolates its user settings. It intercepts the native folder dialog and external app handoff to verify that the app requests the correct source URI without touching private data. Opening the source inside Obsidian itself is a separate manual check.

Planner tests use a disposable vault and cover persistence, archives, external revisions, read-only Human sources and symlink rejection. The desktop journey covers search focus, task inspection, the YouTube reader, documented workflow canvas and personal planner. The Obsidian and YouTube handoffs are intercepted during automated tests.

## Build a local macOS release

Set the release version in `package.json`. On macOS, run `pnpm package:mac` to build a `.app` and archive for the host architecture under `release/v<version>/`. The script uses a disposable staging folder with only the compiled app and its YAML runtime dependency. It verifies the local code signature before producing the archive. It does not upload or notarize the release.

The packaging script uses macOS `sips` and `iconutil` to make the `.icns` from `src/assets/vault-keeper.svg`, the same art used in the renderer.

Settings → About reads the running version from Electron. Packaging puts the project’s MIT license and the bundled dependency, Electron and Chromium notices in the app’s `Contents/Resources/Licenses` folder so they travel with the ZIP.

Settings → Storage & Memory shows a recovery preview for newly created backups. Counts come from the staged files used for the verified ZIP, not from a new vault scan. **Recover backup** extracts the recorded ZIP into a new folder outside the connected vault after native confirmation. It validates the archive directory, rejects traversal, symlinks, duplicates and encrypted entries, checks every file’s size and CRC, and keeps nothing if any check fails. Restoring individual files remains the owner’s manual decision in Obsidian. Human → Videos → Watch history can select records and open a read-only removal preview; removal itself is disabled until archiving and Undo are implemented and tested.

The Human overview also has a book shelf from the read-only book index. Its covers come from Open Library in the renderer and are never written to the vault; tests intercept `openlibrary.org` and `covers.openlibrary.org`, and go offline to confirm the fallback. Tidbit pins live in local storage under a vault-specific key and are only written by **Save pins**.

Verify the packaged executable with `TALISMAN_TEST_EXECUTABLE="/path/to/Talisman Vault.app/Contents/MacOS/Talisman Vault" pnpm test:desktop`. A packaged app runs without Node or pnpm installed separately. Release outputs stay outside Git and the application Graphify index.

The app graph belongs to this repository. The Machine project graph is refreshed separately with the vault's project graph workflow.

Use **Settings → Storage & Memory** to verify a ZIP with a disposable vault. Extract into a new folder to inspect recovery.

**Settings → Profile** shows the GitHub account from the GitHub CLI session, or a blank profile when signed out. Signing in runs gh’s browser authorization; the app never reads or stores the token. **Connect source repository** clones the official public origin into the app’s user-data folder and validates it before saving.

**Settings → Update** fetches the official origin after confirmation, fast-forwards only a clean checkout, and offers to build and install a strictly newer source version. The build runs `pnpm install --frozen-lockfile` and `pnpm package:mac` through a login shell. Installation verifies the copied bundle's signature, identity, version and clean source revision. Previous bundles are retained. Automatic checks run when due on launch and daily while a source is connected. The scheduler never builds or installs. Desktop tests seed the legacy preference in an isolated profile, check its migration and exercise Off across a Settings remount.

Every update gets a version. Set it in `package.json`, add `docs/releases/v<version>.md`, and run `pnpm check:release` before packaging. The packaged app records its source commit so Update can compare builds.
