import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, fixtureNotes, taskPath, taskTitle } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('connect, follow Today to its Kanban task, and request the exact Obsidian note', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-profile-'))
  let desktop
  try {
    const packagedExecutable = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({
      executablePath: packagedExecutable || require('electron'),
      args: [...(packagedExecutable ? [] : ['.']), `--user-data-dir=${profile}`],
    })
    const savedLocation = await desktop.evaluate(({ app }) => app.getPath('userData'))
    expect(await realpath(savedLocation)).toBe(await realpath(profile))
    await desktop.evaluate(({ dialog, shell }, fixtureRoot) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fixtureRoot] })
      shell.openExternal = async uri => { globalThis.openedNoteUri = uri }
    }, root)
    const page = await desktop.firstWindow()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.getByRole('button', { name: 'Connect vault' }).click({ timeout: 5000 })
    await expect(page.getByRole('heading', { name: /today/i })).toBeVisible()
    const appMark = page.getByRole('button', { name: 'Talisman Vault — Today' }).locator('img')
    await expect(appMark).toBeVisible()
    await expect.poll(() => appMark.evaluate(image => image.naturalWidth)).toBeGreaterThan(0)
    for (const label of ['Machine workspace', 'Now recommendation', 'From the vault']) {
      await expect(page.getByText(label, { exact: true })).toHaveCount(0)
    }
    await expect(page.getByRole('heading', { name: taskTitle })).toBeVisible()
    await page.getByRole('button', { name: /view task on kanban/i }).click()
    await expect(page.getByRole('heading', { name: /kanban/i })).toBeVisible()
    await expect(page.getByRole('complementary').getByRole('heading', { name: taskTitle })).toBeVisible()
    await expect(page.getByText('Source details', { exact: true })).toHaveCount(0)
    await expect(page.getByText('01 Machine/Workflows/Notebook/README.md', { exact: true })).toBeVisible()
    await expect(page.getByText('Manually verified', { exact: true })).toBeVisible()
    const blocked = await page.evaluate(async () => {
      try {
        await window.vault.openNote('01 Machine/Projects/Notebook/Context.md')
        return false
      } catch {
        return true
      }
    })
    expect(blocked).toBe(true)
    await page.getByRole('button', { name: /open in obsidian/i }).click()
    const expectedPath = join(await realpath(root), taskPath)
    await expect.poll(async () => {
      const uri = await desktop.evaluate(() => globalThis.openedNoteUri)
      return uri ? new URL(uri).searchParams.get('path') : null
    }).toBe(expectedPath)
    await page.getByRole('button', { name: 'Close details' }).press('Enter')
    await expect(page.getByRole('button', { name: new RegExp(taskTitle) })).toBeFocused()
    await page.keyboard.press('Meta+k')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: new RegExp(taskTitle) })).toBeFocused()
    await expect(page.getByRole('button', { name: /refresh vault/i })).toBeVisible()
    expect(errors).toEqual([])
    for (const [path, content] of Object.entries(fixtureNotes)) {
      expect(await readFile(join(root, path), 'utf8')).toBe(content)
    }
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
