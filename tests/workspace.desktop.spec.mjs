import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createVault, fixtureNotes, isolatedDesktop, isolateServices, taskPath, taskTitle } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('connect, follow Today to its Kanban task, and request the exact Obsidian note', async () => {
  const root = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-profile-'))
  const watchDay = new Intl.DateTimeFormat('sv', { dateStyle: 'short', timeZone: 'Asia/Manila' }).format()
  const earlierLog = '01 Machine/Outputs/2026-12-22 YouTube/Watch Log.md'
  const graph = join(root, '01 Machine/Projects/Notebook/graphify-out')
  await mkdir(graph)
  await writeFile(join(graph, 'graph.json'), JSON.stringify({
    directed: false, multigraph: false, links: [], nodes: [{ id: 'x', label: 'context', source_file: 'Context.md' }],
  }))
  await writeFile(join(graph, 'manifest.json'), JSON.stringify({ 'Context.md': { ast_hash: '0'.repeat(32) } }))
  const todayLog = `01 Machine/Outputs/${watchDay} YouTube/Watch Log.md`
  await mkdir(dirname(join(root, todayLog)), { recursive: true })
  await writeFile(join(root, todayLog), fixtureNotes[earlierLog])
  const unloggedId = 'Z1b2C3d4E5F'
  await writeFile(join(root, '00 Human/2 - Source Material/Videos/YouTube/Unlogged.md'),
    `# Unlogged video\n\n**Video link:** https://youtu.be/${unloggedId}`)
  let desktop
  try {
    const packagedExecutable = process.env.TALISMAN_TEST_EXECUTABLE
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'install', lastUpdateCheck: Date.now() }))
    desktop = await electron.launch({
      executablePath: packagedExecutable || require('electron'),
      ...isolatedDesktop(profile, packagedExecutable),
    })
    const savedLocation = await desktop.evaluate(({ app }) => app.getPath('userData'))
    expect(await realpath(savedLocation)).toBe(await realpath(profile))
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const thumbnails = []
    await page.route('https://i.ytimg.com/**', route => { thumbnails.push(route.request().url()); return route.abort() })
    const coverRequests = []
    await page.route('https://openlibrary.org/**', route => route.fulfill({
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ docs: [{ title: 'Practice book', author_name: ['Fixture Author'], cover_i: 12345 }] }),
    }))
    await page.route('https://covers.openlibrary.org/**', route => { coverRequests.push(route.request().url()); return route.abort() })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.getByRole('button', { name: 'Connect vault' }).click({ timeout: 5000 })
    await expect(page.getByRole('heading', { name: /today/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Today’s goals' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Suggested reading' })).toBeVisible()
    await expect(page.getByText('Practice book', { exact: true })).toBeVisible()
    await expect(page.getByText('Up next book', { exact: true })).toBeVisible()
    await expect.poll(() => coverRequests.some(url => url.includes('/b/id/12345-M.jpg'))).toBe(true)
    await expect(page.getByText('Pinned topics', { exact: true })).toBeVisible()
    await expect(page.getByText('Books reading', { exact: true })).toBeVisible()
    await page.context().setOffline(true)
    await expect(page.getByText('Offline · covers unavailable', { exact: true })).toBeVisible()
    await expect(page.getByText(/Offline · imagery is unavailable/)).toBeVisible()
    await page.context().setOffline(false)
    await expect(page.getByText('Offline · covers unavailable', { exact: true })).toHaveCount(0)
    const appMark = page.getByRole('button', { name: 'Talisman Vault — Today' }).locator('img')
    await expect(appMark).toBeVisible()
    await expect.poll(() => appMark.evaluate(image => image.naturalWidth)).toBeGreaterThan(0)
    const firstTidbit = page.locator('.human-tidbit').first()
    const tidbitBefore = await firstTidbit.locator('p').first().innerText()
    await page.getByRole('button', { name: 'Refresh tidbits' }).click()
    await expect(page.getByText('Tidbits refreshed.', { exact: true })).toBeVisible()
    await expect.poll(() => firstTidbit.locator('p').first().innerText()).not.toBe(tidbitBefore)
    const previewTrigger = firstTidbit.getByRole('button', { name: /^Preview / })
    await previewTrigger.click()
    const preview = page.getByRole('dialog')
    await expect(preview.locator('.tidbit-preview-text')).not.toBeEmpty()
    const previewPath = await preview.locator('.tidbit-preview-path').innerText()
    expect(previewPath).toMatch(/^(00 Human|01 Machine)\//)
    await preview.getByRole('button', { name: 'Open in Obsidian' }).click()
    await expect.poll(async () => {
      const uri = await desktop.evaluate(() => globalThis.openedNoteUri)
      return uri ? new URL(uri).searchParams.get('path') : null
    }).toBe(join(await realpath(root), previewPath))
    await preview.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(previewTrigger).toBeFocused()
    await page.getByText('Pin topics', { exact: true }).click()
    await page.getByRole('button', { name: 'Practice', exact: true }).click()
    await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Save pins' }).click()
    await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Today', exact: true, level: 1 })).toBeVisible()
    await page.getByText('Pin topics', { exact: true }).click()
    await expect(page.getByRole('button', { name: 'Practice', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Meta+k')
    await page.getByRole('searchbox', { name: 'Search tasks, notes and workflows' }).fill('Practice.md')
    await page.keyboard.press('Enter')
    await expect(page.locator('h1')).toHaveText('Library')
    await expect(page.getByRole('complementary')).toContainText('A read-only note.')
    await page.getByRole('button', { name: 'Knowledge graph', exact: true }).click()
    await page.getByRole('searchbox', { name: /Search Human notes/ }).fill('Practice.md')
    await page.getByRole('button', { name: /Practice\.md/ }).first().click()
    await expect(page.getByRole('complementary').getByRole('heading', { name: 'Practice', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Machine', exact: true }).click()
    for (const label of ['Machine workspace', 'Now recommendation', 'From the vault']) {
      await expect(page.getByText(label, { exact: true })).toHaveCount(0)
    }
    await expect(page.getByRole('heading', { name: taskTitle })).toBeVisible()
    await page.getByRole('button', { name: /view task on kanban/i }).click()
    await expect(page.getByRole('heading', { name: /kanban/i })).toBeVisible()
    await expect(page.getByRole('complementary').getByRole('heading', { name: taskTitle })).toBeVisible()
    await expect(page.getByText('Source details', { exact: true })).toHaveCount(0)
    await expect(page.getByText('01 Machine/Workflows/Notebook/README.md', { exact: true })).toBeVisible()
    await expect(page.getByText('Manually verified', { exact: true })).toBeVisible()
    await page.evaluate(async () => window.vault.openNote('01 Machine/Projects/Notebook/Context.md', (await window.vault.snapshot()).vaultId))
    const openedContext = await desktop.evaluate(() => globalThis.openedNoteUri)
    expect(new URL(openedContext).searchParams.get('path')).toBe(join(await realpath(root), '01 Machine/Projects/Notebook/Context.md'))
    const blocked = await page.evaluate(async () => {
      try {
        await window.vault.openNote('01 Machine/Projects/Notebook/Not indexed.md', (await window.vault.snapshot()).vaultId)
        return false
      } catch {
        return true
      }
    })
    expect(blocked).toBe(true)
    await page.getByRole('button', { name: /open in obsidian/i }).click()
    const expectedPath = join(await realpath(root), taskPath)
    await expect.poll(async () => {
      const uri = await desktop.evaluate(() => globalThis.openedNoteUri)
      return uri ? new URL(uri).searchParams.get('path') : null
    }).toBe(expectedPath)
    await page.getByRole('button', { name: 'Close details' }).press('Enter')
    await expect(page.getByRole('button', { name: new RegExp(taskTitle) })).toBeFocused()
    await page.keyboard.press('Meta+k')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: new RegExp(taskTitle) })).toBeFocused()
    await expect(page.getByRole('button', { name: /refresh vault/i })).toBeVisible()
    await page.getByRole('button', { name: 'Operations', exact: true }).click()
    await expect(page.getByRole('list', { name: 'Workflow stages' })).toBeVisible()
    await page.getByRole('button', { name: 'Knowledge graph', exact: true }).click()
    await page.getByText('Project manifests · Differences in 1 of 1').press('Enter', { timeout: 5000 })
    await expect(page.getByText('Notebook · Markdown differs', { exact: true })).toBeVisible()
    await page.getByRole('searchbox', { name: /Search Machine notes/ }).fill('Waiting for review')
    await expect(page.getByText('1 match', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Health', exact: true }).click()
    await expect(page.locator('h1')).toHaveText('Health')
    await page.getByRole('button', { name: 'Planner', exact: true }).click()
    await expect(page.getByRole('button', { name: 'New card' })).toBeVisible()
    await page.getByRole('button', { name: 'Projects', exact: true }).click()
    await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption('Notebook')
    await page.getByRole('button', { name: 'Open Kanban' }).click()
    await expect(page.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue('Notebook')
    await expect(page.getByRole('button', { name: 'Videos', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Human', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Today’s goals' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Today’s Tidbits' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Watched Today' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Watched Today' })).toContainText('Practice video')
    await page.getByRole('button', { name: 'View today’s history' }).click()
    await expect(page.getByRole('button', { name: 'Watch history', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('1 watch record', { exact: true })).toBeVisible()
    await page.getByRole('checkbox', { name: /select practice video/i }).check()
    await expect(page.getByText('1 selected', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Preview removal' }).click()
    const removal = page.getByRole('dialog')
    await expect(removal.getByRole('heading', { name: 'Removal preview' })).toBeVisible()
    await expect(removal).toContainText('Practice video')
    await expect(removal).toContainText('Human video notes, summaries and your YouTube account history are not changed.')
    await expect(removal.getByRole('button', { name: 'Remove records' })).toBeDisabled()
    await expect(removal.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await removal.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Preview removal' })).toBeFocused()
    await page.getByRole('searchbox', { name: 'Search videos' }).fill('no matching video')
    await page.getByRole('button', { name: 'Clear selection' }).click()
    await expect(page.getByText('1 selected', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await page.getByRole('button', { name: 'Videos', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Unlogged video' })).toBeVisible()
    await page.getByText('Filters', { exact: true }).click()
    await page.getByRole('button', { name: 'Music 1', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Music 1', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Read summary Practice video' }).click()
    await expect(page.getByRole('dialog')).toContainText('Practise slowly before increasing the tempo.')
    await page.getByRole('button', { name: /watch on youtube/i }).click()
    await expect.poll(() => desktop.evaluate(() => globalThis.openedNoteUri)).toBe('https://www.youtube.com/watch?v=0123456789A')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Today’s goals' })).toBeVisible()
    await page.getByRole('button', { name: 'Open planner' }).click()
    await page.getByText(/^Project context · Notebook/).click()
    await expect(page.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue('Notebook')
    await expect(page.locator('.planner-project-tasks')).not.toContainText('Stale index alias')
    await expect(page.locator('[data-group=now] .project-task-link')).toHaveText([taskTitle, 'Other task'])
    await expect(page.locator('[data-group=blocked] .project-task-link')).toHaveText(['Waiting for review'])
    await page.getByText(/^Project context · Notebook/).click()
    await page.getByRole('button', { name: 'New card' }).click()
    await page.getByRole('textbox', { name: /title/i }).fill('Practise the left hand')
    await page.keyboard.press('Meta+,')
    await page.keyboard.press('Meta+k')
    await expect(page.getByRole('textbox', { name: /title/i })).toHaveValue('Practise the left hand')
    await page.getByRole('button', { name: 'Create card' }).click()
    await page.getByRole('button', { name: 'Edit Practise the left hand' }).click()
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('Active')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('combobox', { name: 'Status for Practise the left hand' })).toHaveValue('Active')
    await page.getByRole('button', { name: 'Remove Practise the left hand' }).click()
    await page.getByRole('button', { name: 'Remove card' }).click()
    await page.getByRole('button', { name: 'Restore Practise the left hand' }).press('Enter')
    await expect(page.getByRole('combobox', { name: 'Status for Practise the left hand' })).toBeFocused()
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 760, height: 700 })
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    expect(fits).toBe(true)
    await page.keyboard.press('Meta+,')
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await page.getByRole('radio', { name: 'Floating island' }).check()
    await page.getByRole('radio', { name: 'Layered Glass' }).check()
    await page.getByRole('radio', { name: 'Off', exact: true }).check()
    await page.getByRole('tab', { name: 'Storage & Memory' }).click()
    await expect(page.getByRole('heading', { name: 'Obsidian storage' })).toBeVisible()
    await expect(page.getByText(/files · \d+ Markdown/)).toBeVisible()
    await desktop.evaluate(({ dialog }, destination) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] })
    }, profile)
    await page.getByRole('button', { name: 'Backup now' }).click()
    await expect(page.getByText('Archive created and checked.')).toBeVisible()
    await page.getByText('Recovery preview', { exact: true }).click()
    await expect(page.getByText(/\d+ files · \d+ Markdown · .* before compression/)).toHaveCount(2)
    const archive = (await readdir(profile)).find(name => name.endsWith('.zip'))
    expect(archive).toBeDefined()
    if (process.platform === 'darwin') {
      const recoveryDestination = join(profile, 'Recovered')
      await mkdir(recoveryDestination)
      await desktop.evaluate(({ dialog }, destination) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] })
        dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
      }, recoveryDestination)
      await page.getByRole('button', { name: 'Recover backup' }).click()
      await expect(page.getByText('Backup recovered into a new folder.')).toBeVisible()
      const folders = await readdir(recoveryDestination)
      expect(folders).toHaveLength(1)
      expect(folders[0]).toMatch(/^Talisman Vault recovery /)
      for (const [path, content] of Object.entries(fixtureNotes)) {
        expect(await readFile(join(recoveryDestination, folders[0], path), 'utf8')).toBe(content)
      }
    }
    await page.getByRole('tab', { name: 'Profile', exact: true }).click()
    await expect(page.getByText('Not signed in', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign in with GitHub', exact: true })).toBeVisible()
    await desktop.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('settings:github-sign-in')
      ipcMain.handle('settings:github-sign-in', event => {
        event.sender.send('settings:source-progress', { phase: 'verifying-sign-in' })
        return { state: 'signed-out' }
      })
    })
    await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
    await expect(page.getByText(/Sign-in did not complete/)).toBeVisible()
    await expect(page.getByText('Checking your GitHub sign-in…')).toHaveCount(0)
    await desktop.evaluate(({ ipcMain }) => {
      let end
      ipcMain.removeHandler('settings:github-sign-in')
      ipcMain.removeHandler('settings:github-cancel')
      ipcMain.handle('settings:github-sign-in', event => new Promise(resolve => {
        end = resolve
        event.sender.send('settings:source-progress', { phase: 'awaiting-browser', code: 'DEMO-TEST' })
      }))
      ipcMain.handle('settings:github-cancel', () => end({ state: 'signed-out', reason: 'cancelled' }))
    })
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(page.getByText('DEMO-TEST')).toBeVisible()
    await page.getByRole('button', { name: 'Open GitHub device page' }).click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).press('Enter')
    await expect(page.getByText('Sign-in cancelled')).toBeVisible()
    await expect(page.getByText('DEMO-TEST')).toHaveCount(0)
    await page.getByRole('tab', { name: 'Update', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Update', exact: true })).toBeVisible()
    await expect(page.getByRole('radio', { name: 'Check automatically' })).toBeChecked()
    await expect(page.getByRole('radio', { name: 'Install automatically' })).toHaveCount(0)
    await expect(page.evaluate(async () => {
      try { await window.vault.utilities.setAutoUpdate('install'); return true } catch { return false }
    })).resolves.toBe(false)
    // The controlled radio changes only after main saves the preference.
    await page.getByRole('radio', { name: 'Off', exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Off', exact: true })).toBeChecked()
    expect(JSON.parse(await readFile(join(profile, 'utility-settings.json'), 'utf8')).autoUpdate).toBe('off')
    await expect(page.getByText('Source repository', { exact: true })).toBeVisible()
    await expect(page.getByText('Not connected', { exact: true })).toBeVisible()
    for (const name of ['Check for updates', 'Connect source repository', 'Choose repository']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeEnabled()
    }
    await expect(page.getByRole('button', { name: 'Update', exact: true })).toBeDisabled()
    await expect(page.getByText('Connect a source repository to update.', { exact: true })).toBeVisible()
    await desktop.evaluate(({ ipcMain }) => {
      const stub = (channel, value) => { ipcMain.removeHandler(channel); ipcMain.handle(channel, async () => value) }
      stub('settings:github-account', { state: 'signed-in', login: 'fixture-reader', name: 'Fixture Owner' })
      stub('settings:repository', {
        path: '/tmp/talisman-source', branch: 'main', ahead: 0, behind: 0, dirty: false, head: '0'.repeat(40),
      })
    })
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Profile', exact: true }).click()
    await expect(page.getByText('@fixture-reader', { exact: false }).first()).toBeVisible()
    await expect(page.getByText('Fixture Owner', { exact: true })).toBeVisible()
    await page.getByRole('tab', { name: 'Update', exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Off', exact: true })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Update', exact: true })).toBeEnabled()
    await page.getByRole('tab', { name: 'About', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Talisman Vault', exact: true })).toBeVisible()
    await expect(page.getByText(await desktop.evaluate(({ app }) => app.getVersion()), { exact: true })).toBeVisible()
    if (packagedExecutable) {
      const commit = await page.evaluate(() => window.vault.utilities.appInfo().then(info => info.sourceCommit))
      expect(commit).toMatch(/^[0-9a-f]{40}$/)
    }
    await page.getByText('Read the MIT project license', { exact: true }).click()
    await expect(page.getByText(/Permission is hereby granted/)).toBeVisible()
    expect(errors).toEqual([])
    expect(thumbnails.some(url => url.includes(unloggedId))).toBe(false)
    for (const [path, content] of Object.entries(fixtureNotes)) {
      expect(await readFile(join(root, path), 'utf8')).toBe(content)
    }
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
