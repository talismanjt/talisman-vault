import { _electron as electron, expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isolatedDesktop, isolateServices } from './fixture.mjs'

const starter = 'Talisman Starter'
const observation = '00 Human/6 - Main Notes/West wall at dusk.md'
const project = '01 Machine/Projects/Lantern Bay/'
const packaged = process.env.TALISMAN_TEST_EXECUTABLE
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const go = (page, tab) => button(page.getByRole('navigation'), tab).click()
const inspect = page => page.locator('#inspector-title')
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const search = page => dialog(page, 'Search vault').getByRole('searchbox')
const next = page => page.getByRole('region', { name: 'Next action' })
const source = path => readFile(path, 'utf8')
const snapshot = page => page.evaluate(() => window.vault.snapshot())

async function files(folder) {
  const items = await readdir(folder, { recursive: true, withFileTypes: true })
  return Object.fromEntries(await Promise.all(items.filter(item => item.isFile()).map(async item => {
    const path = join(item.parentPath, item.name)
    return [path.slice(folder.length + 1), await source(path)]
  })))
}

async function checkLayout(page, info, name) {
  await page.evaluate(() => document.fonts.ready)
  const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(
    '.dialog-content, .memory-view, .thought-list article, .brief-preview, .search-result, .simple-today, .inspector-content',
  )].filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.className || 'page'))
  expect(overflow).toEqual([])
  if (process.env.TALISMAN_MEMORY_PROOF) await page.screenshot({
    path: info.outputPath(`${name}.png`), animations: 'disabled', caret: 'hide', scale: 'css',
  })
}

async function journey(run) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'talisman-memory-')))
  const parent = join(root, 'Examples')
  const vault = join(parent, starter)
  const profile = join(root, 'App profile')
  const errors = []
  let desktop
  async function launch() {
    await desktop?.close()
    desktop = await electron.launch({
      executablePath: packaged || createRequire(import.meta.url)('electron'), ...isolatedDesktop(profile, packaged),
    })
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5_000)
    page.on('pageerror', error => errors.push(error.message))
    await isolateServices(desktop, parent)
    await desktop.evaluate(({ clipboard }) => {
      clipboard.writeText = text => { globalThis.copiedText = text }
    })
    await page.setViewportSize({ width: 1440, height: 940 })
    return { page, desktop }
  }
  try {
    await Promise.all([parent, profile].map(path => mkdir(path, { mode: 0o700 })))
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    const { page, desktop: app } = await launch()
    await button(page, 'Try a starter vault').click()
    await expect(next(page)).toContainText('Start here')
    const before = await files(vault)
    expect(Object.keys(before)).toHaveLength(13)
    expect((await snapshot(page)).diagnostics).toEqual([])
    await run({ page, app, launch, profile, vault, parent, root, before })
    expect(errors).toEqual([])
  } catch (error) {
    // A failing assertion may leave a protected draft open in the test profile.
    await desktop?.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
    }).catch(() => {})
    throw error
  } finally {
    await desktop?.close()
    await rm(root, { force: true, recursive: true })
  }
}

async function query(page, text) {
  await page.keyboard.press('Meta+k')
  await expect(search(page)).toBeFocused()
  await search(page).fill(text)
}

async function capture(page, text) {
  await page.keyboard.press('Meta+Shift+m')
  const field = dialog(page, 'Capture thought').getByRole('textbox')
  await expect(field).toBeFocused()
  await field.fill(text)
  await field.press('Meta+Enter')
  await expect(page.locator('.memory-notice')).toContainText('Saved to')
  await expect(dialog(page, 'Capture thought')).toHaveCount(0)
}

async function settings(page) {
  await page.keyboard.press('Meta+,')
  await page.getByRole('tab', { name: 'Vault & Sync' }).click()
}

