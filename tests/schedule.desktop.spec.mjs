import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('keyboard scheduling, overlap, capacity and status changes preserve the separate deadline', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-schedule-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    const folder = join(root, '01 Machine/Planner/Human')
    await mkdir(folder, { recursive: true })
    for (const [index, title] of ['Piano lesson', 'Sight reading'].entries()) {
      await writeFile(join(folder, `30351328-dc98-4aae-a8ee-0cc82a73c68${index}.md`),
        `---\nplanner: true\ntitle: ${title}\nkind: Task\nstatus: Inbox\ndue: "2027-01-18"\npriority: ""\nsource: ""\n---\n`)
    }
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    desktop = await electron.launch({ executablePath: executable || require('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await isolateServices(desktop, root)
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Planner').press('Enter')
    await page.getByRole('radio', { name: 'Week', exact: true }).press('Space')
    const modal = page.getByRole('dialog')
    const lesson = page.getByRole('button', { name: /^Schedule Piano lesson ·/ })
    const time = modal.getByLabel('Scheduled time', { exact: true })
    const scheduled = modal.getByLabel('Scheduled day', { exact: true })
    const save = modal.getByRole('button', { name: 'Save changes' })
    await lesson.press('Enter')
    await expect(time).toBeFocused()
    await scheduled.fill('2026-03-08')
    await time.fill('02:30')
    await modal.getByLabel('Time zone').selectOption('America/New_York')
    await save.press('Enter')
    await expect(modal.getByRole('alert')).toContainText('does not exist')
    await modal.getByRole('button', { name: 'Cancel' }).press('Enter')
    await expect(button('Keep editing')).toBeFocused()
    await button('Keep editing').press('Enter')
    await expect(time).toHaveValue('02:30')
    await page.keyboard.press('Escape')
    await button('Discard changes').press('Enter')
    await expect(lesson).toBeFocused()
    await lesson.press('Enter')
    await scheduled.fill('2027-01-06')
    await time.fill('09:00')
    await modal.getByLabel('Estimate (minutes)').fill('60')
    await save.press('Enter')
    const edit = page.getByRole('button', { name: /^Edit Piano lesson ·/ })
    await expect(edit).toBeFocused()
    const second = page.getByRole('button', { name: /^Schedule Sight reading ·/ })
    for (const [width, height] of [[1440, 940], [720, 520]]) {
      await page.setViewportSize({ width, height })
      await expect(page.locator('.schedule-track:visible')).toHaveCount(width === 720 ? 1 : 7)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await second.press('Enter')
    await expect(scheduled).toHaveValue('2027-01-06')
    await time.fill('09:30')
    await modal.getByLabel('Estimate (minutes)').fill('45')
    await save.press('Enter')
    await expect(modal).toBeHidden()
    const summary = page.locator('.schedule-summary')
    await expect(summary).toContainText('Overlap')
    await page.getByLabel('Daily capacity (minutes)').fill('75')
    await expect(summary).toContainText('1h 45m / 1h 15m · Over capacity')
    await button('Next week').press('Enter')
    await expect(edit).toHaveCount(0)
    await button('Previous week').press('Enter')
    const picker = page.getByRole('combobox', { name: 'Planner view' })
    await expect(picker).toHaveValue('Week')
    await picker.selectOption('Month')
    await expect(edit).toBeVisible()
    await button('Next month').press('Enter')
    await expect(edit).toHaveCount(0)
    await button('Previous month').press('Enter')
    await edit.press('Enter')
    await expect(modal.getByLabel('Due date')).toHaveValue('2027-01-18')
    await modal.getByLabel('Estimate (minutes)').fill('30')
    await save.press('Enter')
    await expect(edit).toBeFocused()
    await expect(summary).toContainText('1h 15m / 1h 15m')
    await expect(summary).not.toContainText('Overlap')
    await page.getByRole('searchbox', { name: 'Find a card' }).fill('Piano')
    await expect(summary).toContainText('30m / 1h 15m')
    await picker.selectOption('Agenda')
    await expect(page.locator('.planner-agenda')).toContainText('09:00')
    await picker.selectOption('Board')
    await button('Complete Piano lesson').press('Enter')
    await expect(button('Reopen Piano lesson')).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Status for Piano lesson' })).toHaveValue('Done')
    const record = await page.evaluate(async () => (await window.vault.snapshot()).planning.Human.find(card => card.title === 'Piano lesson'))
    expect(record).toMatchObject({
      scheduledDay: '2027-01-06', scheduledTime: '09:00', estimateMinutes: 30,
      timeZone: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
      due: '2027-01-18', status: 'Done',
    })
    await picker.selectOption('Week')
    await expect(summary).toContainText('0m / 1h 15m')
    await expect(edit).toBeVisible()
  } catch (error) {
    await desktop?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy()))
    throw error
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
