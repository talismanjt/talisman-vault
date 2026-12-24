import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, fixtureNotes, isolatedDesktop, isolateServices } from './fixture.mjs'

const books = '00 Human/2 - Source Material/Books'
const book = `${books}/Non-fiction/001 - Practice book.md`
const logs = `${books}/Reading Logs/Practice book`
const entry = `${logs}/002 - Practice book (reading log).md`
const body = `---
date: 2026-09-16
pages: "42–58"
---
[[001 - Practice book|Practice book]] · 2026-09-16 · 8:02 AM

Tags:

## What stayed with me?

Practise one bar at a time.

## My take

What does this change, or what do I want to try?
`

test('Learning keeps reading, preview and log capture bound to the book and vault', async () => {
  test.setTimeout(60_000)
  const root = await createVault()
  const second = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-reading-'))
  let desktop
  try {
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const packaged = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({ executablePath: packaged || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, packaged) })
    const page = await desktop.firstWindow()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
    const opened = () => desktop.evaluate(() => globalThis.openedNoteUri && new URL(globalThis.openedNoteUri).searchParams.get('path'))
    const go = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).press('Enter')
    const noOverflow = () => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.setViewportSize({ width: 1440, height: 940 })
    await button('Connect vault').press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Today', exact: true })).toBeFocused()
    await button('Full dashboard').press('Enter')
    await button('Open Practice book in Learning').press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Learning', exact: true })).toBeFocused()
    const sessions = page.locator('.reading-sessions')
    await expect(sessions).toContainText('Folder match only')
    await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible()
    await button(/Up next book.*Another Author/).press('Enter')
    await expect(sessions).toContainText('No sessions for this book yet')
    await button(/Practice book.*Fixture Author/).press('Enter')
    await button('Log reading in Obsidian').press('Enter')
    await expect.poll(opened).toBe(join(await realpath(root), book))
    await expect(sessions).toContainText('⌘⇧J')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(sessions).toContainText('No new linked log found yet')
    await expect(button('View log')).toHaveCount(0)
    // Simulate a separate editor syncing the session without touching the book.
    await writeFile(join(root, entry), body, { flag: 'wx' })
    await button('Check again').press('Enter')
    await expect(sessions).toContainText('Pages 42–58')
    await expect(sessions).toContainText('Practise one bar at a time.')
    await expect(sessions).not.toContainText('What does this change')
    await button('View log').press('Enter')
    await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('Practise one bar')
    await expect(page.locator('#inspector-title')).toBeFocused()
    await button('Back to Learning').press('Enter')
    await expect(button('View log')).toBeFocused()
    await button(/Edit in Obsidian · Log 1/).press('Enter')
    await expect.poll(opened).toBe(join(await realpath(root), entry))
    const edited = body.replace('one bar', 'two bars')
    await writeFile(join(root, entry), edited)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(sessions).toContainText('Log updated.')
    await expect(sessions).toContainText('Practise two bars')
    await button('All logs').press('Enter')
    await expect(sessions.locator('li')).toHaveCount(2)
    // Let the wide selection finish before hiding its trigger in the compact view.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
    await expect(button('All logs')).toBeFocused()
    await noOverflow()

    await page.setViewportSize({ width: 720, height: 520 })
    await expect(button('Back to reading list')).toBeInViewport()
    await button('Back to reading list').press('Enter')
    await expect(button('All logs')).toBeFocused()
    const row = button(/Practice book.*Fixture Author/)
    await row.press('Enter')
    await expect(sessions.getByRole('heading', { name: 'Practice book' })).toBeFocused()
    await expect(button('Log reading in Obsidian')).toBeInViewport()
    await button(/Preview log 1/).press('Enter')
    await expect(sessions).toBeHidden()
    await expect(page.locator('#inspector-title')).toBeFocused()
    await button('Back to Learning').press('Enter')
    await expect(button(/Preview log 1/)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(row).toBeFocused()
    await noOverflow()
    await go('Today')
    await expect(page.getByRole('heading', { level: 1, name: 'Today', exact: true })).toBeFocused()
    await button('Read Practice book in Library').press('Enter')
    await expect(page.locator('#inspector-title')).toBeFocused()
    await button('Open in Learning').press('Enter')
    await expect(sessions.getByRole('heading', { name: 'Practice book' })).toBeVisible()
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.clearDeviceMetricsOverride')
    await desktop.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setSize(720, 520)
      win.webContents.setZoomFactor(1.5)
    })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(480)
    await noOverflow()
    await desktop.evaluate(({ shell }) => { shell.openExternal = async () => { throw new Error('Unavailable') } })
    await button('Log reading in Obsidian').press('Enter')
    await expect(sessions).toContainText('Could not open this book')
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, second)
    await button('Choose vault').click()
    await expect(row).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Learning', exact: true })).toBeFocused()
    await row.press('Enter')
    await expect(sessions).not.toContainText('Pages 42–58')
    await expect(sessions).not.toContainText('Could not open this book')
    await button('Machine').click()
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Learning' })).toHaveCount(0)
    expect(errors).toEqual([])
    for (const [path, text] of Object.entries({ ...fixtureNotes, [entry]: edited })) {
      if (path.startsWith('00 Human/')) expect(await readFile(join(root, path), 'utf8')).toBe(text)
    }
    expect(await readdir(join(root, logs))).toHaveLength(2)
  } finally {
    await desktop?.close()
    await Promise.all([root, second, profile].map(path => rm(path, { recursive: true, force: true })))
  }
})

