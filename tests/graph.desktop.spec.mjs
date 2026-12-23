import { _electron as electron, test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, realpath, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedDesktop, isolateServices } from './fixture.mjs'
import { createFieldGuide, mapTask, trail } from './marketing-fixture.mjs'

const wide = { width: 1440, height: 940 }
const compact = { width: 720, height: 520 }
const project = '01 Machine/Projects/Field Guide'
const task = `${project}/Tasks/${mapTask}.md`
const decisions = `${project}/Decisions`
const human = '00 Human/6 - Main Notes'
const output = process.env.TALISMAN_GRAPH_CAPTURES

async function launch(testBody, populate) {
  const root = await mkdtemp(join(tmpdir(), 'graph-journey-'))
  const profile = join(root, 'profile')
  let desktop
  try {
    await mkdir(profile)
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const vault = await createFieldGuide(root)
    await populate?.(vault)
    const packaged = process.env.TALISMAN_TEST_EXECUTABLE
    desktop = await electron.launch({
      executablePath: packaged || createRequire(import.meta.url)('electron'), ...isolatedDesktop(profile, packaged),
    })
    expect(await realpath(await desktop.evaluate(({ app }) => app.getPath('userData')))).toBe(await realpath(profile))
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(6500)
    await isolateServices(desktop, vault)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize(wide)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const button = name => page.getByRole('button', { name, exact: true })
    const look = async (theme, surface, layout = 'sidebar') => {
      await page.evaluate(prefs => localStorage.setItem('talisman-preferences-v1', JSON.stringify(prefs)),
        { theme, surface, layout, motion: 'off', wallpaper: 'emerald' })
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    }
    const canvas = page.locator('.note-map canvas')
    async function capture(name) {
      await page.mouse.move(0, 0)
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        if (document.documentElement.scrollWidth > innerWidth) throw Error('Horizontal overflow')
      })
      const { width, height } = await canvas.boundingBox()
      console.log(`${name}: ${width} × ${height} canvas`)
      if (!output) return
      expect(output.split('/')).not.toContain('00 Human')
      await expect(page.locator('.vault-name')).toHaveText('Field Guide')
      await mkdir(output, { recursive: true })
      await page.screenshot({ path: join(output, `${name}.png`), scale: 'css', animations: 'disabled', caret: 'hide' })
    }
    await expect.poll(() => page.evaluate(() => localStorage.getItem('talisman-preferences-v1'))).toBeTruthy()
    await look('dark', 'illustrated')
    await button('Connect vault').click()
    await expect(page.locator('.vault-name')).toHaveText('Field Guide', { timeout: 15000 })
    await testBody({ page, canvas, button, vault, capture, look, desktop })
    expect(errors).toEqual([])
  } finally {
    try { await desktop?.close() } finally { await rm(root, { recursive: true, force: true }) }
  }
}

