// Called by check-bundle.mjs, with a temporary signed copy and an isolated profile.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from '@playwright/test'
import { createVault, isolatedDesktop, isolateServices } from '../tests/fixture.mjs'

const [, , executable, version] = process.argv
assert.ok(resolve(executable).startsWith(join(tmpdir(), 'talisman-swap-check-')))
const root = await createVault()
const profile = await mkdtemp(join(tmpdir(), 'talisman-health-'))
let desktop
try {
  await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
  await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
  desktop = await electron.launch({ executablePath: executable, ...isolatedDesktop(profile, executable), timeout: 12000 })
  const page = await desktop.firstWindow({ timeout: 6000 })
  page.setDefaultTimeout(6000)
  await isolateServices(desktop, root)
  assert.equal(await desktop.evaluate(({ app }) => app.getVersion()), version)
  await page.getByText(/Last scanned/).waitFor()
  const full = page.getByRole('button', { name: 'Full dashboard', exact: true })
  if (await full.isVisible()) await full.press('Enter')
  await page.getByRole('button', { name: 'Read Practice book in Library' }).press('Enter')
  await page.getByRole('region', { name: 'Note preview' }).getByText(/A book used by the synthetic vault/).waitFor()
  console.log(`Healthy disposable launch: ${version} indexed the fixture and opened a book.`)
} finally {
  await desktop?.close()
  await Promise.all([profile, root].map(path => rm(path, { force: true, recursive: true })))
}
