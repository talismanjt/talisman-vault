import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, fixtureNotes, humanPath, isolatedDesktop, isolateServices, taskPath, taskTitle } from './fixture.mjs'

const executable = process.env.TALISMAN_TEST_EXECUTABLE
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function journey(run) {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-recovery-'))
  let desktop
  async function launch() {
    await desktop?.close()
    desktop = await electron.launch({
      executablePath: executable || createRequire(import.meta.url)('electron'), ...isolatedDesktop(profile, executable),
    })
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await isolateServices(desktop, root)
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    return page
  }
  try {
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await run(join(root, '01 Machine'), launch, () => desktop)
    for (const [path, text] of Object.entries(fixtureNotes)) {
      if (path.startsWith('00 Human/')) expect(await readFile(join(root, path), 'utf8')).toBe(text)
    }
  } catch (error) {
    await desktop?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy())).catch(() => {})
    throw error
  } finally {
    await desktop?.close()
    await Promise.all([root, profile].map(folder => rm(folder, { recursive: true, force: true })))
  }
}

test('compact Planner restores lane, focus and scroll across workspaces, Today and restart', async () => {
  await journey(async (machine, launch) => {
    const cards = join(machine, 'Planner/Human')
    await mkdir(cards, { recursive: true })
    for (let i = 0; i < 36; i++) {
      await writeFile(join(cards, `${randomUUID()}.md`),
        `---\nplanner: true\ntitle: Drill ${i}\nkind: Task\nstatus: ${i ? 'Waiting' : 'Inbox'}\npriority: ""\ndue: ""\nsource: ""\n---\n`)
    }
    let page = await launch()
    const compact = () => page.setViewportSize({ width: 720, height: 520 })
    await compact()
    const go = async name => {
      await button(page, name).press('Enter', { timeout: 5000 })
      // Let the shell finish transferring focus before sending the next key.
      if (['Today', 'Machine', 'Human'].includes(name)) {
        await expect(page.getByRole('heading', { name: 'Today', level: 1, exact: true })).toBeFocused()
      }
    }
    const lane = () => page.getByRole('combobox', { name: 'Show lane' })
    const search = () => page.getByRole('searchbox', { name: 'Find a card' })
    const item = () => button(page, 'Edit Drill 22')
    await go('Planner')
    await search().fill('Drill')
    await lane().selectOption('Waiting')
    await page.evaluate(() => document.fonts.ready)
    await item().evaluate(el => { el.scrollIntoView({ block: 'center' }); el.focus() })
    const top = await page.evaluate(() => scrollY)
    expect(top).toBeGreaterThan(500)
    const restore = async () => {
      await go('Planner')
      await expect(search()).toHaveValue('Drill')
      await expect(lane()).toHaveValue('Waiting')
      await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0)
      await expect(item()).toBeFocused()
      await expect(item()).toBeInViewport()
    }
    await go('Machine')
    await go('Planner')
    await expect(page.getByRole('heading', { name: 'Planner', level: 1, exact: true })).toBeFocused()
    await expect(search()).toHaveValue('')
    await expect(lane()).toHaveValue('Inbox')
    await go('Human')
    await restore()
    await go('Today')
    await go('All goals today')
    await expect(search()).toHaveValue('')
    await search().fill('Temporary')
    await go('Today')
    await restore()
    await go('Today')
    page = await launch()
    await compact()
    await restore()
  })
})

test('a private backup needs schedule consent and recovers into a separate folder after restart', async () => {
  test.skip(process.platform !== 'darwin')
  const destination = await mkdtemp(join(tmpdir(), 'talisman-backup-'))
  try {
    await journey(async (_machine, launch, app) => {
      async function setup(approve) {
        await app().evaluate(({ dialog }, { destination, approve }) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] })
          dialog.showMessageBox = async (_win, options) => ({
            response: approve && ['Enable backups', 'Recover backup'].includes(options.buttons[1]) ? 1 : 0,
          })
        }, { destination, approve })
      }
      const page = await launch()
      await setup(false)
      const ref = await page.evaluate(async () => {
        const { vaultId } = await window.vault.snapshot()
        const { createdAt } = await window.vault.utilities.backup(vaultId)
        return { vaultId, createdAt }
      })
      const daily = () => page.evaluate(ref => window.vault.utilities.setBackupSchedule({ ...ref, frequency: 'daily' }), ref)
      expect(await daily()).toBeNull()
      expect((await page.evaluate(() => window.vault.utilities.backupStatus())).frequency).toBe('off')
      await setup(true)
      expect((await daily()).frequency).toBe('daily')
      const next = await launch()
      await setup(true)
      const result = await next.evaluate(async ref => {
        const api = window.vault.utilities
        const status = await api.backupStatus()
        const off = await api.setBackupSchedule({ ...ref, frequency: 'off' })
        const recovered = await api.recoverBackup(ref)
        return { before: status.frequency, after: off.frequency, path: recovered.path }
      }, ref)
      expect(result).toMatchObject({ before: 'daily', after: 'off' })
      expect(result.path).toContain(`${destination.split('/').at(-1)}/`)
      expect(await readFile(join(result.path, humanPath), 'utf8')).toBe(fixtureNotes[humanPath])
    })
  } finally {
    await rm(destination, { recursive: true, force: true })
  }
})

