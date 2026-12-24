import { _electron as electron, expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createVault, fixtureNotes, humanPath, isolatedDesktop, isolateServices } from './fixture.mjs'

const require = createRequire(import.meta.url)

test('reveal, follow evidence and grade by keyboard; local review survives a new brief and stays in its vault', async () => {
  const root = await createVault()
  const other = await createVault()
  const profile = await mkdtemp(join(tmpdir(), 'talisman-learning-'))
  const executable = process.env.TALISMAN_TEST_EXECUTABLE
  const project = '01 Machine/Projects/Machine Intelligence/'
  const card = `${project}Cards/First.md`
  const contents = `---\ndue: "2000-01-01"\n---\n# Recall the result?\n\nSource: [[${humanPath}|Practice]]\n\n> [!question]- Reveal answer\n> Verify the result.`
  let desktop
  try {
    for (const folder of [root, other]) {
      await writeFile(join(folder, card), contents)
      await rm(join(folder, `${project}Briefs/2026-12-22.md`))
      await writeFile(join(folder, `${project}Briefs/2000-01-01.md`),
        `---\ndate: "2000-01-01"\n---\n## Review due\n- [[${card}]]`)
    }
    const topics = join(other, '00 Human/3 - Tags/Topics')
    await mkdir(topics, { recursive: true })
    await writeFile(join(topics, 'Listening.md'), '---\naliases: [Music]\n---\n# Listening\n\nA synthetic topic.')
    await writeFile(join(profile, 'utility-settings.json'), JSON.stringify({ autoUpdate: 'off' }))
    desktop = await electron.launch({ executablePath: executable || require('electron'), ...isolatedDesktop(profile, executable) })
    const page = await desktop.firstWindow()
    await isolateServices(desktop, root)
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Connect vault').click()
    await button('Full dashboard').click()
    const queue = page.getByRole('region', { name: 'Review due' })
    const reveal = queue.getByRole('button', { name: 'Reveal answer' })
    const grade = queue.getByRole('button', { name: /^Good/ })
    await expect(queue).toContainText('Overdue 2000-01-01')
    await expect(queue).toContainText('Listed in brief 2000-01-01')
    await expect(grade).toHaveCount(0)
    await reveal.press('Enter')
    await expect(queue).toContainText('Verify the result.')
    await queue.getByRole('button', { name: /Practice \(open in Obsidian\)/ }).press('Enter')
    await expect.poll(async () => {
      const uri = await desktop.evaluate(() => globalThis.openedNoteUri)
      return uri && new URL(uri).searchParams.get('path')
    }).toBe(join(await realpath(root), humanPath))
    await queue.getByRole('button', { name: 'Hide answer' }).press('Enter')
    await expect(grade).toHaveCount(0)
    await page.setViewportSize({ width: 720, height: 520 })
    await reveal.press('Enter')
    const next = await grade.locator('time').innerText()
    await grade.press('Enter')
    await expect(queue.getByRole('heading', { name: 'Review due' })).toBeFocused()
    await expect(queue.getByRole('status')).toContainText(`Good saved · Next review ${next}`)
    await expect(reveal).toHaveCount(0)
    await writeFile(join(root, `${project}Briefs/2000-01-02.md`), '---\ndate: "2000-01-02"\n---\n## Review due\nNone.')
    await button('Refresh vault').click()
    await expect(queue).toContainText('Latest brief: 2000-01-02')
    await page.reload()
    await expect(queue).toContainText(`Next review ${next} · 1 scheduled`)
    await queue.getByText('Review history · 1 completed').click()
    await expect(queue.locator('ol')).toContainText(`Good · Next set for ${next}`)
    await desktop.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
    }, other)
    await button('Choose vault').click()
    await expect(page.locator('.vault-name')).toHaveText(basename(other))
    await button('Full dashboard').click()
    await expect(reveal).toBeVisible()
    await expect(queue.getByText(/Review history/)).toHaveCount(0)
    const topic = page.locator('.human-topic').filter({ hasText: 'Listening' })
    await expect(topic).toContainText('2 source notes · No main note linked')
    await topic.getByRole('button', { name: 'Listening', exact: true }).press('Enter')
    await expect(page.getByRole('region', { name: 'Note preview' })).toContainText('A synthetic topic.')
    expect(await readFile(join(root, humanPath), 'utf8')).toBe(fixtureNotes[humanPath])
    expect(await readFile(join(root, card), 'utf8')).toBe(contents)
  } finally {
    await desktop?.close()
    await Promise.all([root, other, profile].map(folder => rm(folder, { recursive: true, force: true })))
  }
})
