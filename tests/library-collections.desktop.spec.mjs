import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createVault, fixtureNotes, humanPath, isolatedDesktop, isolateServices } from './fixture.mjs'

async function withLibrary(run) {
  const root = await createVault()
  const other = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-collections-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: true })
    const navigate = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).press('Enter')
    const connect = async () => {
      await button('Connect vault').press('Enter')
      await button('Read Practice book in Library').waitFor()
    }
    const choose = async directory => {
      await desktop.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, directory)
      await button('Choose vault').click()
      await expect(page.locator('.vault-name')).toHaveText(basename(directory))
    }
    await run({ page, root, other, navigate, button, connect, choose })
    expect(errors).toEqual([])
    for (const [path, content] of Object.entries(fixtureNotes)) {
      if (path.startsWith('00 Human/')) expect(await readFile(join(root, path), 'utf8')).toBe(content)
    }
  } finally {
    await desktop?.close()
    await Promise.all([profile, root, other].map(path => rm(path, { recursive: true, force: true })))
  }
}

test('Library filters, bookmarks, recent opens and searches stay local to the workspace and vault', async () => {
  await withLibrary(async ({ page, root, other, navigate, button, connect, choose }) => {
    await connect()
    await navigate('Library')
    const filters = name => page.getByRole('combobox', { name: `Filter by ${name}` })
    const scope = page.getByRole('combobox', { name: 'Browse library' })
    const search = page.getByRole('searchbox', { name: 'Search library' })
    const cards = page.getByRole('list', { name: 'Library results' })
    const table = page.getByRole('table', { name: 'Library results' })
    const heading = page.getByRole('complementary').getByRole('heading', { level: 2 })
    const book = cards.getByRole('button', { name: /Practice book · Book ·/ })
    const bookmark = page.getByRole('checkbox', { name: /Bookmark .*Practice book/ })
    await filters('type').selectOption('Book')
    await filters('tag').selectOption('Music')
    await filters('topic').selectOption('Practice')
    await filters('status').selectOption('Reading')
    await search.fill('Fixture Author')
    await expect(cards.getByRole('button')).toHaveCount(1)
    await expect(book).toContainText('Genre: Practice')
    await search.press('ArrowDown')
    await expect(book).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(bookmark).toBeFocused()
    await page.keyboard.press('Space')
    await expect(bookmark).toBeChecked()
    await page.keyboard.press('ArrowLeft')
    await expect(book).toBeFocused()
    await button('Saved searches').press('Enter')
    await page.getByLabel('Search name').fill('Reading queue')
    await button('Save search').press('Enter')
    await button('Clear filters').press('Enter')
    await scope.selectOption('Bookmarks')
    await expect(cards.getByRole('button')).toHaveCount(1)
    await book.press('Enter')
    await expect(heading).toBeFocused()
    await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('Fixture Author')
    await button('Return to Library results').press('Enter')
    await expect(book).toBeFocused()
    await button('Clear filters').press('Enter')
    await cards.getByRole('button', { name: /^Practice video · Video/ }).press('Enter')
    await expect(heading).toBeFocused()
    await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('Demo Teacher')
    await scope.selectOption('Recents')
    await expect(cards.getByRole('button')).toHaveCount(2)
    await expect(cards.getByRole('button').first()).toContainText('Creator: Demo Teacher')
    await button('Saved searches').press('Enter')
    await button('Apply Reading queue').press('Enter')
    await expect(search).toHaveValue('Fixture Author')
    await expect(filters('status')).toHaveValue('Reading')
    await expect(bookmark).toBeChecked()
    await button('Compact table').press('Enter')
    await expect(table.getByRole('button')).toHaveCount(1)
    await expect(table).toContainText('Fixture Author')
    await table.getByRole('button').press('Enter')
    await expect(heading).toBeFocused()
    await button('Return to Library results').press('Enter')
    await expect(table.getByRole('button')).toBeFocused()
    await page.setViewportSize({ width: 720, height: 520 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await button('Machine').press('Enter')
    await navigate('Library')
    await expect(search).toHaveValue('')
    await expect(cards).toBeVisible()
    await expect(scope).toContainText('Bookmarks · 0')
    await button('Human').press('Enter')
    await navigate('Library')
    await expect(table).toBeVisible()
    await expect(search).toHaveValue('Fixture Author')
    await choose(other)
    await expect(search).toHaveValue('')
    await expect(scope).toContainText('Recents · 0')
    await expect(scope).toContainText('Bookmarks · 0')
    await button('Saved searches').press('Enter')
    await expect(page.getByRole('dialog')).toContainText('No saved searches yet.')
    await page.keyboard.press('Escape')
    await choose(root)
    await expect(bookmark).toBeChecked()
    await expect(scope).toContainText('Recents · 2')
    await button('Saved searches').press('Enter')
    await button('Delete Reading queue').press('Enter')
    await expect(page.getByRole('dialog')).toContainText('No saved searches yet.')
    await page.keyboard.press('Escape')
    await scope.selectOption('Bookmarks')
    await bookmark.press('Space')
    await expect(search).toBeFocused()
    await expect(table.getByRole('button')).toHaveCount(0)
  })
})

test('Library recovers from malformed state and restores the filtered scroll position across snapshots', async () => {
  await withLibrary(async ({ page, root, button, connect, navigate }) => {
    const folder = join(root, dirname(humanPath), 'Fieldwork')
    await mkdir(folder)
    for (let i = 1; i <= 30; i++) {
      await writeFile(join(folder, `Field note ${i}.md`), `# Field note ${i}\n\nUnstored excerpt ${i}.`)
    }
    const examples = [
      ['Articles', 'Article', 'Publication'], ['Papers', 'Paper', 'Journal'], ['Movies', 'Movie', 'Director'],
      ['Series', 'Series', 'Seasons'], ['Scanned Notes', 'Scanned note', 'Source'],
    ]
    for (const [collection, type, label] of examples) {
      const destination = join(root, '00 Human/2 - Source Material', collection)
      await mkdir(destination, { recursive: true })
      await writeFile(join(destination, 'Example.md'), `# Example ${type}\n\n**${label}:** Sample\n\nA short excerpt.`)
    }
    await connect()
    const key = await page.evaluate(async () => `talisman-vault.library.v1:${(await window.vault.snapshot()).vaultId}:Human`)
    await page.evaluate(key => localStorage.setItem(key, '{'), key)
    await navigate('Library')
    const search = page.getByRole('searchbox', { name: 'Search library' })
    const list = page.getByRole('list', { name: 'Library results' })
    await expect(search).toHaveValue('')
    for (const [, type, label] of examples) {
      const card = list.getByRole('button', { name: `Example ${type} · ${type} ·` })
      await expect(card).toContainText(`${label}: Sample`)
      await expect(card).toContainText('A short excerpt.')
    }
    await navigate('Today')
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify({
      page: -5, scroll: 'down', table: 'yes', filters: { query: 5 }, saved: [null, { name: 'Bad', filters: {} }],
      bookmarks: [null, 9, '01 Machine/README.md', '00 Human/Absent.md'], recent: 'not an array',
    })), key)
    await navigate('Library')
    await expect(page.getByRole('combobox', { name: 'Browse library' })).toContainText('Bookmarks · 0')
    await page.getByRole('combobox', { name: 'Filter by folder' }).selectOption('6 - Main Notes/Fieldwork')
    await search.fill('Field note')
    await expect(list.getByRole('button')).toHaveCount(30)
    const scroll = page.locator('.library-scroll')
    await scroll.evaluate(node => { node.scrollTop = 350 })
    await button('Refresh vault').click()
    await expect(button('Refresh vault')).toBeEnabled()
    await navigate('Today')
    await navigate('Library')
    await expect(search).toHaveValue('Field note')
    await expect(list.getByRole('button')).toHaveCount(30)
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(350)
    expect(await page.evaluate(key => localStorage.getItem(key), key)).not.toContain('Unstored excerpt')
  })
})
