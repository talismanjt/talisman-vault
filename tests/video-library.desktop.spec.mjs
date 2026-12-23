import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

test('subjects, personal status and previews follow the clip across views and restarts', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-video-library-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const types = ['Music', 'Coding', 'Stoicism', 'Finance', 'Psychology', 'Productivity', 'Other']
  let desktop
  async function launch() {
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await page.route('https://i.ytimg.com/**', route => route.abort())
    await page.getByRole('button', { name: 'Videos', exact: true }).click()
    return page
  }
  try {
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await appendFile(join(root, '01 Machine/Outputs/2026-12-22 YouTube/Watch Log.md'),
      ['programming', 'stoic', 'finance', 'psychology', 'productivity', 'log'].map((tag, i) =>
        `\n- [Clip ${i}](https://youtu.be/0123456789${i}) · #youtube/${tag}`).join(''))
    let page = await launch()
    const button = name => page.getByRole('button', { name, exact: true })
    const clips = () => page.locator('.video-card')
    const fits = () => page.evaluate(() => [...document.querySelectorAll('.video-library, .video-reader, .video-toolbar, .video-types, .video-card')]
      .every(element => element.scrollWidth <= element.clientWidth + 1 && element.getBoundingClientRect().right <= innerWidth + 1))
    await page.setViewportSize({ width: 1440, height: 940 })
    await expect(clips()).toHaveCount(7)
    await button('All').focus()
    await page.keyboard.press('ArrowRight')
    await expect(button('Music')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(button('Music')).toHaveAttribute('aria-pressed', 'true')
    await button('All').click()
    await page.getByLabel('Sort videos').selectOption('type')
    await expect(page.locator('.video-date-group h2')).toHaveText(types)
    for (const type of types.slice(0, 6)) {
      await button(type).press('Enter')
      await expect(clips()).toHaveCount(1)
      await expect(page.locator('.video-date-group h2')).toHaveText(type)
    }
    await button('All').click()
    await button('Bookmark Clip 0').click()
    await button('Bookmark Practice video').click()
    await button('Saved').click()
    await button('List view').click()
    await expect(page.locator('.video-date-group h2')).toHaveText(['Music', 'Coding'])
    await expect(page.locator('.video-trash')).toHaveCount(0)
    await button('Coding').click()
    await button('View video Clip 0').click()
    await expect(page.locator('.video-reader .video-thumbnail')).toHaveText('No thumbnail')
    await button('Not yet').click()
    await page.getByLabel('Your opinion').fill('Try this idea.')
    await button('Save').click()
    await page.keyboard.press('Escape')
    await button('Watch history').click()
    await expect(clips()).toHaveCount(1)
    await expect(page.locator('.video-trash')).toHaveCount(1)
    await button('All').click()
    await expect(page.locator('.video-date-group h2')).toHaveText(types)
    await button('Filters').click()
    await page.getByLabel('My watch status').selectOption('later')
    await expect(clips()).toHaveCount(1)
    await expect(clips()).toContainText('Clip 0')
    await page.getByLabel('Search tags').fill('prog')
    await button('programming 1').click()
    await page.getByLabel('Search videos').fill('Practice')
    await expect(clips()).toHaveCount(0)
    await button('Clear filters').click()
    await expect(clips()).toHaveCount(7)
    expect(await fits()).toBe(true)
    await page.setViewportSize({ width: 720, height: 520 })
    expect(await fits()).toBe(true)
    await button('Filters').click()
    await button('Grid view').click()
    await button('View video Clip 0').click()
    const initialZoom = await page.evaluate(() => devicePixelRatio)
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(2))
    await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(initialZoom * 2)
    expect(await fits()).toBe(true)
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1))
    await desktop.close()
    page = await launch()
    await button('View video Clip 0').click()
    await expect(page.getByLabel('Your opinion')).toHaveValue('Try this idea.')
    await expect(button('Not yet')).toHaveAttribute('aria-pressed', 'true')
    await button('Watched').click()
    await page.getByLabel('Your opinion').fill('Tried this.')
    await button('Save').click()
    await page.keyboard.press('Escape')
    await button('View video Clip 0').click()
    await expect(button('Watched')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByLabel('Your opinion')).toHaveValue('Tried this.')
    await button('Clear').click()
    await page.getByLabel('Your opinion').fill('')
    await button('Save').click()
    await page.keyboard.press('Escape')
    await button('View video Clip 0').click()
    await expect(button('Watched')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByLabel('Your opinion')).toHaveValue('')
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      const get = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (key.startsWith('talisman-vault.video-take:')) {
          Storage.prototype.getItem = get
          throw new Error('Simulated private storage')
        }
        return get.call(this, key)
      }
    })
    await button('View video Clip 1').click()
    await expect(page.getByLabel('Your opinion')).toHaveCount(0)
    await button('Retry My take').click()
    await page.getByLabel('Your opinion').fill('Keep my draft')
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('talisman-vault.video-take:')) {
          Storage.prototype.setItem = set
          throw new Error('Simulated full storage')
        }
        set.call(this, key, value)
      }
    })
    await button('Save').click()
    await expect(page.getByRole('dialog')).toContainText('Could not save')
    await expect(page.getByLabel('Your opinion')).toHaveValue('Keep my draft')
    await button('Save').click()
    await expect(page.getByRole('dialog')).toContainText('Saved on this Mac.')
    await page.evaluate(() => localStorage.setItem('talisman-preferences-v1', JSON.stringify({ refreshOnFocus: true })))
    await page.reload()
    await button('Videos').click()
    await button('View video Clip 1').click()
    await page.getByLabel('Your opinion').fill('A new thought')
    await writeFile(join(root, '01 Machine/Outputs/2026-12-22 YouTube/Watch Log.md'), '# Empty fixture\n')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('dialog')).toContainText('no longer in the index')
    await expect(page.getByLabel('Your opinion')).toHaveValue('A new thought')
    await page.keyboard.press('Escape')
    await expect(button('Keep editing')).toBeFocused()
    await button('Discard changes').click()
  } finally {
    await desktop?.close()
    await Promise.all([root, profile].map(folder => rm(folder, { recursive: true, force: true })))
  }
})
