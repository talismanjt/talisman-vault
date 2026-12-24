import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, humanPath, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('Today only applies extra tags after Save, and disconnecting leaves the source untouched', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-mappings-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const line = 'A synthetic example of narrowing types before reading a property.'
  const source = `---\ntags: [TypeScript]\n---\n# Practice\n\n${line}`
  let desktop
  try {
    await writeFile(join(root, humanPath), source)
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || require('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await page.getByRole('button', { name: 'Connect vault' }).click()
    await page.getByRole('button', { name: 'Full dashboard' }).click()
    const coding = page.locator('.human-tidbit').filter({ has: page.getByRole('heading', { name: 'Coding', exact: true }) })
    const open = async () => {
      await page.getByText('Map tags to topics', { exact: true }).click()
      await page.getByRole('combobox', { name: 'Saved topic' }).selectOption({ value: 'Coding' })
    }
    const tag = page.getByRole('checkbox', { name: 'TypeScript', exact: true })
    const save = page.getByRole('button', { name: 'Save mappings' })
    await open()
    await tag.press('Space')
    await expect(coding).toContainText('No written tidbit')
    await page.getByRole('button', { name: 'Revert mappings' }).click()
    await expect(tag).not.toBeChecked()
    await expect(save).toBeDisabled()
    await tag.check()
    await save.click()
    await expect(coding).toContainText(line)
    await page.reload()
    await expect(coding).toContainText(line)
    await open()
    await tag.uncheck()
    await expect(coding).toContainText(line)
    await save.click()
    await expect(coding).toContainText('No written tidbit')
    expect(await readFile(join(root, humanPath), 'utf8')).toBe(source)
  } finally {
    await desktop?.close()
    await Promise.all([root, profile].map(folder => rm(folder, { recursive: true, force: true })))
  }
})
