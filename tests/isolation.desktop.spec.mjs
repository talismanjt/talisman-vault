import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('offline passages survive status changes and video bookmarks stay in their vault', async () => {
  const root = await createVault()
  const other = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-isolation-'))
  let desktop
  try {
    const folder = join(root, '01 Machine/Planner/Human')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, '90351328-dc98-4aae-a8ee-0cc82a73c684.md'),
      `---\nplanner: true\ntitle: Review\nkind: Task\nstatus: Inbox\ndue: ""\npriority: ""\nsource: 00 Human/Offline.md\nsourceFragment: Passage\n---\n`)
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const path = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({ executablePath: path || require('electron'), ...isolatedDesktop(profile, path) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Connect vault').click()
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    const offline = await page.evaluate(async () => {
      const api = window.vault
      const { vaultId, planning } = await api.snapshot()
      const [card] = planning.Human
      const save = changes => api.savePlanning('Human', vaultId, { ...card, ...changes }, card)
      const rejected = async changes => save(changes).then(() => false, () => true)
      const pathRejected = await rejected({ source: '00 Human/Other offline.md' })
      const anchorRejected = await rejected({ sourceFragment: 'Different' })
      const updated = await save({ status: 'Done' })
      return { pathRejected, anchorRejected, card: updated.planning.Human[0] }
    })
    expect(offline).toMatchObject({ pathRejected: true, anchorRejected: true,
      card: { status: 'Done', source: '00 Human/Offline.md', sourceFragment: 'Passage' } })

    const legacy = 'talisman-vault.video-bookmarks'
    const ids = ['0123456789A', '0123456789B']
    await page.evaluate(([key, ids]) => localStorage.setItem(key, JSON.stringify(ids)), [legacy, ids])
    await button('Videos').click()
    const bookmark = button('Bookmark Practice video')
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false')
    await button('Saved').click()
    await button('More video options').click()
    await page.getByText('Bookmarks from earlier versions').click()
    await button('Copy matching bookmarks').click()
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(async key => {
      const { vaultId } = await window.vault.snapshot()
      return [localStorage.getItem(key), localStorage.getItem(`${key}:${vaultId}`)]
    }, legacy)).toEqual([JSON.stringify(ids), JSON.stringify([ids[0]])])
    async function choose(directory) {
      await desktop.evaluate(({ dialog }, root) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
      }, directory)
      await button('Choose vault').click()
      await expect(page.locator('.vault-name')).toHaveText(basename(directory))
    }
    await choose(other)
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false')
    await choose(root)
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await desktop?.close()
    await Promise.all([root, other, profile].map(folder => rm(folder, { recursive: true, force: true })))
  }
})
