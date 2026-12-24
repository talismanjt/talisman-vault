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
    const logs = join(root, '00 Human/2 - Source Material/Books/Reading Logs')
    await writeFile(join(logs, '002 - linked.md'), `---\ndate: 2026-12-18\npages: "v–ix"\n---\n[[${book}|Practice book]] · evening`)
    await writeFile(join(logs, 'Practice book/003 - other.md'), '[[002 - Up next book|Up next book]] · morning')
    await writeFile(join(root, humanPath), `# Practice

Before the section

<!--
## Scales
Hidden lesson
-->

~~~~example
## Scales
Fenced lesson
~~~~

## **Scales**

Start slowly.

~~~example
## Fenced boundary
~~~

### Fingering
Use both hands.

## Coda

End.`)
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await page.setViewportSize({ width: 1440, height: 940 })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await isolateServices(desktop, root)
    await desktop.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('vault:open-root')
      ipcMain.handle('vault:open-root', () => undefined)
    })
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Today', exact: true })).toBeFocused()
    await page.getByRole('button', { name: 'Full dashboard' }).press('Enter')
    await page.getByRole('button', { name: 'Read Practice book in Library' }).press('Enter')
    const reader = page.getByRole('region', { name: 'Note preview' })
    const heading = page.getByRole('complementary').getByRole('heading', { level: 2 })
    await expect(heading).toBeFocused()
    const fileDetails = page.getByRole('complementary').getByText('File details', { exact: true })
    await expect(reader.locator('dl')).toHaveCount(0)
    await expect(page.getByRole('complementary').getByText(book, { exact: true })).toBeHidden()
    await fileDetails.press('Enter')
    await expect(page.getByRole('complementary').getByText(book, { exact: true })).toBeVisible()
    await expect(page.getByRole('complementary').locator('dd')).toHaveText('Reading')
    await fileDetails.press('Enter')
    await expect(reader.locator('blockquote')).toContainText('Rehearse')
    await expect(reader.locator('img')).toHaveCount(0)
    await expect(reader.getByRole('checkbox', { name: 'Try again' })).toBeDisabled()
    await reader.getByText('Reading history · 2').press('Enter')
    const history = reader.locator('details').filter({ hasText: 'Reading history' })
    await expect(history.getByRole('button')).toHaveText(['2026-12-18 · Pages: v–ix · 002 - linked.md', 'Undated · 001 - log.md'])
    await expect(history.getByText('Folder-only match', { exact: false })).toHaveCount(1)
    await reader.getByRole('button', { name: /001 - log.md/ }).press('Enter')
    await expect(heading).toHaveText('Reading log')
    await expect(heading).toBeFocused()
    await fileDetails.press('Enter')
    await expect(page.getByRole('complementary').locator('.source-path')).toContainText('Reading Logs/Practice book/001 - log.md')
    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter')
    await expect(reader.locator('blockquote')).toContainText('Rehearse')
    await expect(heading).toBeFocused()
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
    await expect(reader).toContainText('Use both hands.')
    await expect(reader).not.toContainText(/Hidden lesson|Fenced lesson|Coda/)
    await expect(reader.getByRole('heading', { name: 'Scales', level: 3 })).toBeVisible()
    await expect(reader.getByRole('heading', { name: 'Fingering', level: 4 })).toBeVisible()
    await expect(reader).not.toContainText('Before the section')
    await expect(reader.locator('summary')).toHaveText(/Backlinks · [12]/)
    await page.getByRole('button', { name: 'Full note' }).press('Enter')
    await expect(reader).toContainText('Before the section')
    await page.setViewportSize({ width: 720, height: 520 })
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('button', { name: 'Return to Library results' })).toBeHidden()
    await page.setViewportSize({ width: 1440, height: 940 })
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

