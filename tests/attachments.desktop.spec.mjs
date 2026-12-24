import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

test('a local preview requires a click, can be hidden, and never loads a remote or missing embed', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-attachments-profile-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const book = '00 Human/2 - Source Material/Books/Non-fiction/001 - Practice book.md'
  let desktop
  try {
    await writeFile(join(root, book), `---\nstatus: Reading\n---\n![[Sample.png|Study]]\n\n![Missing](gone.jpg)\n\n![Remote](https://invalid.example/pixel.png)`)
    await writeFile(join(root, dirname(book), 'Sample.png'), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC', 'base64'))
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const requests = []
    page.on('request', request => { if (request.url().includes('invalid.example')) requests.push(request.url()) })
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    await page.getByRole('button', { name: 'Full dashboard' }).press('Enter')
    await page.getByRole('button', { name: 'Read Practice book in Library' }).press('Enter')
    const reader = page.getByRole('region', { name: 'Note preview' })
    await expect(reader).toContainText('Remote · Image unavailable here')
    await expect(reader.locator('img')).toHaveCount(0)
    await reader.getByRole('button', { name: 'Load image · Study' }).press('Enter')
    const image = reader.getByRole('img', { name: 'Study' })
    await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/)
    await expect.poll(() => image.evaluate(node => node.naturalWidth)).toBe(1)
    await reader.getByRole('button', { name: 'Hide image · Study' }).press('Enter')
    await expect(reader.locator('img')).toHaveCount(0)
    await reader.getByRole('button', { name: 'Load image · Missing' }).press('Enter')
    await expect(reader.getByRole('status')).toContainText('Image unavailable')
    await expect(reader.getByRole('button', { name: 'Retry image · Missing' })).toBeFocused()
    expect(requests).toEqual([])
  } finally {
    await desktop?.close()
    await rm(profile, { force: true, recursive: true })
    await rm(root, { force: true, recursive: true })
  }
})