test('Reading layouts reflow across light and dark surfaces and keep the book selected after a status change', async ({}, info) => {
  test.setTimeout(60_000)
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-reading-layout-'))
  let desktop
  try {
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await writeFile(join(root, entry), body, { flag: 'wx' })
    const packaged = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({ executablePath: packaged || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, packaged) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: true })
    const radio = name => page.getByRole('radio', { name, exact: true })
    const go = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).press('Enter')
    await button('Connect vault').press('Enter')
    await button('Full dashboard').press('Enter')
    await button('Open Practice book in Learning').waitFor()
    for (const [theme, surface, width, height] of [
      ['Light', 'Solid', 1440, 940], ['Dark', 'Layered Glass', 720, 520],
      ['Light', 'Layered Glass', 1440, 940], ['Dark', 'Solid', 720, 520],
    ]) {
      await page.setViewportSize({ width, height })
      await page.keyboard.press('Meta+,')
      await radio(theme).check()
      await radio(surface).check()
      const check = async name => {
        await page.evaluate(() => document.fonts.ready)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        if (process.env.TALISMAN_READING_PROOF) {
          await page.screenshot({ path: info.outputPath(`${theme}-${surface}-${name}.png`), animations: 'disabled' })
        }
      }
      await go('Library')
      await expect(button('Source materials')).toBeInViewport()
      await check('library')
      await go('Learning')
      const row = page.locator('.reading-choice').filter({ hasText: 'Practice book' })
      await expect(row).toBeInViewport()
      if (width === 720) await row.press('Enter')
      await expect(button('Log reading in Obsidian')).toBeInViewport()
      await expect(page.locator('.reading-sessions')).toContainText('Practise one bar')
      await check('history')
      await page.getByRole('button', { name: /^Preview log 1/ }).press('Enter')
      const preview = page.getByRole('region', { name: 'Note preview' })
      await expect(preview).toContainText('Practise one bar')
      await expect(preview).toHaveCSS('font-size', '16px')
      await expect(button('Back to Learning')).toBeInViewport()
      await check('preview')
      await button('Back to Learning').press('Enter')
    }
    await page.setViewportSize({ width: 1440, height: 940 })
    await go('Today')
    await expect(page.getByRole('heading', { level: 1, name: 'Today', exact: true })).toBeFocused()
    await go('Learning')
    await expect(page.getByRole('heading', { level: 1, name: 'Learning', exact: true })).toBeFocused()
    await button('Log reading in Obsidian').press('Enter')
    await expect(page.getByRole('status').filter({ hasText: 'After writing and saving' })).toBeVisible()
    await writeFile(join(root, book), fixtureNotes[book].replace('status: Reading', 'status: Finished'))
    await writeFile(join(root, `${logs}/003 - Later.md`), body.replace('42–58', '59–77'), { flag: 'wx' })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(button('View log')).toBeVisible()
    await expect(page.locator('.reading-choice[aria-current]')).toContainText('Practice book')
    await expect(page.locator('.reading-session').first()).toContainText('59–77')
  } finally {
    await desktop?.close()
    await Promise.all([root, profile].map(path => rm(path, { recursive: true, force: true })))
  }
})
