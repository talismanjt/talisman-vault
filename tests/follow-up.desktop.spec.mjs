import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, fixtureNotes, humanPath, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('first Planner card fits and the compact lane follows keyboard moves', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-compact-'))
  const path = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    const folder = join(root, '01 Machine/Planner/Human')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, '30351328-dc98-4aae-a8ee-0cc82a73c684.md'),
      '---\nplanner: true\ntitle: Practice music\nkind: Task\nstatus: Inbox\ndue: ""\npriority: ""\nsource: ""\n---\n')
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    desktop = await electron.launch({ executablePath: path || require('electron'), ...isolatedDesktop(profile, path) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    await page.getByRole('button', { name: 'Planner', exact: true }).press('Enter')
    const lane = page.getByRole('combobox', { name: 'Show lane' })
    const status = page.getByRole('combobox', { name: 'Status for Practice music' })
    const move = page.getByRole('button', { name: 'Move Practice music', exact: true })
    for (const [width, height] of [[1440, 940], [720, 520]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.fonts.ready)
      await expect(page.locator('.planner-card')).toBeInViewport({ ratio: 1 })
      await expect(move).toBeInViewport({ ratio: 1 })
      expect(await page.getByRole('searchbox', { name: 'Find a card' }).evaluate(field => field.offsetWidth)).toBeGreaterThanOrEqual(150)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await expect(lane).toHaveValue('Inbox')
    await lane.selectOption('Waiting')
    await expect(status).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add card to Waiting' })).toBeVisible()
    await lane.selectOption('Inbox')
    await expect(move).toHaveText('Move')
    await expect(move).toBeDisabled()
    await status.press('a')
    await expect(status).toHaveValue('Active')
    await page.keyboard.press('Tab')
    await expect(move).toBeFocused()
    await expect(lane).toHaveValue('Inbox')
    expect((await page.evaluate(async () => (await window.vault.snapshot()).planning.Human[0].status))).toBe('Inbox')
    await page.keyboard.press('Enter')
    await expect(lane).toHaveValue('Active')
    await expect(status).toBeFocused()
    await expect(lane.locator('option:checked')).toHaveText('Active · 1')
    await page.setViewportSize({ width: 1440, height: 940 })
    await expect(lane).toHaveCount(0)
    await expect(page.locator('.planner-lane:visible')).toHaveCount(5)
    const grip = page.locator('.planner-drag-handle')
    const destination = page.locator('.planner-lane[data-status="Waiting"] .planner-lane-header')
    await grip.dragTo(destination)
    await expect(status).toHaveValue('Waiting')
    await expect(status).toBeFocused()
    await expect(move).toBeDisabled()
    expect(await page.evaluate(async () => (await window.vault.snapshot()).planning.Human[0].status)).toBe('Waiting')
    const workspace = page.locator('.work-content')
    const views = page.getByRole('radiogroup', { name: 'Planner view' })
    const picker = page.getByRole('combobox', { name: 'Planner view' })
    const board = views.getByRole('radio', { name: 'Board' })
    await board.focus()
    for (const width of [639, 640, 940, 1040]) {
      await workspace.evaluate((node, width) => { node.style.width = `${width}px` }, width)
      await expect(views).toHaveCount(width >= 640 ? 1 : 0)
      await expect(picker).toHaveCount(width === 639 ? 1 : 0)
      await expect(width === 639 ? picker : board).toBeFocused()
      await expect(page.locator('.planner-lane:visible')).toHaveCount(width === 639 ? 1 : 5)
      if (width >= 640) expect(await status.evaluate(node => node.offsetWidth)).toBeGreaterThanOrEqual(90)
      expect(await workspace.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
    }
    await workspace.evaluate(node => node.style.removeProperty('width'))
    await views.getByRole('radio', { name: 'Board' }).press('ArrowRight')
    await expect(views.getByRole('radio', { name: 'List' })).toBeFocused()
    await page.keyboard.press('Space')
    await expect(page.locator('.organizer')).toBeVisible()
    await page.setViewportSize({ width: 720, height: 520 })
    await expect(picker).toHaveValue('List')
    await expect(picker).toBeFocused()
    await picker.selectOption('Board')
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.clearDeviceMetricsOverride')
    await desktop.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      window.setSize(720, 520)
      window.webContents.setZoomFactor(1.5)
    })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(480)
    await lane.selectOption('Waiting')
    await expect(move).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})