test('Lantern Bay starts with a useful action in both workspaces and never merges an existing starter', async ({}, info) => {
  await journey(async ({ page, vault, before, launch }) => {
    await expect(next(page)).toContainText('A guide to this vault')
    await expect(next(page)).toContainText('00 Human/Start here.md')
    await expect(next(page).locator('.daily-excerpt')).toHaveText(/^Why do three stones .+field test\.$/)
    await expect(button(page, 'Read note')).toBeInViewport()
    await checkLayout(page, info, 'Human Today')
    await button(page, 'Full dashboard').click()
    await expect(button(page, 'Simple view')).toBeVisible()
    await button(page, 'Machine').click()
    await expect(next(page)).toContainText('Sketch the bench sightlines')
    await expect(next(page)).toContainText('Marked Now on Kanban')
    await expect(next(page).locator('.daily-excerpt')).toHaveText('Return at 18:40 with tracing paper. Keep the loft windows in view.')
    await expect(next(page)).toContainText(`${project}Tasks/Sketch the bench sightlines.md`)
    await page.setViewportSize({ width: 720, height: 520 })
    await expect(button(page, 'View task on Kanban')).toBeInViewport()
    await checkLayout(page, info, 'Machine compact')
    await button(page, 'View task on Kanban').click()
    await expect(inspect(page)).toHaveText('Sketch the bench sightlines')
    await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('tracing paper')
    await button(page, 'Human').click()
    await expect(button(page, 'Simple view')).toBeVisible()
    await settings(page)
    await button(page, 'Try a starter vault').click()
    await expect(page.getByRole('alert')).toContainText('Talisman Starter already exists')
    expect(await files(vault)).toEqual(before)
    const reopened = (await launch()).page
    await expect(button(reopened, 'Simple view')).toBeVisible()
    await button(reopened, 'Machine').click()
    await expect(button(reopened, 'Full dashboard')).toBeVisible()
    expect(await files(vault)).toEqual(before)
  })
})

