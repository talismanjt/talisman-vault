import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('organize cards, preview hidden selections, review workload and undo a rollover', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-organizer-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    const folder = join(root, '01 Machine/Planner/Human')
    await mkdir(folder, { recursive: true })
    const upcoming = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
    const fixtures = [
      ['Piano lesson', 'Inbox', 'due: "2001-01-18"\nscheduledDay: "2001-01-17"\nscheduledTime: "02:30"\ntimeZone: America/New_York\nlinkedProject: 01 Machine/Projects/Notebook\ngoalDate: "2099-01-20"'],
      ['Piano recital', 'Waiting', 'due: "2099-01-19"'],
      ['Warm up', 'Planned', `due: ""\nscheduledDay: "${upcoming}"\nestimateMinutes: 75`],
      ...Array.from({ length: 99 }, (_, i) => [`Finished ${i}`, 'Done', 'due: ""']),
    ]
    for (const [index, [title, status, fields]] of fixtures.entries()) {
      await writeFile(join(folder, `30351328-dc98-4aae-a8ee-${String(index).padStart(12, '0')}.md`),
        `---\nplanner: true\ntitle: ${title}\nkind: Task\nstatus: ${status}\n${fields}\npriority: ""\nsource: ""\n---\n`)
    }
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    desktop = await electron.launch({ executablePath: executable || require('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await isolateServices(desktop, root)
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    const button = name => page.getByRole('button', { name, exact: true })
    const search = page.getByRole('searchbox', { name: 'Find a card' })
    const organizer = page.locator('.organizer')
    const summary = selector => organizer.locator(`.${selector} > summary`)
    const modal = page.getByRole('alertdialog')
    const readCard = title => page.evaluate(async name =>
      (await window.vault.snapshot()).planning.Human.find(card => card.title === name), title)
    const checkWidth = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await button('Planner').press('Enter')
    await page.getByRole('radio', { name: 'List', exact: true }).press('Space')
    await button('Select first 100').press('Enter')
    await expect(organizer).toContainText('100 selected · 0 hidden · Limit reached')
    await expect(organizer.locator('tbody input[type="checkbox"]:checked')).toHaveCount(100)
    await button('Clear selection').press('Enter')
    await search.fill('Piano')
    await page.setViewportSize({ width: 720, height: 520 })
    await checkWidth()
    await expect(button('Edit Piano lesson')).toBeInViewport()
    await summary('organizer-columns').press('Enter')
    await organizer.getByRole('checkbox', { name: 'Goal date', exact: true }).press('Space')
    await summary('organizer-columns').press('Enter')
    await organizer.getByLabel('Sort by', { exact: true }).selectOption('Title')
    await button('Descending order').press('Enter')
    await expect(organizer.locator('.organizer-title').first()).toHaveText('Piano recital')
    await organizer.getByLabel('Group by', { exact: true }).selectOption('Project')
    await expect(organizer.locator('.organizer-group').first()).toContainText('Notebook')
    await button('Select visible').press('Enter')
    await search.fill('recital')
    await expect(organizer).toContainText('2 selected · 1 hidden')
    await organizer.getByLabel('New status').selectOption('Active')
    const preview = button('Preview status change')
    await preview.press('Enter')
    await expect(modal).toContainText('Piano lesson · Notebook · Hidden')
    await expect(modal).toContainText('2 affected (1 hidden)')
    await expect(modal).toContainText('02:30 America/New_York')
    await expect(modal).toContainText('Deadline: 2001-01-18')
    await expect(button('Cancel')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(preview).toBeFocused()
    expect((await readCard('Piano lesson')).status).toBe('Inbox')
    await preview.press('Enter')
    await button('Confirm status change').press('Enter')
    await expect(modal).toBeHidden()
    expect((await readCard('Piano lesson')).status).toBe('Active')
    expect((await readCard('Piano recital')).status).toBe('Active')
    await summary('organizer-history').press('Enter')
    await organizer.getByRole('button', { name: /^Undo / }).press('Enter')
    await button('Confirm undo').press('Enter')
    await expect(modal).toBeHidden()
    await expect(organizer).toContainText('Undone')
    await search.fill('Piano')
    await page.getByRole('combobox', { name: 'Planner view' }).selectOption('Timeline')
    const track = organizer.locator('.organizer-track').filter({ hasText: 'Notebook' })
    await expect(track.locator('time')).toHaveText(['2001-01-17', '2001-01-18', '2099-01-20'])
    await expect(track).toContainText('Deadline · Overdue')
    await expect(track).toContainText('Goal date')
    await checkWidth()
    await search.fill('')
    await page.getByRole('combobox', { name: 'Planner view' }).selectOption('Review')
    await expect(organizer).toContainText('1h 15m known')
    await checkWidth()
    const queues = organizer.getByRole('group', { name: 'Review queues' })
    await queues.getByRole('button', { name: /^Done/ }).press('Enter')
    await expect(organizer).toContainText('Completion dates are not recorded.')
    await queues.getByRole('button', { name: /^Overdue/ }).press('Enter')
    await organizer.getByRole('checkbox', { name: 'Select Piano lesson' }).press('Space')
    const day = organizer.getByLabel('Roll over to')
    await day.fill('2026-03-08')
    await button('Preview rollover').press('Enter')
    await expect(modal).toContainText('missing or ambiguous')
    await expect(button('Confirm rollover')).toBeDisabled()
    await button('Cancel').press('Enter')
    await day.fill('2027-01-19')
    await button('Preview rollover').press('Enter')
    await expect(modal).toContainText('2027-01-19 · 02:30 America/New_York')
    await expect(modal).toContainText('Deadlines and goal dates stay unchanged.')
    await button('Confirm rollover').press('Enter')
    await expect(modal).toBeHidden()
    expect(await readCard('Piano lesson')).toMatchObject({
      status: 'Inbox', scheduledDay: '2027-01-19', scheduledTime: '02:30', timeZone: 'America/New_York',
      due: '2001-01-18', goalDate: '2099-01-20',
    })
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.getByRole('radio', { name: 'List', exact: true }).press('Space')
    await expect(organizer.getByLabel('Group by', { exact: true })).toHaveValue('Project')
    await expect(organizer.getByLabel('Sort by', { exact: true })).toHaveValue('Title')
    await expect(organizer.getByRole('columnheader', { name: 'Goal date' })).toBeVisible()
    await checkWidth()
    await summary('organizer-history').press('Enter')
    await organizer.getByRole('button', { name: /^Undo / }).press('Enter')
    await button('Confirm undo').press('Enter')
    await expect(modal).toBeHidden()
    expect((await readCard('Piano lesson')).scheduledDay).toBe('2001-01-17')
  } catch (error) {
    await desktop?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy()))
    throw error
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
