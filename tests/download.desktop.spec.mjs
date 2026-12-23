import { _electron as electron, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedDesktop } from './fixture.mjs'

test('download, cancel, retry, verify and reveal with no vault or developer tools', async () => {
  test.skip(process.arch !== 'arm64' || process.platform !== 'darwin')
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'talisman-update-')))
  const folder = join(profile, 'downloads')
  let desktop
  try {
    await mkdir(folder)
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const packaged = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({
      executablePath: packaged || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, packaged),
    })
    const page = await desktop.firstWindow()
    const text = 'Synthetic test archive'
    await desktop.evaluate(({ app, shell, BrowserWindow }, fixture) => {
      app.setPath('downloads', fixture.folder)
      shell.showItemInFolder = path => { globalThis.revealed = path }
      shell.openExternal = async () => { throw new Error('Unexpected browser request') }
      BrowserWindow.getAllWindows()[0].setSize(760, 580)
      const base = 'https://github.com/talismanjt/talisman-vault/releases'
      const name = 'Talisman-Vault-99.0.0-mac-arm64.zip'
      const url = `${base}/download/v99.0.0/${name}`
      let attempt = 0
      globalThis.fetch = async (target, { signal }) => {
        if (target === 'https://api.github.com/repos/talismanjt/talisman-vault/releases/latest') {
          return Response.json({
            tag_name: 'v99.0.0', html_url: `${base}/tag/v99.0.0`, immutable: true,
            draft: false, prerelease: false, body: 'Offline test <img src=x>.',
            assets: [{ name, browser_download_url: url, state: 'uploaded', size: fixture.text.length, digest: fixture.digest }],
          })
        }
        if (target !== url) throw new Error('Unexpected endpoint')
        if (++attempt === 1) return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]))
            signal.addEventListener('abort', () => controller.error(signal.reason))
          },
        }))
        return new Response(attempt === 2 ? 'x'.repeat(fixture.text.length) : fixture.text)
      }
    }, { folder, text, digest: `sha256:${createHash('sha256').update(text).digest('hex')}` })
    await expect(page.getByRole('button', { name: 'Connect vault' })).toBeVisible()
    await page.keyboard.press('Meta+,')
    const tab = page.getByRole('tab', { name: 'Update', exact: true })
    await tab.click()
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Check for updates').click()
    await expect(page.getByText('Offline test <img src=x>.')).toBeVisible()
    await button('Download update').press('Enter')
    await expect(page.getByRole('progressbar')).toBeVisible()
    await page.getByRole('tab', { name: 'Appearance' }).click()
    await tab.click()
    await button('Cancel download').press('Enter')
    await expect.poll(() => page.evaluate(async () => (await window.vault.utilities.downloadState()).phase)).toBe('cancelled')
    await expect(page.getByText(/Download cancelled\./)).toBeVisible()
    await button('Retry download').press('Enter')
    await expect.poll(() => page.evaluate(async () => (await window.vault.utilities.downloadState()).phase)).toBe('failed')
    // Main can finish before React has replaced the previous Retry action.
    await expect(page.getByText(/The download failed verification/)).toBeVisible()
    await expect(button('Show in Finder')).toHaveCount(0)
    await expect(button('Retry download')).toBeEnabled()
    await button('Retry download').press('Enter')
    await expect.poll(() => page.evaluate(async () => (await window.vault.utilities.downloadState()).phase)).toBe('ready')
    await expect(button('Show in Finder')).toBeEnabled()
    await button('Show in Finder').press('Enter')
    await expect.poll(() => desktop.evaluate(() => globalThis.revealed)).toContain(`${folder}/Talisman Vault Update-`)
    expect(await readFile(await desktop.evaluate(() => globalThis.revealed), 'utf8')).toBe(text)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    await desktop?.close()
    await rm(profile, { recursive: true, force: true })
  }
})
