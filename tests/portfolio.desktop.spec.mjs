import { _electron as electron, expect, test } from '@playwright/test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)
const id = n => `30351328-dc98-4aae-a8ee-${String(n).padStart(12, '0')}`

test('lane settings persist without blocking moves; portfolio links drill into recorded evidence', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-portfolio-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  let desktop
  try {
    const folder = join(root, '01 Machine/Planner/Human')
    await mkdir(folder, { recursive: true })
    const fixtures = [
      ['Launch', 'Goal', 'Active', { nextAction: 'Book venue' }],
      ['Draft', 'Task', 'Done', { parentGoal: id(0), milestone: true, blocker: 'Old blocker' }, '2001-01-01'],
      ['Rehearse', 'Task', 'Inbox', { parentGoal: id(0), milestone: true }, '2001-01-02'],
      ['Production', 'Project', 'Waiting', { blocker: 'Awaiting deposit', dependsOn: [id(1), id(2), id(99)] }],
      ['Transport', 'Need', 'Planned', { benefit: 'On time', cost: '$12', urgency: 'Soon', tradeOff: 'Early start' }],
      ['Speakers', 'Want', 'Planned', { benefit: 'Clear sound' }],
      ['Undated', 'Task', 'Planned', { milestone: true }],
    ]
    for (const [n, [title, kind, status, details, due = '']] of fixtures.entries()) {
      const planningDetails = JSON.stringify({ version: 1, ...details })
      await writeFile(join(folder, `${id(n)}.md`),
        `---\nplanner: true\ntitle: ${title}\nkind: ${kind}\nstatus: ${status}\ndue: "${due}"\npriority: ""\nsource: ""\nplanningDetails: ${planningDetails}\n---\n`)
    }
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    await writeFile(join(profile, 'vault-location.json'), JSON.stringify(root))
    desktop = await electron.launch({ executablePath: executable || require('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: true })
    const planner = async () => {
      await expect(page.getByText(/Last scanned/)).toBeVisible()
      await button('Planner').press('Enter')
    }
    await planner()
    const settings = page.locator('.planner-lanes > summary')
    const limit = page.getByLabel('Active WIP limit', { exact: true })
    await expect(limit).toBeHidden()
    await settings.press('Enter')
    await limit.fill('1')
    await page.getByLabel('Active position', { exact: true }).selectOption('1')
    await page.reload()
    await planner()
    await settings.press('Enter')
    await expect(limit).toHaveValue('1')
    await expect(page.locator('.planner-lane').first()).toHaveAttribute('data-status', 'Active')
    await settings.press('Enter')
    await page.setViewportSize({ width: 1440, height: 940 })
    const status = page.getByRole('combobox', { name: 'Status for Rehearse' })
    await status.selectOption('Active')
    await button('Move Rehearse').press('Enter')
    await expect(page.locator('.planner-lane[data-status="Active"] .planner-card')).toHaveCount(2)
    await expect(page.locator('.planner-lane[data-status="Active"]')).toContainText('Over limit · 2/1')
    await settings.press('Enter')
    await button('Reset lanes').press('Enter')
    await expect(limit).toHaveValue('')
    await expect(page.locator('.planner-lane').first()).toHaveAttribute('data-status', 'Inbox')
    await settings.press('Enter')

    await page.setViewportSize({ width: 720, height: 520 })
    const portfolio = page.locator('.planner-portfolio')
    const list = portfolio.locator('.portfolio-list')
    await expect(list).toBeHidden()
    await page.locator('.planner-portfolio > summary').press('Enter')
    await list.getByText('1 of 2 linked cards done').press('Enter')
    const trigger = list.getByRole('button', { name: 'Edit Rehearse' })
    await trigger.press('Enter')
    await expect(page.getByRole('dialog').getByLabel(/Title/)).toHaveValue('Rehearse')
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await button('Overdue milestones · 1').press('Enter')
    await expect(list).toContainText('Rehearse')
    await expect(list.locator('time')).toHaveText('2001-01-02')
    await button('Blockers · 1').press('Enter')
    await expect(list).toContainText('Awaiting deposit')
    await expect(list).toContainText('Rehearse')
    await expect(list).toContainText('unavailable card')
    await expect(list).not.toContainText('Draft')
    await button('Missing next actions · 1').press('Enter')
    await expect(list).toContainText('Production')
    await button('Needs and wants · 2').press('Enter')
    const row = title => portfolio.getByRole('row').filter({ hasText: title }).getByRole('cell')
    await expect(row('Transport')).toHaveText(['On time', '$12', 'Soon', 'Early start'])
    await expect(row('Speakers')).toHaveText(['Clear sound', '', '', ''])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await page.evaluate(() => {
      const key = Object.keys(localStorage).find(name => name.endsWith(':Human:lanes'))
      if (!key) throw new Error('Expected workspace-scoped lane settings')
      localStorage.setItem(key, JSON.stringify({
        order: ['Done', 'Done', 'Unknown', 'Inbox', 'Active'], limits: { Active: -1, Waiting: 1.5, Done: '12' },
      }))
    })
    await page.reload()
    await planner()
    await settings.press('Enter')
    await expect(page.locator('.planner-lane-settings strong')).toHaveText(['Inbox', 'Planned', 'Active', 'Waiting', 'Done'])
    for (const field of await page.locator('.planner-lane-settings input').all()) await expect(field).toHaveValue('')
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
