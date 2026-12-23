import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('local video requests, revisit history and thumbnail privacy stay separate from imported watches', async () => {
  const root = await createVault()
  const other = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-video-preferences-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    for (const folder of [root, other]) {
      await writeFile(join(folder, '00 Human/2 - Source Material/Videos/YouTube/Unlogged.md'),
        '# Unlogged\n\n**Video link:** https://youtu.be/0123456789B')
    }
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || require('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const images = []
    await page.route('https://i.ytimg.com/**', route => {
      images.push(route.request().url())
      return route.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64') })
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const label = text => page.getByText(text, { exact: true })
    await button('Connect vault').click()
    await button('Videos').click()
    await button('View video Unlogged').press('Enter')
    await button('Request summary').press('Enter')
    await page.keyboard.press('Escape')
    await expect(label('Summary requests (1)')).toBeVisible()
    await expect(label('Revisit history (0)')).toBeVisible()
    await button('Read summary Practice video').click()
    await expect(button('Request summary')).toHaveCount(0)
    await button('Watch on YouTube').press('Enter')
    await page.keyboard.press('Escape')
    await label('Revisit history (1)').click()
    await expect(page.getByRole('list', { name: 'Video open requests' })).toContainText('Practice video')
    await button('Watch history').click()
    await expect(label('1 watch record')).toBeVisible()
    await expect(page.getByText(/Last import: unverified/)).toBeVisible()
    await label('Thumbnail privacy').click()
    await page.getByLabel('Load YouTube thumbnails').uncheck()
    await expect(page.locator('.video-thumbnail img')).toHaveCount(0)
    await page.reload()
    await button('Videos').click()
    await expect(label('Revisit history (1)')).toBeVisible()
    await expect(label('Summary requests (1)')).toBeVisible()
    await expect(page.locator('.video-thumbnail img')).toHaveCount(0)
    await label('Thumbnail privacy').click()
    await page.getByLabel('Load YouTube thumbnails').check()
    await page.getByLabel('Cache newly loaded thumbnails in memory').check()
    await button('Today').click()
    await button('Videos').click()
    await label('Thumbnail privacy').click()
    await expect(button('Clear thumbnail cache (1)')).toBeEnabled()
    await button('Today').click()
    await button('Videos').click()
    await expect(page.locator('.video-thumbnail canvas')).toHaveCount(1)
    await label('Thumbnail privacy').click()
    await button('Clear thumbnail cache (1)').click()
    await expect(button('Clear thumbnail cache (0)')).toBeDisabled()
    expect(images.every(url => url === 'https://i.ytimg.com/vi/0123456789A/mqdefault.jpg')).toBe(true)
    await desktop.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
    }, other)
    await button('Choose vault').click()
    await button('Videos').click()
    await expect(label('Revisit history (0)')).toBeVisible()
    await expect(label('Summary requests (0)')).toBeVisible()
  } finally {
    await desktop?.close()
    await Promise.all([root, other, profile].map(folder => rm(folder, { recursive: true, force: true })))
  }
})
