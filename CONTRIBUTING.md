# Contributing to Talisman Vault

You can help by reporting a reproducible problem, improving the [guide](docs/Help.md) or submitting a focused change. For a new feature or a change to storage, permissions or dependencies, discuss the proposal in an issue first.

## Report a problem

Check the [changelog](CHANGELOG.md) and existing issues first. Use the [bug report template](https://github.com/talismanjt/talisman-vault/issues/new?template=bug_report.md) and include the version from **Settings → About**, not the latest version on GitHub.

Public issues are searchable. Reproduce the problem with fictional notes. Never post a real vault, backup, private path, account details, authorization code or raw diagnostic log. For suspected vulnerabilities, follow the [security policy](SECURITY.md) instead of opening a public issue.

## Make a change

1. Follow [Development](docs/Development.md) for the toolchain, setup and checks. See [Architecture](docs/Architecture.md) for the Electron process boundaries and [Design](DESIGN.md) for interface conventions.
2. Work on a branch and keep the change focused. Use the synthetic vault and isolated profiles in [tests/fixture.mjs](tests/fixture.mjs). Never test against personal notes, a live account or an installed app.
3. Preserve read-only access to `00 Human`. Keep Planner edits in `01 Machine/Planner`. Test conflicts, cancellation and recovery when changing writes. Keep filesystem access in Electron's main process.
4. Add a regression test or explain how to reproduce the result. For interface changes, check keyboard navigation, focus, light and dark themes, and the compact 720 × 520 window.
5. Update the guide for user-visible changes. It also ships in **Settings → About**. Use only synthetic renderer captures for screenshots, with descriptive alt text. Never capture the desktop.

## Open a pull request

Explain the problem, the change and how to verify it. Link the issue, list the checks you ran and call out anything you could not verify. Flag changes to saved data, network access or upgrade behavior. Exclude build products, personal settings and unrelated lockfile changes.

Coordinate version bumps and release notes with the maintainer. [Publishing](docs/Publishing.md) is a separate approval process. Contributions use the project's [MIT license](LICENSE).