test('Human: explore, explain, read, return and review without editing sources', async () => {
  await launch(async ({ page, canvas, button, vault, capture, look, desktop }) => {
    const original = await readFile(join(vault, human, 'Fern hollow.md'))
    await button('Knowledge graph').click()
    await expect(canvas).toBeInViewport({ ratio: 1 })
    expect((await canvas.boundingBox()).height).toBeGreaterThanOrEqual(752)
    await expect(page.getByRole('complementary')).toHaveCount(0)
    await capture('Human')
    await page.setViewportSize(compact)
    await expect(canvas).toBeInViewport({ ratio: 1 })
    expect((await canvas.boundingBox()).height).toBeGreaterThanOrEqual(340)
    await capture('Human compact')
    await button('Find a path').press('Enter')
    await expect(page.getByRole('searchbox', { name: 'From' })).toBeFocused()
    await expect(page.getByRole('button', { name: 'Zoom in' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(button('Find a path')).toBeFocused()
    await button('Expand graph').click()
    await expect(page.locator('.command-bar')).toBeHidden()
    await expect(canvas).toBeInViewport({ ratio: 1 })
    expect((await canvas.boundingBox()).width).toBe(compact.width)
    await capture('Human expanded')
    await page.keyboard.press('Escape')
    await expect(button('Expand graph')).toBeVisible()
    await page.setViewportSize(wide)
    await canvas.press(']')
    await canvas.press('Enter')
    await expect(page.getByRole('complementary')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(canvas).toBeFocused()
    const search = page.getByRole('searchbox', { name: /Search Human notes/ })
    await search.fill('Fern hollow')
    await search.press('Enter')
    await expect(page.getByRole('list', { name: 'Related reading' })).toContainText('Creek crossing')
    await button('Focus here').click()
    await page.getByLabel('Depth', { exact: true }).selectOption('2')
    await page.getByLabel('Direction', { exact: true }).selectOption('incoming')
    await expect(page.getByRole('heading', { name: 'Focus: Fern hollow' })).toBeVisible()
    await page.getByLabel('Direction', { exact: true }).selectOption('all')
    await search.fill('Fern hollow')
    await search.press('Enter')
    await button('Zoom in').click()
    await button('Read in Library').click()
    await button('Return to graph').click()
    await expect(page.locator('.note-map-tools')).toContainText('140%')
    await expect(page.getByLabel('Depth', { exact: true })).toHaveValue('2')
    await button('Read in Library').click()
    await button('Show in graph').click()
    await expect(page.getByLabel('Depth', { exact: true })).toHaveValue('1')
    await page.getByRole('complementary').getByRole('button', { name: 'Find a path' }).click()
    await page.getByRole('searchbox', { name: 'To', exact: true }).fill('Creek crossing')
    await page.keyboard.press('Enter')
    await expect(page.getByText(/No path found/)).toBeVisible()
    await button('Try the full map').click()
    await expect(page.getByText('2 links on the shortest path')).toBeVisible()
    await button('Change To: Creek crossing').press('Enter')
    await expect(page.getByRole('searchbox', { name: 'To', exact: true })).toBeFocused()
    await page.keyboard.type('Creek crossing')
    await page.keyboard.press('Enter')
    await expect(page.getByText('2 links on the shortest path')).toBeFocused()
    await expect(page.locator('.graph-evidence').first()).toContainText('Fern hollow')
    await capture('Human path')
    await page.keyboard.press('Escape')
    await button('Review links').click()
    await page.getByRole('button', { name: /Unresolved links/ }).click()
    await expect(page.getByRole('list', { name: 'Human graph notes' }).getByRole('button').first()).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('complementary')).toContainText('Not indexed: Lost page')
    await button('Full map').click()
    await expect(page.getByRole('list', { name: 'Human graph notes' })).not.toContainText(mapTask)
    await page.getByRole('radio', { name: 'Map', exact: true }).click()
    await search.fill(trail)
    await search.press('Enter')
    await button('Plan a follow-up').click()
    await expect(page.locator('h1')).toHaveText('Planner')
    await expect(page.getByRole('dialog')).toContainText(trail)
    await page.keyboard.press('Escape')
    expect(await readFile(join(vault, human, 'Fern hollow.md'))).toEqual(original)
    await look('light', 'solid', 'island')
    await button('Knowledge graph').click()
    await expect(canvas).toBeInViewport({ ratio: 1 })
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1.5))
    await expect(canvas).toBeInViewport({ ratio: 1 })
    await capture('Human island')
  }, vault => writeFile(join(vault, human, 'Survey draft.md'), 'See [[Lost page]].'))
})

test('Machine: project status, linked decision through work, Kanban, refresh', async () => {
  await launch(async ({ page, canvas, button, vault, capture, look }) => {
    await look('light', 'solid')
    await button('Machine').click()
    await button('Knowledge graph').click()
    await expect(canvas).toBeInViewport({ ratio: 1 })
    // The second project deliberately lacks Context.md. Retain the scan notice above the map.
    await expect(page.locator('.page-notices')).toContainText('Vault scan')
    expect((await canvas.boundingBox()).height).toBeGreaterThanOrEqual(752)
    await capture('Machine')
    await page.setViewportSize(compact)
    await capture('Machine compact')
    expect((await canvas.boundingBox()).height).toBeGreaterThanOrEqual(340)
    await page.setViewportSize(wide)
    await button('Filters').click()
    await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption('Field Guide')
    await page.getByRole('combobox', { name: 'Trace a task' }).selectOption('Blocked')
    await expect(page.getByRole('list', { name: 'Tasks to trace' })).toContainText('Confirm print date')
    await page.getByRole('combobox', { name: 'Trace a task' }).selectOption('Now')
    await page.getByRole('button', { name: /Review the trail map/ }).click()
    await expect(page.getByRole('complementary')).toContainText('Field Guide · Now')
    await expect(page.getByRole('list', { name: 'Linked project records' })).not.toContainText('Outside route')
    await page.getByRole('button', { name: /Choose waterproof stock/ }).click()
    await page.getByLabel('Skip project indexes').check()
    await expect(page.getByText('2 links on the shortest path')).toBeVisible()
    await expect(page.getByText('Following a backlink')).toBeVisible()
    await capture('Machine trace')
    await page.setViewportSize(compact)
    await page.keyboard.press('Escape')
    await expect(button('Show path · 2 links')).toBeVisible()
    await canvas.press('=')
    await expect(page.locator('.note-map-tools')).toContainText('140%')
    await canvas.press('ArrowLeft')
    await canvas.press('0')
    await capture('Machine route')
    await button('Show path · 2 links').press('Enter')
    await expect(page.getByText('2 links on the shortest path')).toBeFocused()
    await page.locator('.graph-evidence').first().getByRole('button', { name: 'Read source' }).press('Enter')
    await expect(page.locator('.source-path')).toContainText('Proof inspection.md')
    await button('Return to graph').press('Enter')
    await expect(page.getByLabel('Skip project indexes')).toBeChecked()
    await page.keyboard.press('Escape')
    await button('Clear path').press('Enter')
    await expect(canvas).toBeFocused()
    await expect(button('Show path · 2 links')).toHaveCount(0)
    await page.setViewportSize(wide)
    await button('Back in graph').click()
    await button('Open in Kanban').click()
    await expect(page.locator('h1')).toHaveText('Kanban')
    await button('Show in graph').click()
    await expect(page.getByRole('heading', { name: `Focus: ${mapTask}` })).toBeVisible()
    await rm(join(vault, task))
    await button('Refresh vault').click()
    await expect(page.getByRole('heading', { name: `Focus: ${mapTask}` })).toHaveCount(0)
    await expect(page.getByRole('complementary')).toHaveCount(0)
  }, async vault => {
    await mkdir(join(vault, decisions))
    await mkdir(join(vault, project, 'Activity'))
    await writeFile(join(vault, project, 'Activity/Proof inspection.md'),
      `The printed map needs to survive rain. See [[Tasks/${mapTask}]] and [[Decisions/Choose waterproof stock]].`)
    await writeFile(join(vault, decisions, 'Choose waterproof stock.md'), 'Use water-resistant paper for the map.')
    await mkdir(join(vault, '01 Machine/Projects/Other'))
    await writeFile(join(vault, '01 Machine/Projects/Other/Bridge.md'), `[[${task}]] and [[${decisions}/Outside route]]`)
    await writeFile(join(vault, decisions, 'Outside route.md'), 'Only linked through another project.')
  })
})

test('Keyboard List returns to the selected result on later pages in both workspaces', async () => {
  test.setTimeout(60000)
  await launch(async ({ page, button }) => {
    async function tabTo(name) {
      const target = button(name)
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab')
        if (await target.evaluate(element => element === document.activeElement)) break
      }
      await expect(target).toBeFocused()
      await page.keyboard.press('Enter')
    }
    for (const workspace of ['Human', 'Machine']) {
      if (workspace === 'Machine') {
        await button('Machine').press('Enter')
        await expect(page.locator('h1')).toBeFocused()
      }
      await button('Knowledge graph').press('Enter')
      await expect(page.locator('h1')).toBeFocused()
      await page.getByRole('radio', { name: 'List', exact: true }).press('Space')
      const list = page.getByRole('list', { name: `${workspace} graph notes` })
      await button('Next').press('Enter')
      const result = list.getByRole('button').first()
      await expect(result).toBeFocused()
      const path = await result.locator('small').innerText()
      for (const size of [wide, compact]) {
        await page.setViewportSize(size)
        await expect(result).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(page.locator('#graph-heading')).toBeFocused()
        await tabTo('Read in Library')
        await expect(page.locator('#inspector-title')).toBeFocused()
        await expect(page.locator('.source-path')).toContainText(path)
        await tabTo('Return to graph')
        await expect(result).toBeFocused()
        await expect(result.locator('small')).toHaveText(path)
        await expect(result).toBeInViewport()
      }
    }
  }, async vault => {
    for (const directory of [human, project]) {
      await Promise.all(Array.from({ length: 25 }, (_, i) =>
        writeFile(join(vault, directory, `Field sample ${i}.md`), 'A sample from the trail.')))
    }
  })
})

test('2,005 notes: full inventory, search, keyboard zoom and fit', async () => {
  test.setTimeout(60000)
  await launch(async ({ page, canvas, button, capture }) => {
    const start = Date.now()
    await button('Knowledge graph').click()
    await expect(page.locator('.graph-legend')).toHaveText('2005 notes')
    await expect(canvas).toBeInViewport({ ratio: 1 })
    await capture('Human overview')
    console.log(`2,005 notes: ${Date.now() - start} ms to map including two frames and optional capture`)
    await canvas.press('=')
    await expect(page.locator('.note-map-tools')).toContainText('140%')
    await canvas.press('0')
    await page.getByRole('searchbox', { name: /Search Human notes/ }).fill('Transect 1989')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('complementary')).toContainText('Transect 1989')
  }, async vault => {
    for (let n = 0; n < 1990; n += 50) {
      await Promise.all(Array.from({ length: Math.min(50, 1990 - n) }, (_, j) => {
        const i = n + j
        const root = Math.floor(i / 90) * 90
        return writeFile(join(vault, human, `Transect ${i}.md`), i === root ? '' :
          `Stations [[Transect ${root + Math.floor((i - root) / 4)}]] and [[Transect ${i - 1}]].`)
      }))
    }
  })
})