test('one conflicted journal leaves the vault readable and the other board usable', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-conflict-'))
  const path = process.env.TALISMAN_TEST_EXECUTABLE
  const journal = join(root, '01 Machine/Planner/.recovery/Human')
  const pending = join(journal, 'pending.json')
  let desktop
  try {
    await mkdir(journal, { recursive: true })
    await writeFile(pending, 'unresolved')
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: path || require('electron'), ...isolatedDesktop(profile, path) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    await page.getByRole('button', { name: 'Planner', exact: true }).press('Enter')
    await expect(page.locator('.personal-planner')).toContainText('Human Planner is read-only')
    const result = await page.evaluate(async () => {
      const api = window.vault
      const { vaultId } = await api.snapshot()
      const draft = { title: 'Test', kind: 'Task', status: 'Inbox', due: '', body: '', priority: '', source: '' }
      const rejected = await api.savePlanning('Human', vaultId, draft).then(() => false, () => true)
      const next = await api.savePlanning('Machine', vaultId, draft)
      return [rejected, !!next.humanNotes.length, next.planning.Machine.length, !!next.planningBlocked.Human]
    })
    expect(result).toEqual([true, true, 1, true])
    expect(await readFile(pending, 'utf8')).toBe('unresolved')
    await rm(pending)
    expect(await page.evaluate(async () => (await window.vault.refresh()).planningBlocked)).toEqual({})
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})

