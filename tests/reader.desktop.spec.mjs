import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createVault, humanPath, isolatedDesktop, isolateServices } from './fixture.mjs'

test('read a book, follow a Base row, navigate back and verify a separate new entry', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-reader-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const book = '00 Human/2 - Source Material/Books/Non-fiction/001 - Practice book.md'
  const base = '00 Human/4 - Indexes/Shelf.base'
  const source = `---\nstatus: Reading\n---\n**Author:** Fixture Author\n\n> [!TIP] Rehearse\n> Slowly\n\n- [ ] Try again\n\n![[Shelf.base#All books]]\n\n[[Practice#Scales|Play scales]]\n\n<img src="https://invalid.example/foo">`
  let desktop
  try {
    await mkdir(dirname(join(root, base)), { recursive: true })
    await writeFile(join(root, base), `filters:
  and:
    - file.ext == "md"
    - file.inFolder("00 Human/2 - Source Material/Books/Non-fiction")
views:
  - type: cards
    name: Covers
  - type: table
    name: All books
    order:
      - status
      - file.name
`)
    await writeFile(join(root, book), source)
    await writeFile(join(root, humanPath), '# Practice\n\nBefore the section\n\n## Scales\n\nStart slowly.\n\n## Coda\n\nEnd.')
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await isolateServices(desktop, root)
    await desktop.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('vault:open-root')
      ipcMain.handle('vault:open-root', () => undefined)
    })
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    await page.getByRole('button', { name: 'Read Practice book in Library' }).press('Enter')
    const reader = page.getByRole('region', { name: 'Note preview' })
    const heading = page.getByRole('complementary').getByRole('heading', { level: 2 })
    await expect(heading).toBeFocused()
    await expect(reader.locator('blockquote')).toContainText('Rehearse')
    await expect(reader.locator('img')).toHaveCount(0)
    await expect(reader.getByRole('checkbox', { name: 'Try again' })).toBeDisabled()
    await reader.getByText('Reading history · 1').press('Enter')
    await reader.getByRole('button', { name: /001 - log.md/ }).press('Enter')
    await expect(page.getByRole('complementary')).toContainText('Reading Logs/Practice book/001 - log.md')
    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter')
    await expect(reader.locator('blockquote')).toContainText('Rehearse')
    const views = reader.getByRole('combobox', { name: 'View of Shelf' })
    await expect(views).toHaveValue('All books')
    await reader.focus()
    await page.keyboard.press('Tab')
    await expect(views).toBeFocused()
    await views.selectOption('Covers')
    await expect(reader.getByRole('status')).toContainText('Only table views are supported')
    await expect(views).toBeFocused()
    await expect(reader.getByRole('table')).toHaveCount(0)
    await views.selectOption('All books')
    await expect(views).toBeFocused()
    await expect(reader.getByRole('table').locator('tbody tr')).toHaveCount(2)
    await page.keyboard.press('Tab')
    await expect(reader.getByRole('region', { name: 'All books' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(reader.getByRole('button', { name: /^Reading · .*Practice book/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(reader.getByRole('button', { name: /^Unread · .*Up next book/ })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(reader).toContainText('Another Author')
    await expect(heading).toBeFocused()
    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter')
    await expect(heading).toBeFocused()
    await reader.getByRole('button', { name: 'Play scales' }).press('Enter')
    await expect(reader).toContainText('Start slowly.')
    await expect(reader).not.toContainText('Before the section')
    await expect(reader.locator('summary')).toHaveText(/Backlinks · [12]/)
    await page.getByRole('button', { name: 'Full note' }).press('Enter')
    await expect(reader).toContainText('Before the section')
    await page.setViewportSize({ width: 720, height: 520 })
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await reader.locator('summary').focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Return to Library results' })).toBeFocused()
    await page.keyboard.press('Enter')
    const selected = page.getByRole('list', { name: 'Library results' }).getByRole('button', { pressed: true })
    await expect(selected).toBeFocused()
    await expect(selected).toHaveAccessibleName(`Practice · Main note · ${humanPath}`)
    await expect(selected).toBeInViewport()
    await page.getByRole('button', { name: 'New Library entry' }).press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Title to look for').fill('New manual book')
    await dialog.getByRole('button', { name: 'Open Obsidian' }).press('Enter')
    await expect(dialog.getByRole('button', { name: 'Verify entry' })).toBeEnabled()
    // Simulates an owner save in the disposable fixture, outside the app.
    const added = join(dirname(join(root, book)), '003 - New manual book.md')
    const text = '---\nstatus: Reading\ngenre: Fiction\n---\n**Author:** Demo Reader\n\nThe new book.'
    await writeFile(added, text)
    await dialog.getByRole('button', { name: 'Verify entry' }).press('Enter')
    await dialog.getByRole('button', { name: /View entry:/ }).press('Enter')
    await expect(reader).toContainText('The new book.')
    await expect(heading).toBeFocused()
    expect(await readFile(added, 'utf8')).toBe(text)
    expect(await readFile(join(root, book), 'utf8')).toBe(source)
    expect(errors).toEqual([])
  } finally {
    await desktop?.close()
    await rm(profile, { force: true, recursive: true })
    await rm(root, { force: true, recursive: true })
  }
})

test('Library pagination moves focus to results without stealing it during filtering', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-library-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    for (let i = 1; i <= 51; i++) {
      const title = `Pagination fixture ${i}`
      await writeFile(join(root, dirname(humanPath), `${title}.md`), `# ${title}\n\nExcerpt only.`)
    }
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    await page.getByRole('button', { name: 'Read Practice book in Library' }).waitFor()
    await page.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).press('Enter')
    const search = page.getByRole('searchbox', { name: 'Search library' })
    const rows = page.getByRole('list', { name: 'Library results' }).getByRole('button')
    await search.fill('Pagination fixture')
    await expect(search).toBeFocused()
    await expect(rows).toHaveCount(50)
    await rows.last().focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toHaveAccessibleName(/^Pagination fixture 51 ·/)
    await expect(rows.first()).toBeFocused()
    await expect(rows.first()).toBeInViewport()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(rows).toHaveCount(50)
    await expect(rows.first()).toHaveAccessibleName(/^Pagination fixture 1 ·/)
    await expect(rows.first()).toBeFocused()
    await expect(rows.first()).toBeInViewport()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('button', { name: 'Clear filters' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(search).toBeFocused()
    await expect(search).toHaveValue('')
  } finally {
    await desktop?.close()
    await rm(profile, { force: true, recursive: true })
    await rm(root, { force: true, recursive: true })
  }
})
