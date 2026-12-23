import { _electron as electron, expect, test } from '@playwright/test'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createVault, fixtureNotes, isolatedDesktop, isolateServices } from './fixture.mjs'

test('Operations keeps the canvas and separates documentation, disconnected controls and dated evidence', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-operations-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const workflow = '01 Machine/Workflows/Notebook/README.md'
  const project = '01 Machine/Projects/Machine Intelligence'
  const report = `${project}/Runs/2026-12-23.md`
  const run = (date, detail) => `---\nproject: Machine Intelligence\ndate: ${date}\n---\n# Machine Intelligence run — ${date}\n\n${detail}`
  const sources = {
    [workflow]: `${fixtureNotes[workflow]}\n\n## Steps\n1. Inspect \`01 Machine/Scripts/notebook.py\`.\n\n\`\`\`\n\`hidden.py\`\n\`\`\``,
    '01 Machine/Workflows/Draft/README.md': '# Draft workflow\n\n- **Status:** Verified manually on 2026-12-20',
    '01 Machine/Workflows/Review/README.md': '# Review workflow\n\n- **Last run:** Report pending',
    [report]: run('2026-12-23', 'Local run completed. Graphify failed; see health checks.'),
    [`${project}/Runs/2026-12-21.md`]: run('2026-12-21', 'Local run completed. Graphify verified.'),
    [`${project}/Runs/2026-12-24.md`]: '# Unrelated note',
    [`${project}/Health/2026-12-23.md`]: '---\nproject: Machine Intelligence\nkind: health\ndate: 2026-12-23\n---\n# System health\n\n- Human baseline: matches. modified: 0 · deleted: 0',
  }
  let desktop
  try {
    for (const [path, body] of Object.entries(sources)) {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), body)
    }
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({
      executablePath: executable || createRequire(import.meta.url)('electron'),
      ...isolatedDesktop(profile, executable),
    })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    await page.getByRole('button', { name: 'Connect vault' }).click()
    await expect(page.getByText(/Last scanned/)).toBeVisible()
    const button = name => page.getByRole('button', { name, exact: true })
    const tab = name => page.getByRole('tab', { name, exact: true })
    const panel = page.getByRole('tabpanel')
    const expectSource = async path => {
      await expect.poll(async () => {
        const uri = await desktop.evaluate(() => globalThis.openedNoteUri)
        return uri ? new URL(uri).searchParams.get('path') : null
      }).toBe(join(await realpath(root), path))
    }
    await button('Machine').click()
    await button('Operations').click()
    await expect(tab('Canvas')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('list', { name: 'Workflow stages' })).toBeVisible()
    const search = page.getByRole('searchbox', { name: /Filter workflows/ })
    await search.fill('Notebook')
    await panel.getByRole('region', { name: 'Workflow index' }).getByRole('button', { name: /Notebook workflow/ }).press('Enter')
    await panel.getByRole('button', { name: /Trigger \/ schedule/ }).press('Enter')
    await tab('Canvas').press('ArrowRight')
    await expect(tab('Scripts')).toBeFocused()
    await expect(panel).toContainText('Agent not connected')
    await expect(panel).toContainText('Scheduler not connected')
    await expect(button('Run now')).toBeDisabled()
    await expect(panel).toContainText('01 Machine/Scripts/notebook.py')
    await expect(panel).not.toContainText('hidden.py')
    await panel.getByRole('button', { name: /Open in Obsidian: Notebook workflow/ }).press('Enter')
    await expectSource(workflow)
    await page.setViewportSize({ width: 720, height: 520 })
    await tab('Scripts').press('ArrowRight')
    await expect(tab('Schedules')).toBeFocused()
    await expect(button('Edit schedule')).toBeDisabled()
    await expect(panel).toContainText('Live state and next run are unknown')
    await expect(panel).toContainText('Run at the top of each hour in Asia/Manila.')
    await expect(panel).toContainText('No schedule indexed.')
    await expect(panel.locator('.wc-connections time')).toHaveAttribute('datetime', /^\d{4}-\d\d-\d\dT/)
    await tab('Schedules').press('ArrowRight')
    await expect(tab('Run History')).toBeFocused()
    await expect(button('Retry run')).toBeDisabled()
    const notes = panel.getByRole('listitem')
    await expect(notes).toHaveCount(4)
    await expect(notes.first()).toContainText('Failed')
    await expect(notes.first().locator('time')).toHaveAttribute('datetime', '2026-12-23')
    await expect(notes.nth(1)).toContainText('2026-12-22 — dry run')
    await expect(notes.nth(2)).toContainText('Document date')
    await expect(notes.nth(2)).toContainText('No indexed result')
    await expect(notes.last()).toContainText('No indexed date')
    await expect(notes.last().locator('time')).toHaveCount(0)
    await expect(panel).not.toContainText('Human baseline')
    await expect(panel).not.toContainText('Draft workflow')
    await notes.first().getByRole('button').press('Enter')
    await expectSource(report)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await tab('Run History').press('Home')
    await expect(tab('Canvas')).toBeFocused()
    await expect(search).toHaveValue('Notebook')
    await expect(panel.getByRole('heading', { name: 'Trigger / schedule details' })).toBeVisible()
    for (const [path, body] of Object.entries(sources)) expect(await readFile(join(root, path), 'utf8')).toBe(body)
  } finally {
    await desktop?.close()
    await Promise.all([root, profile].map(path => rm(path, { recursive: true, force: true })))
  }
})