test('watch removal through IPC keeps Human notes and restores the dated record after restart', async () => {
  test.skip(process.platform !== 'darwin')
  await journey(async (machine, launch) => {
    for (const dir of ['Workflows/YouTube Import', 'Projects/YouTube Import', 'Scripts']) {
      await mkdir(join(machine, dir), { recursive: true })
    }
    for (const script of ['youtube_import.py', 'youtube_note.py']) {
      await writeFile(join(machine, 'Scripts', script), 'WATCH_RECOVERY_VERSION = 1\nraise Exception("never execute")\n')
    }
    await writeFile(join(machine, 'Workflows/YouTube Import/.import.lock'), '')
    await writeFile(join(machine, 'Workflows/YouTube Import/.last-intake.json'), JSON.stringify({
      version: 1, day: '2026-12-22', at: '2025-12-22T00:00:00.000Z', entries: 1, pending: 0,
    }))
    const dir = join(machine, 'Outputs/2026-12-22 YouTube')
    const rows = { '0123456789A': { title: 'Practice video', topic: 'piano', note: 'Practice video.md' } }
    const history = join(dir, 'history.json')
    await writeFile(history, JSON.stringify(rows))
    await writeFile(join(dir, 'Watch Log.md'), '# YouTube · 2026-12-22\n\n[[YouTube Index]] · #youtube/history\n\n- [Practice video](https://youtu.be/0123456789A) · #youtube/piano\n')
    async function open() {
      const page = await launch()
      await button(page, 'Videos').press('Enter')
      await button(page, 'Watch history').press('Enter')
      return page
    }
    const page = await open()
    await expect(page.locator('.video-import-status')).toContainText('Last recorded intake:')
    await page.getByRole('checkbox', { name: /Select Practice video watched/i }).check()
    await button(page, 'Preview removal').press('Enter')
    await expect(page.getByRole('dialog')).toContainText('2026-12-22 Manila')
    await expect(button(page, 'Cancel')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button(page, 'Preview removal')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(button(page, 'Cancel')).toBeFocused()
    await expect(button(page, 'Remove records')).toBeEnabled()
    await page.keyboard.press('Tab')
    await expect(button(page, 'Remove records')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.video-removed > summary')).toBeVisible()
    expect(JSON.parse(await readFile(history, 'utf8'))).toEqual({})
    const next = await open()
    await next.locator('.video-removed > summary').press('Enter')
    await button(next, 'Undo removal').press('Enter')
    await expect(next.getByRole('checkbox', { name: /Select Practice video watched/i })).toBeVisible()
    expect(JSON.parse(await readFile(history, 'utf8'))).toEqual(rows)
  })
})

test('quick capture protects a draft and links a Machine task without changing the original', async () => {
  await journey(async (machine, launch) => {
    const page = await launch()
    await page.keyboard.press('Meta+n')
    const modal = page.getByRole('dialog')
    await modal.getByLabel(/Title/).fill('Check the examples')
    await page.keyboard.press('Meta+,')
    await page.keyboard.press('Meta+k')
    await expect(modal.getByLabel(/Title/)).toHaveValue('Check the examples')
    await button(modal, 'Create card').press('Enter')
    await expect(button(page, 'Edit Check the examples')).toBeVisible()
    await button(page, 'Machine').press('Enter')
    await button(page, 'Kanban').press('Enter')
    await page.locator(`[data-task-path="${taskPath}"]`).press('Enter')
    await button(page, 'Plan a follow-up').press('Enter')
    await expect(modal.getByLabel(/Title/)).toHaveValue(`Follow up: ${taskTitle}`)
    await button(modal, 'Create card').press('Enter')
    await expect(modal).toBeHidden()
    expect(await page.evaluate(async () => (await window.vault.snapshot()).planning.Machine[0])).toMatchObject({
      source: taskPath, linkedProject: '01 Machine/Projects/Notebook', status: 'Inbox',
    })
    expect(await readFile(join(machine, '..', taskPath), 'utf8')).toBe(fixtureNotes[taskPath])
  })
})

test('complete one repeat, reload and check the week and history without ending the series', async () => {
  await journey(async (machine, launch) => {
    const folder = join(machine, 'Planner/Human')
    await mkdir(folder, { recursive: true })
    const day = new Intl.DateTimeFormat('en-CA').format(new Date())
    await writeFile(join(folder, '30351328-dc98-4aae-a8ee-0cc82a73c680.md'),
      `---\nplanner: true\ntitle: Scales\nkind: Task\nstatus: Active\ndue: ""\npriority: ""\nsource: ""\nscheduledDay: "${day}"\nrecurrence:\n  frequency: daily\n  mode: scheduled\nplanningDetails:\n  version: 1\n  nextAction: Practise\n---\n`)
    const page = await launch()
    await button(page, 'Planner').press('Enter')
    await expect(page.locator('.planner-card')).toContainText('Practise')
    const view = name => page.getByRole('radio', { name, exact: true })
    await view('Week').press('Space')
    const today = page.locator('.schedule-all-day [data-selected="true"]')
    await expect(today).toContainText('Scales')
    await page.locator('.series-queue summary').press('Enter')
    await button(page, 'Complete occurrence').first().press('Enter')
    await expect(page.locator('.series-queue')).toContainText('Occurrence completed')
    await expect(today.getByRole('button')).toHaveCount(0)
    await view('Agenda').press('Space')
    const tomorrow = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10)
    await expect(page.locator('.planner-agenda time')).toHaveAttribute('datetime', tomorrow)
    await view('Week').press('Space')
    const next = await launch()
    await button(next, 'Planner').press('Enter')
    await next.locator('.series-queue summary').press('Enter')
    await button(next.locator('.series-queue'), 'History').press('Enter')
    await expect(next.locator('.series-queue li')).toContainText(`Completed ${day}`)
    expect(await next.evaluate(async () => (await window.vault.snapshot()).planning.Human[0])).toMatchObject({
      status: 'Active', planningDetails: { nextAction: 'Practise' },
      recurrence: { exceptions: [{ day, type: 'complete', completedOn: day }] },
    })
  })
})
