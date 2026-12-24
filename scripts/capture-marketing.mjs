// Opt in after building: node scripts/capture-marketing.mjs [--output <directory>]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { _electron as electron, expect } from '@playwright/test'
import { isolatedDesktop, isolateServices } from '../tests/fixture.mjs'
import { books, createFieldGuide, fieldTrip, followUp, instant, jacket, mapTask, trail, zone } from '../tests/marketing-fixture.mjs'

const { values } = parseArgs({ options: { output: { type: 'string' }, controls: { type: 'boolean' } } })
if (values.controls) assert(values.output, 'Specify a separate --output directory for control comparisons')
const repo = resolve(import.meta.dirname, '..')
const output = values.output ? resolve(values.output) : join(repo, 'docs/screenshots')
assert(!output.split('/').some(part => part.toLowerCase() === '00 human'), 'Never export into a Human workspace')
const wide = { width: 1440, height: 940 }
const compact = { width: 720, height: 520 }

async function gallery(desktop, vault) {
  const page = await desktop.firstWindow()
  page.setDefaultTimeout(8000)
  await isolateServices(desktop, vault)
  // Pin scan timestamps in this disposable Electron process as well as the
  // renderer calendar. Keep timers running for UI updates and canvas painting.
  await desktop.evaluate((_, iso) => {
    const fixed = Date.parse(iso)
    globalThis.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [fixed])) }
      static now() { return fixed }
    }
  }, instant)
  await page.clock.setFixedTime(new Date(instant))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setTimezoneOverride', { timezoneId: zone })
  await session.send('Emulation.setLocaleOverride', { locale: 'en-US' })
  await page.setViewportSize(wide)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // Serve only the two invented books. isolateServices aborts all other HTTP(S).
  const docs = books.map(({ title }, i) => ({ title, cover_i: i + 1 }))
  await page.route(/^https:\/\/openlibrary\.org\/search\.json\?/, route => route.fulfill({ json: { docs } }))
  for (const [i, book] of books.entries()) {
    await page.route(`https://covers.openlibrary.org/b/id/${i + 1}-M.jpg`,
      route => route.fulfill({ contentType: 'image/svg+xml', body: jacket(book) }))
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const shell = page.locator('.shell')
  const frames = new Map()
  const solidOnly = await desktop.evaluate(({ nativeTheme }) =>
    nativeTheme.prefersReducedTransparency || nativeTheme.shouldUseHighContrastColors)
  async function appearance(theme, surface = 'illustrated') {
    await page.evaluate(({ theme, surface }) => {
      localStorage.setItem('talisman-preferences-v1', JSON.stringify({
        theme, surface, wallpaper: 'emerald', motion: 'off', intensity: 100, saturation: 120,
      }))
      localStorage.setItem('talisman-vault.video-thumbnails', 'hidden')
    }, { theme, surface })
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
    await expect(shell).toHaveAttribute('data-surface', solidOnly ? 'solid' : surface)
    if (surface === 'illustrated' && !solidOnly) {
      await expect(page.locator('.vault-landscape')).toHaveAttribute('src', `./wallpapers/emerald-${theme}.jpg`)
    }
  }

  async function capture(name, size = wide) {
    await expect(page.locator('.vault-name')).toHaveText('Field Guide')
    await expect(page.locator('.page-notices')).toHaveText('')
    await expect(shell).toHaveAttribute('data-surface', /^(illustrated|solid)$/)
    await expect(page.locator('h1').first()).not.toHaveText('Settings')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.mouse.move(1, 1)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].filter(img => img.getClientRects().length).map(img => img.decode()))
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      if (document.documentElement.scrollWidth > innerWidth) throw new Error('Horizontal overflow')
      if (/\/Users\/|\/private\/|\/var\/folders\/|github\.com\/login|obsidian:\/\/|@/.test(document.body.innerText)) {
        throw new Error('Unexpected personal or external content')
      }
    })
    assert.deepEqual(errors, [])
    const png = await page.screenshot({ type: 'png', scale: 'css', animations: 'disabled', caret: 'hide' })
    assert.equal(png.readUInt32BE(16), size.width)
    assert.equal(png.readUInt32BE(20), size.height)
    frames.set(`${name}.png`, png)
    console.log(`${name}.png · ${size.width}×${size.height} · ${await shell.getAttribute('data-surface')}`)
  }

  await appearance('dark')
  await button('Connect vault').click()
  await button('Full dashboard').click()
  await expect(page.locator('.daily-banner')).toContainText(fieldTrip)
  await page.evaluate(async () => {
    const { vaultId } = await window.vault.snapshot()
    localStorage.setItem(`talisman-vault.tidbit-topics:${vaultId}`, JSON.stringify(['Sketching', 'Wayfinding', 'Botany']))
  })
  await appearance('dark')
  await expect(page.locator('.daily-banner')).toContainText(fieldTrip)
  await expect(page.locator('.human-tidbit')).toHaveCount(3)
  await expect(page.locator('.reading-cover img')).toHaveCount(books.length)
  await button('Reveal answer').click()
  await expect(page.locator('.human-answer')).toContainText('A steep slope')
  await capture('today')

  await appearance('light', 'solid')
  await button('Read source').click()
  await expect(page.locator('h1').first()).toHaveText('Library')
  await expect(page.getByRole('complementary')).toContainText(trail)
  await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('North lookout')
  await expect(page.locator('.library-browser .note-row[aria-pressed=true]')).toBeInViewport({ ratio: 1 })
  await capture('library')
  if (values.controls) {
    await appearance('light', 'solid')
    await page.setViewportSize(compact)
    await button('Library').click()
    await expect(page.getByRole('searchbox', { name: 'Search library' })).toBeInViewport()
    await capture('library-compact', compact)
    if (await button('All notes').isVisible()) await button('All notes').click()
    if (await button('Filters').isVisible()) {
      await button('Filters').click()
      await page.getByRole('combobox', { name: 'Filter by tag' }).selectOption('Botany')
      await expect(button('Filters')).toHaveText('Filters (1)')
      await capture('library-filters', compact)
    }
    await page.setViewportSize(wide)
  }

  async function board(theme) {
    await appearance(theme)
    await button('Planner').click()
    // The pre-pilot build uses a button for Board.
    await page.getByRole('radio', { name: 'Board', exact: true }).or(button('Board')).click()
    await expect(page.locator('.planner-card')).toHaveCount(9)
    await expect(page.locator('.planner-card').filter({ hasText: followUp })).toContainText(trail)
    for (const card of await page.locator('.planner-card').all()) await expect(card).toBeInViewport({ ratio: 1 })
  }
  await board('light')
  await capture('light')
  await board('dark')
  await capture('dark')
  await page.setViewportSize(compact)
  await expect(page.locator('.planner-card:visible')).toHaveCount(2)
  for (const card of await page.locator('.planner-card:visible').all()) await expect(card).toBeInViewport({ ratio: 1 })
  await capture('compact', compact)
  if (values.controls) {
    if (await page.getByRole('combobox', { name: 'Planner view' }).isVisible()) {
      await page.getByRole('combobox', { name: 'Status for Compare pencils' }).selectOption('Planned')
      await expect(button('Move Compare pencils')).toBeEnabled()
      await capture('pending-move', compact)
    }
    return frames
  }
  await page.setViewportSize(wide)
  await page.getByRole('radio', { name: 'Week', exact: true }).click()
  await expect(page.locator('.schedule-track:visible')).toHaveCount(7)
  await expect(page.locator('.schedule-block').filter({ hasText: followUp })).toBeInViewport({ ratio: 1 })
  await capture('week')

  await button('Knowledge graph').click()
  await page.getByRole('searchbox', { name: /Search Human notes/ }).fill(`${trail}.md`)
  await page.getByRole('list', { name: 'Human graph notes' }).getByRole('button').first().click()
  await button('Focus here').click()
  await expect(page.getByRole('heading', { name: `Focus: ${trail}` })).toBeVisible()
  await expect(page.locator('.graph-legend')).toContainText('13 notes')
  await page.getByRole('searchbox', { name: /Search Human notes/ }).fill('Fern hollow')
  await page.getByRole('list', { name: 'Human graph notes' }).getByRole('button', { name: /Fern hollow/ }).click()
  await expect(page.getByRole('complementary')).toContainText('shared neighbors')
  await button('Fit').click()
  await page.locator('h1').first().evaluate(heading => heading.scrollIntoView({ block: 'end' }))
  await expect(page.locator('.graph-stage canvas')).toBeInViewport({ ratio: 1 })
  await capture('graph')

  await button('Machine').click()
  await button('Kanban').click()
  await page.locator(`[data-task-path="01 Machine/Projects/Field Guide/Tasks/${mapTask}.md"]`).click()
  await expect(page.getByRole('complementary').getByRole('heading', { name: mapTask })).toBeVisible()
  await expect(button('Plan a follow-up')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('first proof')
  await capture('kanban')
  return frames
}

const directory = await mkdtemp(join(tmpdir(), 'talisman-gallery-'))
let desktop
try {
  const profile = join(directory, 'profile')
  await mkdir(profile)
  await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
  const vault = await createFieldGuide(directory)
  const isolated = isolatedDesktop(profile)
  desktop = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), cwd: repo,
    args: [...isolated.args, '--lang=en-US'],
    env: { ...isolated.env, TZ: zone },
  })
  const userData = await desktop.evaluate(({ app }) => app.getPath('userData'))
  assert.equal(await realpath(userData), await realpath(profile))
  const captures = await gallery(desktop, vault)
  // Publish only after every frame has passed; never write profiles or traces here.
  await mkdir(output, { recursive: true })
  for (const [name, png] of captures) await writeFile(join(output, name), png)
} finally {
  try { await desktop?.close() } finally { await rm(directory, { recursive: true, force: true }) }
}
