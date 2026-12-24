import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, fixtureNotes, isolatedDesktop, isolateServices } from './fixture.mjs'

test('Edit requests the indexed source, checks once on return and keeps the reader in place', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-edit-return-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const book = '00 Human/2 - Source Material/Books/Non-fiction/001 - Practice book.md'
  let desktop
  try {
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Connect vault').press('Enter')
    await button('Full dashboard').press('Enter')
    await button('Read Practice book in Library').press('Enter')
    const inspector = page.getByRole('complementary')
    await inspector.getByRole('button', { name: 'Source', exact: true }).press('Enter')

    // Simulate a delayed sync entirely in memory; no editor or file save.
    const snapshot = await page.evaluate(() => window.vault.snapshot())
    await desktop.evaluate(({ ipcMain }, { snapshot, book }) => {
      globalThis.editScans = 0
      ipcMain.removeHandler('vault:refresh')
      ipcMain.handle('vault:refresh', () => {
        if (++globalThis.editScans === 2) snapshot.humanNotes.find(note => note.path === book).body += '\nUpdated excerpt.'
        return snapshot
      })
    }, { snapshot, book })

    await button('Edit in Obsidian').press('Enter')
    await expect(inspector).toContainText('Asked Obsidian to open this note')
    await expect.poll(async () => {
      const uri = await desktop.evaluate(() => globalThis.openedNoteUri)
      return uri ? new URL(uri).searchParams.get('path') : null
    }).toBe(join(await realpath(root), book))
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await focus()
    await expect(inspector).toContainText('No indexed changes yet')
    await focus()
    await button('Check for changes').press('Enter')
    await expect(inspector).toContainText('Verified a change')
    await expect(inspector.locator('.note-reading pre')).toContainText('Updated excerpt.')
    await expect(button('Check for changes')).toBeFocused()
    expect(await desktop.evaluate(() => globalThis.editScans)).toBe(2)
    expect(await readFile(join(root, book), 'utf8')).toBe(fixtureNotes[book])
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
