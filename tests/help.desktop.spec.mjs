import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('read and search the bundled guide and release history offline without a vault', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'talisman-help-'))
  let desktop
  try {
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const packaged = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({
      executablePath: packaged || require('electron'),
      ...isolatedDesktop(profile, packaged),
    })
    expect(await realpath(await desktop.evaluate(({ app }) => app.getPath('userData')))).toBe(await realpath(profile))
    const page = await desktop.firstWindow()
    await isolateServices(desktop, profile)
    await page.context().setOffline(true)
    const errors = []
    const requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.resourceType()) })
    await desktop.evaluate(({ BrowserWindow, ipcMain }) => {
      const window = BrowserWindow.getAllWindows()[0]
      window.setSize(720, 520)
      window.webContents.setZoomFactor(2)
      globalThis.helpCalls = []
      for (const channel of ['release', 'github-account', 'open-about-link', 'open-releases']) {
        ipcMain.removeHandler(`settings:${channel}`)
        ipcMain.handle(`settings:${channel}`, () => { globalThis.helpCalls.push(channel); return null })
      }
    })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(360)
    await expect(page.getByRole('button', { name: 'Connect vault' })).toBeVisible()
    const url = page.url()
    await page.keyboard.press('Meta+,')
    const tabs = page.getByRole('tablist', { name: 'Settings sections' })
    await expect(tabs).toHaveAttribute('aria-orientation', 'horizontal')
    await page.getByRole('tab', { name: 'Appearance' }).press('ArrowRight')
    await expect(page.getByRole('tab', { name: 'Vault & Sync' })).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByRole('tab', { name: 'Appearance' })).toBeFocused()
    await page.getByRole('tab', { name: 'Appearance' }).press('End')
    const about = page.getByRole('tabpanel', { name: 'About' })
    const guide = about.getByRole('region', { name: 'Offline guide' })
    const search = guide.getByRole('searchbox', { name: 'Search guide' })
    const contents = guide.getByRole('navigation', { name: 'Guide contents' })
    const source = await readFile(new URL('../docs/Help.md', import.meta.url), 'utf8')
    const headings = Array.from(source.matchAll(/^## (.+)$/gm), match => match[1]).slice(1)
    await expect(contents.getByRole('link')).toHaveText(headings)
    await page.evaluate(() => document.fonts.ready)
    await search.focus()
    await page.keyboard.press('Tab')
    const firstTopic = contents.getByRole('link', { name: 'Connect your vault' })
    await expect(firstTopic).toBeFocused()
    await expect(firstTopic).toBeInViewport()
    await page.keyboard.press('Enter')
    const title = guide.getByRole('heading', { level: 3 })
    await expect(title).toBeFocused()
    await expect(title).toBeInViewport()
    await expect(guide.locator('ol li').first()).toContainText('00 Human')
    await expect(guide.locator('code').first()).toHaveText('00 Human')
    await expect(guide.locator('strong').first()).toHaveText('Connect vault')
    await guide.getByRole('button', { name: /^Next:/ }).press('Enter')
    await expect(guide.locator('kbd').first()).toHaveText('⌘K')
    await guide.getByRole('button', { name: 'Back to contents' }).press('Enter')
    await expect(search).toBeFocused()

    await search.fill('not-a-real-topic')
    await expect(guide.getByRole('status')).toContainText('No matching topics')
    await expect(contents.getByRole('link')).toHaveCount(0)
    await search.fill('UNENCRYPTED')
    await expect(contents.getByRole('link', { name: 'Back up and recover' })).toBeVisible()
    await search.press('Enter')
    await expect(title).toHaveText('Back up and recover')
    await expect(title).toBeFocused()
    await guide.getByRole('button', { name: 'Back to results' }).press('Enter')
    await expect(search).toHaveValue('UNENCRYPTED')
    await guide.getByRole('button', { name: 'Clear search' }).press('Enter')
    await expect(search).toHaveValue('')
    await contents.getByRole('link', { name: 'Check project progress' }).press('Enter')
    await guide.getByRole('link', { name: 'Plan a follow-up' }).press('Enter')
    await expect(title).toHaveText('Plan a follow-up')
    await expect(title).toBeFocused()
    await search.fill('Review shared snapshots')
    await search.press('Enter')
    await expect(title).toHaveText('Share a project handoff')
    await expect(guide).toContainText('Stop sharing')
    await search.fill('Capture and review thoughts')
    await search.press('Enter')
    await expect(title).toHaveText('Capture and review thoughts')
    await expect(guide.locator('kbd').first()).toHaveText('⌘⇧M')

    const version = await desktop.evaluate(({ app }) => app.getVersion())
    // Published ZIPs retain the changelog from before their release.
    const archiveHistory = new Map([
      ['2.7.0', '2.4.0'], ['2.10.2', '2.7.0'], ['2.11.0', '2.10.2'], ['2.12.0', '2.11.0'],
      ['2.13.0', '2.12.0'], ['2.14.0', '2.12.0'], ['2.16.0', '2.14.0'],
    ])
    const latestAtBuild = (packaged && archiveHistory.get(version)) || '2.16.0'
    const availability = version === latestAtBuild ? 'Published' : 'Release candidate'
    await expect(about.getByText(`v${latestAtBuild}`, { exact: true })).toBeVisible()
    await expect(about.getByText(`v${version} · ${availability} · Running`, { exact: true })).toBeVisible()
    await expect(about.getByText('v2.4.0 · Published', { exact: true })).toBeVisible()
    await about.getByText('v2.5.1 · Local build', { exact: true }).press('Enter')
    await about.getByRole('button', { name: '2.5.0' }).press('Enter')
    await expect(about.getByText('v2.5.0 · Local build', { exact: true })).toBeFocused()
    await about.getByText('v1.0.0 · Published', { exact: true }).press('Enter')
    const firstRelease = about.locator('details').filter({ hasText: 'v1.0.0 · Published' })
    await expect(firstRelease.getByRole('heading', { name: 'What’s included' })).toBeVisible()
    await expect(firstRelease.locator('ul strong').first()).toContainText('Today')
    await expect(firstRelease.locator('kbd')).toHaveText('⌘K')
    await expect(firstRelease.locator('a, img')).toHaveCount(0)
    await expect(firstRelease).not.toContainText('https://')
    expect(await about.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 700))
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(560)
    await search.fill('unencrypted')
    await expect(guide.getByRole('status')).toHaveText('1 topic found')
    await search.press('Enter')
    await expect(title).toBeFocused()
    expect(await title.evaluate(node => node.getBoundingClientRect().top >=
      Math.max(0, document.querySelector('.command-bar').getBoundingClientRect().bottom))).toBe(true)
    expect(page.url()).toBe(url)
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1))
    await expect(tabs).toHaveAttribute('aria-orientation', 'vertical')
    await page.getByRole('tab', { name: 'About' }).press('ArrowDown')
    await expect(page.getByRole('tab', { name: 'Appearance' })).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(page.getByRole('tab', { name: 'About' })).toBeFocused()
    expect(await desktop.evaluate(() => globalThis.helpCalls)).toEqual([])
    expect(requests).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await desktop?.close()
    await rm(profile, { recursive: true, force: true })
  }
})