test('schedule from Library, finish, remove, relaunch and recover the exact linked card', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-follow-up-'))
  const path = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  async function launch() {
    desktop = await electron.launch({
      executablePath: path || require('electron'), ...isolatedDesktop(profile, path),
    })
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await isolateServices(desktop, root)
    return page
  }
  try {
    const note = `${fixtureNotes[humanPath]}\n\n## Rehearsal\n\nUse the left hand.\n\n## Coda\n\nStop.`
    await writeFile(join(root, humanPath), note)
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const page = await launch()
    await page.getByRole('button', { name: 'Connect vault' }).press('Enter')
    // The Today heading exists even before the initial inventory has arrived.
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    await page.keyboard.press('Meta+k')
    await page.getByRole('searchbox', { name: 'Search tasks, notes and workflows' }).fill('Practice.md')
    await expect(page.getByRole('list', { name: 'Search results' }).getByRole('button')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Plan a follow-up' }).press('Enter')
    const modal = page.getByRole('dialog')
    await expect(modal.getByRole('textbox', { name: /title/i })).toBeFocused()
    await modal.getByRole('textbox', { name: /title/i }).fill('Run through the score')
    await modal.getByLabel('Scheduled day').fill('2027-01-15')
    await modal.getByLabel(/Heading or/).fill('Rehearsal')
    await modal.getByLabel('Link this card to a project').selectOption({ label: 'Notebook' })
    await modal.getByLabel('Due date').fill('2027-01-19')
    await modal.getByRole('button', { name: 'Create card' }).press('Enter')
    const status = page.getByRole('combobox', { name: 'Status for Run through the score' })
    await expect(status).toHaveValue('Inbox')
    // Wait for Radix to finish restoring focus before sending the next key.
    await expect(page.getByRole('button', { name: 'New card', exact: true })).toBeFocused()
    await page.getByText(/^Filters ·/).press('Enter')
    const filter = page.getByRole('combobox', { name: 'Filter by project', exact: true })
    await expect(filter).toBeVisible()
    const kinds = page.getByRole('toolbar', { name: 'Filter planning cards by type' })
    const all = kinds.getByRole('button', { name: 'All', exact: true })
    const tasks = kinds.getByRole('button', { name: 'Tasks', exact: true })
    await filter.press('Tab')
    await expect(all).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(tasks).toBeFocused()
    await expect(all).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Space')
    await expect(tasks).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Space')
    await expect(tasks).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Home')
    await expect(all).toBeFocused()
    await page.keyboard.press('Space')
    await expect(all).toHaveAttribute('aria-pressed', 'true')
    await filter.selectOption('unlinked')
    await expect(status).toHaveCount(0)
    await filter.selectOption({ label: 'Notebook' })
    await expect(status).toHaveValue('Inbox')
    await page.getByRole('button', { name: 'Complete Run through the score' }).press('Enter')
    await expect(status).toHaveValue('Done')
    const original = await page.evaluate(async () => (await window.vault.snapshot()).planning.Human[0])
    expect(original).toMatchObject({source: humanPath, sourceFragment: 'Rehearsal', status: 'Done', scheduledDay: '2027-01-15',
      due: '2027-01-19', linkedProject: '01 Machine/Projects/Notebook'})
    expect(await page.evaluate(async card => {
      const api = window.vault
      const { vaultId } = await api.snapshot()
      const attempts = await Promise.allSettled([
        api.openNote(card.source, 'different-vault'),
        api.savePlanning('Human', 'different-vault', card),
        api.removePlanning('Human', 'different-vault', card),
        api.savePlanning('Human', vaultId, { ...card, linkedProject: '01 Machine/Projects/Unknown' }, card),
      ])
      return attempts.every(attempt => attempt.status === 'rejected')
    }, original)).toBe(true)
    await page.getByRole('button', { name: 'Remove Run through the score' }).press('Enter')
    await page.getByRole('button', { name: 'Remove card' }).press('Enter')
    await expect(page.getByRole('button', { name: 'Restore Run through the score' })).toBeVisible()
    await desktop.close()
    desktop = undefined
    const next = await launch()
    await expect(next.getByText(/Last scanned/)).toBeVisible()
    await next.getByRole('button', { name: 'Planner', exact: true }).press('Enter')
    const restore = next.getByRole('button', { name: 'Restore Run through the score' })
    await expect(restore).toBeVisible()
    expect(await next.evaluate(async () => {
      const snap = await window.vault.snapshot()
      const [record] = await window.vault.archivedPlanning('Human', snap.vaultId)
      const reject = (workspace, vaultId, id) => window.vault.restorePlanning(workspace, vaultId, id).then(() => false, () => true)
      return [snap.planning.Human.length, snap.machineNotes.some(note => note.path.includes('/Archive/')),
        await reject('Human', 'different-vault', record.archiveId),
        await reject('Human', snap.vaultId, '../invalid'), await reject('Machine', snap.vaultId, record.archiveId)]
    })).toEqual([0, false, true, true, true])
    await restore.press('Enter')
    await expect(restore).toHaveCount(0)
    expect(await next.evaluate(async () => (await window.vault.snapshot()).planning.Human)).toEqual([original])
    await next.locator('.planner-linked').press('Enter')
    await expect.poll(() => desktop.evaluate(() => globalThis.openedNoteUri)).toMatch(/Practice\.md/)
    await next.getByRole('button', { name: 'Read source · Rehearsal' }).press('Enter')
    const preview = next.getByRole('region', { name: 'Note preview' })
    await expect(preview).toContainText('Use the left hand.')
    await expect(preview).not.toContainText('Stop.')
    await next.getByRole('button', { name: 'Close details' }).press('Enter')
    await expect(next.getByRole('button', { name: 'Read source · Rehearsal' })).toBeFocused()
    await expect(next.getByRole('button', { name: 'Reopen Run through the score' })).toBeVisible()
    expect(await readFile(join(root, humanPath), 'utf8')).toEqual(note)
    const index = '01 Machine/Projects/Notebook/Tasks.md'
    expect(await readFile(join(root, index), 'utf8')).toBe(fixtureNotes[index])
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
