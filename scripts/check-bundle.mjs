// Run under Electron with ELECTRON_RUN_AS_NODE=1 after local packaging.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { installBundle, packagedApp, swapBundle, verifyBundle } from '../dist/main/electron/updates.js'
import { removeStaging } from '../dist/main/electron/remove-staging.js'
import manifest from '../package.json' with { type: 'json' }

assert.ok(process.versions.electron, 'This check needs Electron’s ASAR support.')
const repo = fileURLToPath(new URL('../', import.meta.url))
const commit = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
const expected = { version: manifest.version, commit }
const candidate = await packagedApp(repo, manifest.version)
assert.ok(candidate, 'Package this version first.')
const root = await mkdtemp(join(tmpdir(), 'talisman-swap-check-'))
const target = join(root, 'Talisman Vault.app')
try {
  const baseline = process.argv[2]
  if (baseline) {
    const old = await packagedApp(repo, baseline)
    assert.ok(old, 'Missing baseline bundle.')
    execFileSync('/usr/bin/ditto', [old, target])
  }
  const original = await readdir(root)
  await assert.rejects(installBundle(candidate, target, { ...expected, commit: '0'.repeat(40) }), /clean source/)
  assert.deepEqual(await readdir(root), original)
  const previous = await installBundle(candidate, target, expected)
  await verifyBundle(target, expected)
  if (baseline) {
    assert.ok(previous)
    await swapBundle(previous, target)
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', target])
    const version = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-',
      join(target, 'Contents/Info.plist')], { encoding: 'utf8' }).trim()
    assert.equal(version, baseline)
  }
} finally {
  await removeStaging(root)
}
console.log(`Verified ${manifest.version} at ${commit}: rejected ASAR cleanup, staged install${process.argv[2] ? ' and rollback' : ''}.`)