test('body search, linked reader history, selection and Memory lead to a cited Planner draft', async ({}, info) => {
  await journey(async ({ page, vault, before }) => {
    await page.setViewportSize({ width: 720, height: 520 })
    await query(page, '"amber sundials"')
    const hits = page.getByRole('list', { name: 'Search results' }).getByRole('button')
    await expect(hits).toHaveCount(1)
    await expect(hits).toContainText([observation])
    await expect(hits.first()).toContainText('like amber sundials')
    await expect(hits.first().locator('.match-excerpt')).toHaveText(/^At 18:40 three wet stones .+/)
    await checkLayout(page, info, 'Passage search')
    await search(page).press('ArrowDown')
    await expect(hits.first()).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(search(page)).toBeFocused()
    await search(page).press('Enter')
    await expect(inspect(page)).toBeFocused()
    await expect(button(page, 'Back to search')).toBeInViewport()
    const passage = page.locator('.reader-passage p')
    await expect(passage).toContainText('amber sundials')
    const preview = page.getByRole('region', { name: 'Note preview' })
    await button(preview, 'A Pocket Guide to Borrowed Light').click()
    await expect(inspect(page)).toHaveText('A Pocket Guide to Borrowed Light')
    await expect(passage).toHaveCount(0)
    await button(page, 'Back').click()
    await expect(inspect(page)).toHaveText('West wall at dusk')
    await expect(passage).toContainText('amber sundials')
    await button(page, 'Back to search').click()
    await expect(search(page)).toHaveValue('"amber sundials"')
    await expect(hits.first()).toBeFocused()
    await hits.first().press('Enter')
    await button(page, 'Save to Memory').click()
    const draft = dialog(page, 'Capture thought')
    await expect(draft.getByRole('textbox')).toHaveValue(await passage.textContent())
    await expect(draft).toContainText(`${observation} › West wall at dusk`)
    await button(draft, 'Cancel').click()
    await expect(button(page, 'Save to Memory')).toBeFocused()
    await preview.getByText(/The ferry had already left/).evaluate(node => window.getSelection().selectAllChildren(node))
    await button(page, 'Save to Memory').click()
    await expect(draft.getByRole('textbox')).toHaveValue(/^The ferry had already left\./)
    await button(draft, 'Save thought').click()
    await button(page, 'Open Memory').click()
    const thought = page.getByRole('article')
    await expect(thought).toContainText('The ferry had already left.')
    const open = thought.getByRole('button', { name: /West wall at dusk/ }).first()
    await open.click()
    await expect(button(page, 'Back to Memory')).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(open).toBeFocused()
    await button(thought, 'Plan a follow-up').click()
    const editor = dialog(page, 'Import planning card')
    await expect(editor.getByLabel('Obsidian source')).toHaveValue(observation)
    await expect(editor.getByLabel(/Heading or/)).toHaveValue('West wall at dusk')
    await expect(editor.getByLabel('Notes', { exact: true })).toHaveValue('')
    expect(await files(vault)).toEqual(before)
    await button(editor, 'Create card').click()
    await expect(editor).toHaveCount(0)
    const [card] = (await snapshot(page)).planning.Human
    expect(card).toMatchObject({ source: observation, sourceFragment: 'West wall at dusk' })
    expect(card.path).toMatch(/^01 Machine\/Planner\/Human\//)
    expect(await source(join(vault, observation))).toBe(before[observation])
  })
})

test('search keeps keyboard focus on page two, respects composition and updates when the source changes', async ({}, info) => {
  await journey(async ({ page, vault }) => {
    const folder = join(vault, '00 Human/6 - Main Notes')
    await Promise.all(Array.from({ length: 43 }, (_, i) =>
      writeFile(join(folder, `Notebook ${i}.md`), `# Notebook ${i}\n\n## Dusk\nAn iridescent compass on the pier ${i}.`, { flag: 'wx' })))
    await page.getByRole('button', { name: /Refresh vault/ }).click()
    await expect(page.getByText('Refreshing the vault…')).toHaveCount(0)
    await page.setViewportSize({ width: 720, height: 520 })
    await query(page, '"iridescent compass"')
    const hits = page.locator('.search-results .search-result')
    await expect(hits).toHaveCount(30)
    await search(page).dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
    await expect(search(page)).toBeFocused()
    await button(page, 'Show more results').press('Enter')
    await expect(hits).toHaveCount(43)
    const selected = hits.nth(30)
    await expect(selected).toBeFocused()
    const target = await selected.locator('strong').textContent()
    await selected.press('Enter')
    await expect(inspect(page)).toHaveText(target)
    await expect(inspect(page)).toBeFocused()
    await expect(page.locator('.reader-passage')).toContainText('iridescent compass')
    await page.keyboard.press('Escape')
    await expect(hits).toHaveCount(43)
    await expect(selected).toBeFocused()
    await expect(selected).toBeInViewport()
    await checkLayout(page, info, 'Page two')
    await selected.press('Enter')
    await expect(inspect(page)).toBeFocused()
    await writeFile(join(folder, `${target}.md`), `# ${target}\n\n## Dusk\nNew field observation.`)
    await page.getByRole('button', { name: /Refresh vault/ }).click()
    await expect(page.locator('.reader-passage')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('New field observation.')
    await button(page, 'Back to search').click()
    await expect(hits).toHaveCount(42)
    await expect(search(page)).toBeFocused()
    await expect(search(page)).toHaveValue('"iridescent compass"')
  })
})

test('private drafts survive a failed save, restart and review without crossing workspaces or vaults', async ({}, info) => {
  await journey(async ({ page, launch, profile, vault, before, root }) => {
    const human = 'Pack the blue pencil pouch'
    const machine = 'First measure the bench sightlines'
    await capture(page, human)
    const { vaultId } = await snapshot(page)
    const file = join(profile, 'memory', vaultId, 'Human.json')
    const saved = await source(file)
    await query(page, '> capture')
    await search(page).press('Enter')
    const draft = dialog(page, 'Capture thought')
    const field = draft.getByRole('textbox')
    await field.fill('Keep the original')
    const blocked = await field.evaluate(input => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', 'x'.repeat(4001))
      return !input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })
    expect(blocked).toBe(true)
    await expect(draft.getByRole('alert')).toContainText('Nothing was pasted')
    await expect(field).toHaveValue('Keep the original')
    await field.fill('A second angle')
    await writeFile(file, '{damaged')
    await button(draft, 'Save thought').click()
    await expect(draft.getByRole('alert')).toContainText('Your draft is still here')
    await expect(field).toBeFocused()
    await field.press('Escape')
    await button(page, 'Keep editing').press('Enter')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('A second angle')
    expect(await source(file)).toBe('{damaged')
    await writeFile(file, saved)
    await field.press('Meta+Enter')
    await button(page, 'Open Memory').click()
    const first = page.getByRole('article', { name: human })
    await button(first, 'Tomorrow').click()
    await expect(first).toContainText('Later')
    await button(page.getByRole('article', { name: 'A second angle' }), 'Keep').click()
    await expect(page.locator('.memory-tools [role="status"]')).toHaveText('2 thoughts · 0 to review')
    await checkLayout(page, info, 'Human Memory')
    await button(page, 'Machine').click()
    await capture(page, machine)
    await button(page, 'Open Memory').click()
    await expect(page.getByRole('article')).toHaveCount(1)
    await expect(page.getByRole('article')).toContainText(machine)
    await button(page, 'Human').click()
    await query(page, 'bench sightlines')
    await page.getByRole('checkbox', { name: 'Include Machine notes' }).check()
    await expect(dialog(page, 'Search vault')).not.toContainText(machine)
    const match = page.locator('.search-results button').filter({ hasText: `${project}Tasks/Sketch the bench sightlines.md` })
    await match.click()
    await expect(inspect(page)).toHaveText('Sketch the bench sightlines')
    await button(page, 'Back to search').click()
    await expect(match).toBeFocused()
    await expect(page.getByRole('checkbox', { name: 'Include Machine notes' })).toBeChecked()
    await expect(dialog(page, 'Search vault')).not.toContainText(machine)
    await page.keyboard.press('Escape')
    await expect(button(page, 'Search vault')).toBeFocused()
    const { page: reopened, desktop } = await launch()
    await expect(button(reopened, 'Full dashboard')).toBeVisible()
    await query(reopened, 'blue pencil')
    await search(reopened).press('Enter')
    const item = reopened.getByRole('article', { name: human })
    await expect(item).toBeFocused()
    await expect(item).toContainText('Later')
    await button(item, 'Review again').click()
    await expect(item).toContainText('Review')
    const filter = reopened.getByRole('searchbox', { name: 'Search saved thoughts' })
    await filter.fill('blue pencil')
    await button(item, `Edit ${human}`).click()
    await dialog(reopened, 'Edit thought').getByRole('textbox').fill('Use a charcoal stick')
    await button(reopened, 'Save changes').click()
    await expect(reopened.locator('.memory-tools [role="status"]')).toBeFocused()
    await filter.fill('')
    const remove = button(reopened, 'Delete Use a charcoal stick')
    await remove.press('Enter')
    await button(reopened, 'Cancel').press('Enter')
    await expect(remove).toBeFocused()
    await remove.press('Enter')
    await button(reopened, 'Delete thought').click()
    await expect(reopened.getByRole('article')).toHaveCount(1)
    await expect(reopened.getByRole('article')).toBeFocused()
    const other = join(root, 'Another demo')
    await mkdir(other)
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, other)
    await settings(reopened)
    await button(reopened, 'Try a starter vault').click()
    await expect(next(reopened)).toContainText('Start here')
    expect((await snapshot(reopened)).vaultId).not.toBe(vaultId)
    for (const workspace of ['Human', 'Machine']) {
      await button(reopened, workspace).click()
      await go(reopened, 'Memory')
      await expect(reopened.locator('.memory-tools [role="status"]')).toHaveText('0 thoughts · 0 to review')
    }
    expect(await files(vault)).toEqual(before)
  })
})

