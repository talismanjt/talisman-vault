// Run under Electron in Node mode so verifyBundle reads the extracted ASAR, not the checkout.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyBundle } from '../dist/main/electron/updates.js'
import { readStarterFiles } from '../dist/main/electron/starter.js'

assert.ok(process.versions.electron, 'Electron ASAR support is required')
const app = process.argv[2]
assert.ok((await lstat(app)).isDirectory())
// Deep strict signature, bundle and product identity, version, source commit and clean flag.
await verifyBundle(app, { version: process.env.VERSION, commit: process.env.GITHUB_SHA })

const contents = join(app, 'Contents')
const resources = join(contents, 'Resources')
await readStarterFiles(join(resources, 'starter-vault'))
assert.deepEqual(await readFile(join(resources, 'talisman-briefs.mjs')), await readFile('integrations/talisman-briefs.mjs'))
const plist = key => execFileSync('/usr/bin/plutil', [
  '-extract', key, 'raw', '-o', '-', join(contents, 'Info.plist'),
], { encoding: 'utf8' }).trim()
assert.equal(plist('CFBundleExecutable'), 'Talisman Vault')
for (const binary of ['MacOS/Talisman Vault', 'Frameworks/Electron Framework.framework/Electron Framework']) {
  const arch = execFileSync('/usr/bin/lipo', ['-archs', join(contents, binary)], { encoding: 'utf8' })
  assert.equal(arch.trim(), 'arm64', binary)
}
const icon = plist('CFBundleIconFile')
assert.match(icon, /^[^/]+\.icns$/)
assert.equal((await readFile(join(resources, icon))).toString('ascii', 0, 4), 'icns')
const licenses = join(resources, 'Licenses')
assert.deepEqual(await readFile(join(licenses, 'LICENSE')), await readFile('LICENSE'))
for (const file of ['Dependencies.txt', 'Electron.txt', 'Chromium.html']) {
  const info = await lstat(join(licenses, file))
  assert.ok(info.isFile() && info.size > 0, file)
}
console.log(`Verified extracted Apple silicon bundle ${process.env.VERSION} at ${process.env.GITHUB_SHA}.`)