test('Markdown preview groups prose, protects code and comments, and limits embeds and long passages', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-markdown-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const book = '00 Human/2 - Source Material/Books/Non-fiction/001 - Practice book.md'
  const body = [
    '# Practice book', '', 'A *short* line', 'continues with **bold _emphasis_** and snake_case_value.  ', 'Hard break.',
    '', 'Another paragraph.', '', '## Notes', '### Exercises',
    '- [ ] First task', '- [x] Second task', '  - Nested item', '3. Third', '4. Fourth',
    '', '> [!TIP]+ A *hint*', '> First part', '> second part', '>', '> Last part',
    '> [!NOTE] Another callout', '> - Primary', '> - Secondary',
    '', 'Name | Description | Code', ':--- | ---: | ---',
    '| [[Practice#^real|Go to passage]] | piano \\| strings | `a|b` |',
    '| [[Practice\\|Alias]] | **details** | ``x ` y`` |',
    '', '%% Obsidian secret', '[[Practice|Hidden target]]', '%%',
    'Before <!-- HTML secret', '[[Practice|Hidden HTML target]] --> after',
    '', 'Inline ``[[Practice|Code target]] ` %% literal %%`` and \\[[Practice|Escaped target]].',
    '', '    [[Practice|Indented target]]', '', '````dataviewjs', '```', '````not the end',
    '[[Practice|Fenced target]]', '%% keep in code %%', '````', '',
    '<script>window.previewRan = true</script>', '<iframe src="https://invalid.example/frame"></iframe>',
    '![External](https://invalid.example/image.png)', '[Outside](javascript:alert)',
    '', ...Array(5).fill('![[Practice]]'), '', ...Array(2000).fill('line'), 'Beyond main limit.',
  ].join('\n')
  const source = `---\nstatus: Reading\n---\n${body}`
  let desktop
  try {
    await writeFile(join(root, book), source)
    await writeFile(join(root, humanPath), [
      '# Practice', '```', 'Wrong code ^real', '```', '%%', 'Wrong comment ^real', '%%', '',
      'This first line', 'belongs to the passage. ^real', '', 'Not the passage.',
      ...Array(80).fill('inside'), 'Beyond embed limit.',
    ].join('\n'))
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await page.setViewportSize({ width: 1440, height: 940 })
    await isolateServices(desktop, root)
    const remote = []
    page.on('request', request => { if (request.url().includes('invalid.example')) remote.push(request.url()) })
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    await page.getByRole('button', { name: 'Full dashboard' }).press('Enter')
    await page.getByRole('button', { name: 'Read Practice book in Library' }).press('Enter')
    const reader = page.getByRole('region', { name: 'Note preview' })
    const prose = reader.locator('p').first()
    await expect(prose).toContainText('A short line continues with bold emphasis and snake_case_value.')
    await expect(prose.locator('strong em')).toHaveText('emphasis')
    await expect(prose.locator('br')).toHaveCount(1)
    await expect(reader.locator('p').nth(1)).toHaveText('Another paragraph.')
    await expect(reader.getByRole('heading', { name: 'Practice book' })).toHaveCount(0)
    await expect(reader.locator('ul').first().locator(':scope > li')).toHaveCount(2)
    await expect(reader.locator('ul ul li')).toHaveText('Nested item')
    await expect(reader.getByRole('checkbox', { name: 'First task' })).toBeDisabled()
    await expect(reader.getByRole('checkbox', { name: 'Second task' })).toBeChecked()
    await expect(reader.locator('ol')).toHaveAttribute('start', '3')
    await expect(reader.locator('ol li')).toHaveText(['Third', 'Fourth'])
    const quotes = reader.locator('blockquote')
    await expect(quotes).toHaveCount(2)
    await expect(quotes.first().locator('em')).toHaveText('hint')
    await expect(quotes.first().locator('p')).toHaveText(['First part second part', 'Last part'])
    await expect(quotes.last().locator('li')).toHaveText(['Primary', 'Secondary'])
    await expect(reader.getByRole('cell')).toHaveText(['Go to passage', 'piano | strings', 'a|b', 'Alias', 'details', 'x ` y'])
    await expect(reader.getByRole('button', { name: 'Alias', exact: true })).toBeVisible()
    await expect(reader).not.toContainText(/Obsidian secret|HTML secret|Hidden target|Hidden HTML target|Beyond .* limit/)
    await expect(reader).toContainText('Before after')
    await expect(reader.locator('pre').first()).toHaveText('[[Practice|Indented target]]')
    await expect(reader.locator('pre').nth(1)).toContainText('%% keep in code %%')
    await expect(reader.locator('code').filter({ hasText: 'Code target' })).toHaveText('[[Practice|Code target]] ` %% literal %%')
    await expect(reader.getByRole('button', { name: /target|Outside|External/ })).toHaveCount(0)
    await expect(reader.locator('script, iframe, img, a')).toHaveCount(0)
    await expect(reader.locator('.reader-inset')).toHaveCount(4)
    await expect(reader.getByText(/Preview limit reached/)).toHaveCount(5)
    await page.getByRole('button', { name: 'Source', exact: true }).press('Enter')
    await expect(reader.locator('pre')).toHaveText(body)
    await page.getByRole('button', { name: 'Reading view', exact: true }).press('Enter')
    await reader.getByRole('button', { name: 'Go to passage' }).press('Enter')
    await expect(reader.locator('p').first()).toHaveText('This first line belongs to the passage.')
    await expect(reader).not.toContainText(/Wrong code|Wrong comment|Not the passage|\^real/)
    expect(remote).toEqual([])
    expect(await readFile(join(root, book), 'utf8')).toBe(source)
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
    await expect(page.getByRole('heading', { level: 1, name: 'Today', exact: true })).toBeFocused()
    await page.getByRole('button', { name: 'Full dashboard' }).press('Enter')
    await page.getByRole('button', { name: 'Read Practice book in Library' }).waitFor()
    await page.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Library', exact: true })).toBeFocused()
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