// Use the copied command with our known Node binary and the bundled helper.
// No shell, system clipboard, external services or native Obsidian are involved.
function lookup(command, id) {
  const [node, script, flag, store] = command
  const helper = packaged ? join(packaged, '../../Resources/talisman-briefs.mjs')
    : fileURLToPath(new URL('../integrations/talisman-briefs.mjs', import.meta.url))
  expect([node, script, flag]).toEqual(['node', helper, '--store'])
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: { name: 'search_briefs', arguments: { query: 'Lantern Bay' } } },
    { id: 3, method: 'tools/call', params: { name: 'get_brief', arguments: { id } } },
  ]
  const result = spawnSync(process.execPath, [helper, flag, store], {
    input: requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request }) + '\n').join(''),
    encoding: 'utf8', timeout: 5000, env: {},
  })
  expect(result.status).toBe(0)
  expect(result.stderr).toBe('')
  const [, search, get] = result.stdout.trim().split('\n').map(line => JSON.parse(line).result)
  return { matches: JSON.parse(search.content[0].text).matches, text: get.content[0].text, error: get.isError }
}

test('only reviewed Machine excerpts reach the helper; replacement and offline revocation invalidate old IDs', async ({}, info) => {
  await journey(async ({ page, app, launch, profile, vault, before, root }) => {
    const privateText = 'Leave the unmarked envelope at home'
    await button(page, 'Machine').click()
    await capture(page, privateText)
    await go(page, 'Projects')
    await button(page, 'Prepare handoff').click()
    const handoff = dialog(page, 'Prepare handoff')
    const preview = handoff.locator('.brief-preview pre')
    await expect(handoff.getByRole('checkbox')).toHaveCount(5)
    await button(handoff, 'Purpose and first task').click()
    await expect(handoff.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await expect(preview).toContainText('Sketch the bench sightlines')
    await expect(preview).not.toContainText('Latest dated decision')
    await button(handoff, 'Clear selection').click()
    await expect(button(handoff, 'Copy brief')).toBeDisabled()
    await expect(button(handoff, 'Share with MCP')).toBeDisabled()
    await button(handoff, 'Select all').click()
    await handoff.getByRole('checkbox', { name: /^Blocked/ }).uncheck()
    await expect(preview).not.toContainText('Test the loft shutters')
    await expect(preview).not.toContainText('00 Human')
    await expect(preview).not.toContainText(privateText)
    await expect(preview).toContainText(`Source: \`${project}Context.md\``)
    const markdown = await preview.textContent()
    await checkLayout(page, info, 'Machine handoff')
    await button(handoff, 'Copy brief').click()
    await expect(handoff).toContainText('Brief copied.')
    expect(await app.evaluate(() => globalThis.copiedText)).toBe(markdown)
    expect(await page.evaluate(() => window.vault.reviewSharing())).toEqual({ shared: [], unavailable: 0 })
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (_window, options) => {
        globalThis.confirmation = options
        return { response: globalThis.confirmShare ? 0 : 1, checkboxChecked: false }
      }
    })
    await button(handoff, 'Share with MCP').click()
    await expect(handoff).toContainText('Sharing canceled.')
    expect(await app.evaluate(() => globalThis.confirmation)).toMatchObject({
      defaultId: 1, cancelId: 1, detail: expect.stringContaining(markdown),
    })
    expect(await page.evaluate(() => window.vault.reviewSharing())).toEqual({ shared: [], unavailable: 0 })
    await app.evaluate(() => { globalThis.confirmShare = true })
    await button(handoff, 'Share with MCP').click()
    await expect(handoff).toContainText('Snapshot shared with MCP.')
    await handoff.getByText('Connect OpenCode V2', { exact: true }).click()
    await button(handoff, 'Copy OpenCode config').click()
    await expect(handoff).toContainText('OpenCode configuration copied.')
    const server = JSON.parse(await app.evaluate(() => globalThis.copiedText)).mcp.servers.talisman
    const { vaultId } = await snapshot(page)
    expect(server).toMatchObject({ type: 'local', protocol: 'legacy' })
    expect(server.command[3]).toBe(join(profile, 'project-briefs', vaultId, 'briefs.json'))
    const [share] = await page.evaluate(async () => (await window.vault.reviewSharing()).shared)
    expect(Object.keys(share).sort()).toEqual(['exportedAt', 'id', 'project', 'vaultId'])
    expect(lookup(server.command, share.id)).toMatchObject({ text: markdown, error: false })
    await page.setViewportSize({ width: 480, height: 347 })
    await handoff.getByRole('checkbox', { name: /^Now/ }).uncheck()
    await checkLayout(page, info, 'Compact handoff')
    await button(handoff, 'Replace shared snapshot').click()
    await expect(handoff).toContainText('Snapshot shared with MCP.')
    const { matches, error } = lookup(server.command, share.id)
    expect(error).toBe(true)
    expect(matches).toHaveLength(1)
    const current = matches[0].id
    expect(current).not.toBe(share.id)
    expect(lookup(server.command, current).text).toBe(await preview.textContent())
    await button(handoff, 'Close handoff').click()
    expect(await files(vault)).toEqual(before)
    await rename(vault, join(root, 'Offline'))
    const reopened = (await launch()).page
    await expect(button(reopened, 'Connect vault')).toBeVisible()
    await settings(reopened)
    await expect(reopened.getByText('Lantern Bay', { exact: true })).toHaveCount(0)
    await button(reopened, 'Review shared snapshots').click()
    const revoke = reopened.getByRole('button', { name: /Stop sharing Lantern Bay/ })
    await expect(revoke).toContainText(vaultId.slice(0, 12))
    await revoke.click()
    await expect(reopened.getByRole('status').filter({ hasText: 'Stopped sharing Lantern Bay' })).toBeVisible()
    await expect(revoke).toHaveCount(0)
    expect(lookup(server.command, current)).toMatchObject({ matches: [], error: true })
  })
})
