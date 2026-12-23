import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

test('native material, wallpaper pairs, reduced motion, privacy and reset', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-appearance-'))
  const path = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: path || createRequire(import.meta.url)('electron'), ...isolatedDesktop(profile, path) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    const native = await desktop.evaluate(({ nativeTheme }) => ({
      mac: process.platform === 'darwin',
      reduced: nativeTheme.prefersReducedTransparency || nativeTheme.shouldUseHighContrastColors,
    }))
    const surface = page.locator('.shell')
    const radio = name => page.getByRole('radio', { name, exact: true })
    await expect(surface).toHaveAttribute('data-surface', native.mac && !native.reduced ? 'desktop' : 'solid')
    if (native.mac && !native.reduced) {
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
    }
    await page.keyboard.press('Meta+,')
    await expect(radio('Desktop Glass')).toBeChecked()
    await page.setViewportSize({ width: 720, height: 520 })
    await radio('Illustrated Glass').check()
    for (const theme of ['Light', 'Dark']) {
      await radio(theme).check()
      const images = page.locator('.art-choices img')
      await expect(images).toHaveCount(6)
      await images.last().scrollIntoViewIfNeeded()
      await images.evaluateAll(images => Promise.all(images.map(image => image.decode())))
      expect(await images.evaluateAll(list => list.map(img => [img.naturalWidth, img.naturalHeight]))).toEqual(Array(6).fill([2560, 1440]))
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await radio('Golden Coast').check()
      if (!native.reduced) await expect(page.locator('.vault-landscape')).toHaveAttribute('src', `./wallpapers/coast-${theme.toLowerCase()}.jpg`)
    }
    await radio('Cinematic').check()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.getByRole('switch', { name: 'Low power' }).check()
    await expect(surface).toHaveAttribute('data-economy', 'true')
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'minimal')
    await expect(page.getByRole('slider', { name: 'Navigation blur' })).toBeDisabled()
    const file = page.locator('.appearance-panel input[type=file]')
    await file.setInputFiles({ name: 'sample.png', mimeType: 'image/png',
      buffer: Buffer.from(await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]), 'base64') })
    await expect(page.getByText('Saved a smaller copy in this app profile.')).toBeVisible()
    await page.getByRole('button', { name: 'Remove local copy' }).click()
    expect(await page.evaluate(() => localStorage.getItem('talisman-custom-wallpaper'))).toBeNull()
    await radio('Solid').check()
    await expect(surface).toHaveAttribute('data-surface', 'solid')
    await expect(page.locator('.vault-landscape')).toHaveCount(0)
    await page.reload()
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    await page.keyboard.press('Meta+,')
    await expect(radio('Solid')).toBeChecked()
    await page.getByRole('button', { name: 'Reset appearance' }).click()
    await expect(radio('Desktop Glass')).toBeChecked()
    await expect(radio('Follow system')).toBeChecked()
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('window:material',
      { desktop: false, onBattery: false, reduceTransparency: true }))
    await expect(surface).toHaveAttribute('data-surface', 'solid')
    await expect(page.getByText(/Transparency is disabled/)).toBeVisible()
  } finally {
    await desktop?.close()
    await Promise.all([profile, root].map(folder => rm(folder, { recursive: true, force: true })))
  }
})
