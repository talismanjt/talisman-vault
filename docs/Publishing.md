# Publishing Talisman Vault

Use this checklist to prepare a macOS release. **Stop after local verification until the owner approves distribution.** A packaged build is not a GitHub release.

## 1. Choose a version

When several sessions have worked on a release, start from the latest `main`. Check `git worktree list`, `git status --short --branch` in each checkout, `git stash list` and `git branch -a --no-merged HEAD`. Compare outstanding changes with the intended release scope. Merge the completed work and reconcile shared files before choosing the version. Check each included tip with `git merge-base --is-ancestor <tip> HEAD`, review the resulting files and run both full desktop suites. Record any excluded work explicitly. Recheck the tips before publishing.

Read the running version in **Settings → About**, the candidate version in [package.json](../package.json) and the latest public version on [GitHub Releases](https://github.com/talismanjt/talisman-vault/releases/latest). They can differ.

- **Patch** for a compatible fix, **minor** for compatible new features, **major** for a breaking change. Document migration and recovery before shipping a breaking change.
- Use a fresh version for every update. Never reuse a packaged version, overwrite its archive or move a published tag.
- Match the manifest, note filename, first heading and stable tag exactly. For the 2.7.0 candidate: `2.7.0`, [releases/v2.7.0.md](releases/v2.7.0.md), `# Talisman Vault 2.7.0` and `v2.7.0`.
- Add the candidate to the [changelog](../CHANGELOG.md). Summarize changes since the last **public** release, including local builds in between. Use links that work from the GitHub release page.

### Upgrade warning for 2.4.0

**Publishing a newer stable release can trigger an installation on Macs running 2.4.0 with automatic installation enabled.** Tell users before launch how to opt out: choose **Settings → Update → Off** in 2.4.0. Do not rely on a confirmation prompt from the new version to protect the first upgrade.

From [2.4.1](releases/v2.4.1.md) onward, the old automatic installation preference becomes **Check automatically**; **Off** stays off. Users on 2.11.0 and earlier should take the official ZIP for their first upgrade. Starting in 2.12.0, the app can download future releases and guide installation in Finder. Include the [video bookmark migration](releases/v2.5.0.md) in the upgrade notes.

## GitHub Actions

The [macOS workflow](../.github/workflows/ci.yml) runs checks on pull requests and pushes to `main`. Linux validates links, lint, types, production build and portable updater tests. A standard Intel Mac runs the source checks and desktop suite, skipping Apple silicon–specific tests. Both use the repository's Node and pnpm versions and frozen lockfile. Regular checks require no release secret. The owner-dispatched release job requires Apple silicon and runs all checks, including the ARM download tests. If GitHub has no available Mac runners, keep the release pending or follow the local verification procedure.

For a fresh version, the owner can authorize a draft build instead of local packaging and manual upload. Before the first draft, create an Actions repository secret named `DRAFT_ARTIFACT_KEY` with 32 random bytes encoded as 64 hexadecimal characters. Generate it privately, for example with `openssl rand -hex 32 | gh secret set DRAFT_ARTIFACT_KEY` from the official repository. Avoid printing or storing the key. Public Actions artifacts are readable; the workflow encrypts the ZIP before transferring it between jobs.

After approval to push and stage the draft, open **Actions → macOS CI and draft release → Run workflow** on `main`. Enter the stable version without `v` and the full reviewed 40-character commit at the tip of `main`. The workflow checks ancestry and existing releases, packages once, verifies the extracted app with [the bundle check](../scripts/check-ci-bundle.mjs), runs packaged tests, and compares SHA-256 across jobs. Only the draft job has repository write access. It creates a draft targeting that commit with the tested ZIP, notes and checksum. A draft can defer creation of the tag until publication.

Check the run summary, draft target, checksum, upgrade warning, private reporting and all remaining manual checks below. Stop if any differ. Do not rerun a packaged version, create a second draft or publish without approval. To publish the approved draft, confirm its tag target and use **Publish release**, then follow section 4.

## 2. Verify locally

- [ ] Follow [Development](Development.md) for setup, typecheck, lint, unit tests, build and source desktop tests. Run `pnpm check:release`. Local checks must not require a live GitHub login.
- [ ] Review the [README](../README.md) and [tour](Tour.md) at desktop and mobile widths in both themes. Check links, image captions, alt text and capture versions. Use synthetic content only. Check the [offline guide](Help.md) and version notes without a network or vault.
- [ ] Commit the reviewed changes locally. Record the full commit ID and confirm a clean checkout. For a local archive on Apple silicon run `pnpm package:mac`. Expect `release/v<version>/Talisman-Vault-<version>-mac-arm64.zip`. Choose one build for distribution. If the version was already packaged locally, keep its tested ZIP and reserve automated packaging for a fresh version.
- [ ] Test ZIP integrity and extract into a fresh, disposable directory. Verify the extracted app's architecture, icons, MIT license, third-party notices, bundle ID, version, embedded commit and clean-source flag. Verify the deep, strict code signature. **Ad hoc signing does not identify the publisher; the app is not notarized.**
- [ ] Run the packaged desktop suite against the extracted executable. Follow the `scripts/check-bundle.mjs` drill in Development with the preserved **2.6.1** baseline. Verify the staged upgrade, failed launch and explicit rollback on disposable copies only. Review the **2.4.0** upgrade path separately.
- [ ] Verify the starter digests and bundled MCP helper with `scripts/check-ci-bundle.mjs`. Run the [isolated OpenCode check](Development.md#memory-and-the-starter) on the extracted helper when the client is available. Confirm the examples and screenshots contain only fictional data.
- [ ] Record the exact ZIP filename, byte size and SHA-256 digest. Give the owner the commit ID, archive, digest, release text, screenshots, check results and any unverified steps. Keep the previous working bundle.

## 3. Get approval and publish

**Publication gate:** Verify that GitHub private vulnerability reporting is enabled and the [security policy](../SECURITY.md) links to the [private report form](https://github.com/talismanjt/talisman-vault/security/advisories/new). With repository admin access, `gh api repos/talismanjt/talisman-vault/private-vulnerability-reporting --jq .enabled` must return `true`. Stop publication if the private channel is unavailable.

Obtain explicit approval for each action below. Approval to build locally does not authorize a push, tag, upload, publication or installation.

1. **Push source.** Confirm the verified commit is on the official `main` branch. Stop if the source differs from the reviewed build.
2. **Create and push the tag.** Point the exact stable tag at the verified commit. Resolve the remote tag to its commit and compare the full ID. Older updaters still use the tag to build from source.
3. **Stage the GitHub release.** Select the verified tag, copy the versioned notes and attach the exact tested ZIP. Include its SHA-256 digest. Verify the draft's asset name and size. GitHub's automatic source archives are not the app.
4. **Publish as latest stable.** Recheck the upgrade warning and approval before making the release public. Do not mark it as a prerelease.

**Optional, separate approval:** In the repository's **Settings → General → Social preview**, upload `docs/marketing/social.png` (1280 × 640, under 1 MB). Check the crop and contrast. Committing the image does not change GitHub's preview.

## 4. Verify the public release

- [ ] While signed out, check the [latest release API](https://api.github.com/repos/talismanjt/talisman-vault/releases/latest). Verify the exact tag and official release URL, `draft: false` and `prerelease: false`. Reconfirm the remote tag resolves to the packaged commit.
- [ ] Download the public ZIP and compare its SHA-256 digest with the local record. Test extraction and confirm the embedded version and commit again.
- [ ] In an isolated profile, verify an anonymous release check finds the expected version, immutable status and matching Apple silicon ZIP metadata. Test a download from a simulated older version and confirm checksum, quarantine and Finder handoff. Keep the older tag verification check for compatibility. Do not install on a user's Mac as a publication check.
- [ ] Only after verification, record the public release link and publication date in the changelog. Update the README download, badge and tour. The changelog determines the offline publication status in About. Test both a fresh source build and the original ZIP against their respective build-time histories in `tests/help.desktop.spec.mjs`. Keep historical notes and artifacts intact.

If a check fails, stop promotion and notify the owner. For a faulty public release, seek approval to withdraw it and warn affected users. Restore the previous verified app separately from any vault data recovery. Publish a correction under a new version; never silently replace the ZIP or retarget the tag.
