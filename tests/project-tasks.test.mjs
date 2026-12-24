import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ProjectTasks } from '../dist/main/electron/project-tasks.js'
import { recoverTasks } from '../dist/main/electron/task-journal.js'
import { moveTaskText, updateTaskIndex } from '../dist/main/electron/task-markdown.js'
import { scanVault } from '../dist/main/electron/vault.js'
import { taskFileName } from '../dist/main/shared/task-file.js'
import { createVault, fixtureNotes, humanPath, taskPath, taskTitle } from './fixture.mjs'

const base = '01 Machine/Projects/Notebook'
const index = `${base}/Tasks.md`
const other = `${base}/Tasks/Other task.md`
const newPath = `${base}/Tasks/Buy paper.md`
const read = (root, path) => readFile(join(root, path), 'utf8')
const change = (scan, path = taskPath, status = 'Done') => ({
  kind: 'move', status, path, revision: scan.snapshot.tasks.find(task => task.path === path)?.revision,
  indexRevision: scan.plannerProjects.find(project => project.name === 'Notebook').indexRevision,
})
const add = scan => ({ kind: 'create', title: 'Buy paper', project: 'Notebook', status: 'Next',
  body: 'Check the list.\n- [ ] Paper\n- [x] Pencils', indexRevision: change(scan).indexRevision })

async function fixture(t) {
  const root = await realpath(await createVault())
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'task-profile-')))
  t.after(async () => {
    assert.equal(await read(root, humanPath), fixtureNotes[humanPath])
    await Promise.all([root, profile].map(path => rm(path, { recursive: true, force: true })))
  })
  const writer = new ProjectTasks(profile)
  const scan = await scanVault(root)
  return { writer, root, profile, scan }
}

test('new tasks have readable Markdown, safe filenames, backlinks, body and the first index position', async t => {
  const { root, writer, scan, profile } = await fixture(t)
  const { receipt, result } = await writer.change(scan, add(scan))
  assert.equal(receipt.path, newPath)
  assert.equal(receipt.undoToken, undefined)
  assert.equal(receipt.title, 'Buy paper')
  const text = await read(root, receipt.path)
  assert.match(text, /project: "Notebook"\nkind: task\nstatus: Next\ntags: \[machine\/task, machine\/project\/notebook\]/)
  assert.ok(text.includes(`[[${base}/Context|Project context]]`))
  assert.ok(text.endsWith(`${add(scan).body}\n`))
  assert.equal(await read(root, index), fixtureNotes[index].replace('## Next\n', `## Next\n- [[${base}/Tasks/Buy paper]]\n`))
  assert.equal(result.snapshot.tasks[0].path, newPath)
  assert.equal((await scanVault(root)).snapshot.tasks[0].indexStatus, 'Next')
  for (const title of ['Buy paper', 'buy PAPER', 'Buy/paper', 'Buy paper.md']) {
    await assert.rejects(writer.change(result, { ...add(result), title }), /filename/)
  }
  assert.equal(await read(root, newPath), text)
  assert.deepEqual(await readdir(profile), [])
  assert.equal(taskFileName(' Buy: paper? '), 'Buy paper.md')
  assert.equal(taskFileName('My note.md.MD'), 'My note.md')
  assert.equal(taskFileName('CON.txt'), '')
  assert.equal(taskFileName('...'), '')
  assert.equal(taskFileName('☕'.repeat(120)), '')
})

test('move and Undo restore the exact nested note, mismatched index, alias and line endings', async t => {
  const { root, writer, scan } = await fixture(t)
  const { receipt, result } = await writer.change(scan, change(scan))
  assert.equal(receipt.title, taskTitle)
  assert.equal(receipt.status, 'Done')
  assert.equal(await read(root, taskPath), fixtureNotes[taskPath].replace('status: Now', 'status: Done'))
  assert.equal(await read(root, index), '## Next\n## Now\n- [[Tasks/Other task]]\n\n## Done\n- [[Tasks/Nested/Check café #1 50%|Stale index alias]]\n')
  const undo = { kind: 'undo', token: receipt.undoToken }
  await assert.rejects(writer.change(result, { ...undo, token: 'made up' }), /undone/)
  const restored = await writer.change(result, undo)
  assert.equal(restored.receipt.status, 'Now')
  assert.equal(await read(root, index), fixtureNotes[index])
  assert.equal(await read(root, taskPath), fixtureNotes[taskPath])
  await assert.rejects(writer.change(restored.result, undo), /undone/)
  const waiting = `${base}/Tasks/Waiting.md`
  const moved = await writer.change(restored.result, change(restored.result, waiting, 'Next'))
  assert.equal(await read(root, waiting), fixtureNotes[waiting].replace('"Blocked / needs owner"', '"Next"'))
  assert.ok((await read(root, index)).includes(`- [[${base}/Tasks/Waiting]]`))
  await writer.change(moved.result, { kind: 'undo', token: moved.receipt.undoToken })
  assert.equal(await read(root, index), fixtureNotes[index])
  assert.equal(await read(root, waiting), fixtureNotes[waiting])
})

test('preserves YAML formatting, comments, index frontmatter, code, aliases and unrelated links', () => {
  const text = '\uFEFF---\r\nproject: Notebook\r\nkind: task\r\nstatus: \'Now\' # keep\r\nagent: Planner\r\n---\r\n# Test\r\nstatus: Now\r\n'
  assert.equal(moveTaskText(text, 'Notebook', 'Now', 'Blocked'), text.replace("'Now'", "'Blocked'"))
  const item = '* [[Other task#Heading|check]]  '
  const prefix = '\uFEFF---\r\nlinks: "[[Tasks/Other task]]"\r\n---\r\n# Tasks\r\n## Now\r\n```\r\n## Done\r\n- [[Other task]]\r\n```\r\n'
  const suffix = '<!-- [[Other task]] -->\r\n- [[Activity/Today]] · [[Decisions/First]]\r\n## Blocked / needs owner\r\n'
  const contents = `${prefix}${item}\r\n${suffix}`
  const candidates = new Set([other])
  assert.equal(updateTaskIndex(contents, base, other, 'Blocked', candidates, false), `${prefix}${suffix}${item}\r\n`)
  for (const extra of [' · [[Activity/Today]]', '\r\n    - details', '\r\n- [[Other task]]', '\r\n## Blocked',
    '\r\n\r\n  Follow-up notes', '\r\nExtra instructions']) {
    assert.throws(() => updateTaskIndex(contents.replace(item, item + extra), base, other, 'Blocked', candidates, false), /Check Tasks.md/)
  }
  assert.throws(() => updateTaskIndex('    ## Done\n', base, other, 'Done', candidates, true), /Check Tasks.md/)
})

test('Markdown task links move intact, with no second wikilink, and Undo restores the index', async t => {
  const { root, writer } = await fixture(t)
  for (const link of ['[Other task](Tasks/Other%20task.md)', '[Alias](<./Tasks/Other task.md#Details>)',
    "[Other](Tasks/Other%20task.md 'Review')", '[Other]( Tasks/Other%20task.md (Review) )',
    '[Other](01%20Machine/Projects/Notebook/Tasks/Other%20task.md "Review")']) {
    const original = `## Now\n- ${link}\n- [Source](https://example.org/Other%20task.md)\n## Done\n`
    await writeFile(join(root, index), original)
    const scan = await scanVault(root)
    assert.equal(scan.snapshot.tasks.find(task => task.path === other).indexStatus, 'Now')
    const { receipt, result } = await writer.change(scan, change(scan, other))
    assert.equal(await read(root, index), original.replace(`- ${link}\n`, '') + `- ${link}\n`)
    assert.equal(result.snapshot.tasks.find(task => task.path === other).indexStatus, 'Done')
    await writer.change(result, { kind: 'undo', token: receipt.undoToken })
    assert.equal(await read(root, index), original)
    assert.throws(() => updateTaskIndex(original + '- [[Tasks/Other task]]\n', base, other, 'Done', new Set([other]), false), /Check Tasks.md/)
  }
})

test('a sibling Markdown source is never moved as a task by basename', async t => {
  const { root, writer } = await fixture(t)
  const source = `${base}/Other task.md`
  const original = '## Now\n- [Source](Other%20task.md)\n## Done\n'
  await writeFile(join(root, source), '# Sibling')
  await writeFile(join(root, index), original)
  const scan = await scanVault(root)
  assert.equal(scan.snapshot.tasks.find(task => task.path === other).unlisted, true)
  await assert.rejects(writer.change(scan, change(scan, other)), /Check Tasks.md/)
  assert.equal(await read(root, index), original)
  assert.equal(await read(root, source), '# Sibling')
  assert.equal(await read(root, other), fixtureNotes[other])
})

test('unsupported and ambiguous links cannot silently acquire a duplicate task entry', () => {
  for (const link of ['[Label](Tasks/Other%20task.md\n "Note")', '[Label][ref]\n\n[ref]: Tasks/Other%20task.md',
    '[Other](Tasks/Other task.md)', '[Other](Tasks/Other%20task.md "unclosed)', '[[Tasks/Other%20task]]',
    '[Label](Tasks/Other%20task.md#Details): additional notes', '[[Tasks/Other task#Section#Subheading]] · details']) {
    const text = `## Now\n- ${link}\n## Done\n`
    assert.throws(() => updateTaskIndex(text, base, other, 'Done', new Set([other]), false), /Check Tasks.md/, link)
  }
})

test('rejects stale note and index, conflicts on Undo, preserves external edits and fails closed on malformed requests', async t => {
  const { root, writer, scan } = await fixture(t)
  const move = change(scan)
  for (const bad of [
    { ...move, kind: 'delete' }, { ...move, status: 'Active' }, { ...move, path: humanPath }, { ...move, body: 'arbitrary write' },
    { ...add(scan), project: '../../00 Human' }, { ...add(scan), status: 'Active' }, { ...add(scan), title: 'Secrets' },
    { ...add(scan), title: '---\nproject: fake' }, { ...add(scan), title: 'AGENTS' }, { ...add(scan), body: 'x'.repeat(16_001) },
  ]) await assert.rejects(writer.change(scan, bad))
  assert.equal(await read(root, index), fixtureNotes[index])
  for (const path of [taskPath, index]) {
    const edited = `${fixtureNotes[path]}\nNewer content`
    await writeFile(join(root, path), edited)
    await assert.rejects(writer.change(scan, move), /changed/)
    if (path === index) await assert.rejects(writer.change(scan, add(scan)), /changed/)
    assert.equal(await read(root, path), edited)
    await writeFile(join(root, path), fixtureNotes[path])
  }
  const { receipt, result } = await writer.change(scan, move)
  const edited = `${await read(root, index)}\nWritten by Obsidian`
  await writeFile(join(root, index), edited)
  await assert.rejects(writer.change(result, { kind: 'undo', token: receipt.undoToken }), /changed/)
  assert.equal(await read(root, index), edited)
  assert.match(await read(root, taskPath), /status: Done/)
})

test('never follows linked files, redirected task folders, iCloud placeholders or incomplete projects', async t => {
  const { root, writer, scan } = await fixture(t)
  const tasks = join(root, base, 'Tasks')
  await rename(tasks, `${tasks}.saved`)
  await symlink(join(root, '00 Human'), tasks)
  await assert.rejects(writer.change(scan, add(scan)))
  await assert.rejects(writer.change(await scanVault(root), add(scan)))
  await assert.rejects(read(root, '00 Human/Buy paper.md'), { code: 'ENOENT' })
  await rm(tasks)
  await rename(`${tasks}.saved`, tasks)
  await link(join(root, humanPath), join(root, newPath))
  await assert.rejects(writer.change(scan, add(scan)))
  await rm(join(root, newPath))
  await writeFile(join(tasks, '.Buy paper.md.icloud'), '')
  await assert.rejects(writer.change(scan, add(scan)))
  await rm(join(tasks, '.Buy paper.md.icloud'))
  await rename(join(root, index), join(root, index + '.original'))
  await symlink(join(root, humanPath), join(root, index))
  await assert.rejects(writer.change(scan, change(scan)))
  assert.equal(await read(root, `${index}.original`), fixtureNotes[index])
  await mkdir(join(root, '01 Machine/Projects/Empty'))
  await writeFile(join(root, '01 Machine/Projects/Empty/Tasks.md'), '# Tasks')
  const incomplete = await scanVault(root)
  await assert.rejects(writer.change(incomplete, { ...add(scan), project: 'Empty' }))
})

// Kill a separate writer at a real filesystem boundary. The app has no fault
// injection flags, and a process exit bypasses all finally/catch cleanup.
function interrupt(root, profile, step, change) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs'
    import { syncBuiltinESMExports } from 'node:module'
    import { scanVault } from './dist/main/electron/vault.js'
    import { ProjectTasks } from './dist/main/electron/project-tasks.js'
    const [root, profile, step, action] = process.argv.slice(1)
    const scan = await scanVault(root)
    for (const op of ['renameSync', 'linkSync', 'unlinkSync']) {
      const fn = fs[op]
      fs[op] = (...args) => {
        const result = fn(...args)
        const [source, dest] = args
        if ((step === 'profile' && op === 'linkSync' && dest.includes('/.pending-task-')) ||
            (step === 'journal' && op === 'renameSync' && dest.includes('/pending-task-')) ||
            (step === 'index-old' && op === 'renameSync' && source.endsWith('/Tasks.md')) ||
            (step === 'index' && op === 'linkSync' && dest.endsWith('/Tasks.md')) ||
            (step === 'old' && op === 'renameSync' && source.endsWith('/Other task.md')) ||
            (step === 'note' && op === 'linkSync' && dest.endsWith('/Buy paper.md')) ||
            (step === 'move' && op === 'linkSync' && dest.endsWith('/Other task.md')) ||
            (step === 'clean' && op === 'unlinkSync' && source.endsWith('.old')) ||
            (step === 'clean-both' && op === 'unlinkSync' && source.endsWith('.old') && !source.includes('/Tasks/'))) process.exit(79)
        return result
      }
    }
    syncBuiltinESMExports()
    await new ProjectTasks(profile).change(scan, JSON.parse(action))
  `, root, profile, step, JSON.stringify(change)], { encoding: 'utf8', timeout: 15_000 })
  assert.equal(child.status, 79, child.stderr)
}

test('interruption while linking a private temporary journal does not block the next operation', async t => {
  const { root, profile, scan, writer } = await fixture(t)
  interrupt(root, profile, 'profile', change(scan, other))
  await recoverTasks(root, profile)
  assert.equal(await read(root, index), fixtureNotes[index])
  assert.equal(await read(root, other), fixtureNotes[other])
  assert.equal((await writer.change(scan, add(scan))).receipt.path, newPath)
})

test('a conflicting recovery keeps an external index edit, restores the missing original and refuses further writes', async t => {
  const { root, profile, scan, writer } = await fixture(t)
  interrupt(root, profile, 'old', change(scan, other))
  const edit = 'A newer index'
  await writeFile(join(root, index), edit)
  await assert.rejects(recoverTasks(root, profile), /needs review/)
  assert.equal(await read(root, other), fixtureNotes[other])
  assert.equal(await read(root, index), edit)
  const fresh = await scanVault(root)
  await assert.rejects(writer.change(fresh, add(fresh)), /needs review/)
  assert.equal(await read(root, index), edit)
})

test('Undo refuses a short link whose candidate set changed even after refresh', async t => {
  const { root, writer } = await fixture(t)
  await writeFile(join(root, index), '## Now\n- [[Other task]]\n')
  const scan = await scanVault(root)
  const { receipt } = await writer.change(scan, change(scan, other))
  await writeFile(join(root, base, 'Tasks/Nested/Other task.md'), fixtureNotes[other])
  await assert.rejects(writer.change(await scanVault(root), { kind: 'undo', token: receipt.undoToken }), /changed/)
  assert.match(await read(root, other), /status: Done/)
})

for (const step of ['clean', 'clean-both']) for (const external of ['', '\nEdited after the move']) {
  test(`a replacement at ${step} never rolls back only the task index (${external ? 'changed' : 'identical'} note)`, async t => {
    const { root, profile, scan } = await fixture(t)
    interrupt(root, profile, step, change(scan, other))
    const moved = await read(root, other) + external
    const movedIndex = await read(root, index)
    await writeFile(join(root, other + '.editor'), moved)
    await rename(join(root, other + '.editor'), join(root, other))
    if (external) {
      await assert.rejects(recoverTasks(root, profile), /needs review/)
      assert.ok((await readdir(profile)).some(file => file.startsWith('pending-task-')))
    } else {
      await recoverTasks(root, profile)
      assert.deepEqual(await readdir(profile), [])
    }
    assert.equal(await read(root, index), movedIndex)
    assert.equal(await read(root, other), moved)
    const task = (await scanVault(root)).snapshot.tasks.find(item => item.path === other)
    assert.equal(task.status, 'Done')
    assert.equal(task.indexStatus, 'Done')
  })
}

for (const step of ['journal', 'index-old', 'index', 'old', 'note', 'move', 'clean']) {
  test(`restart recovers a writer interrupted at ${step} without deleting a project task`, async t => {
    const { root, profile, scan } = await fixture(t)
    interrupt(root, profile, step, step === 'note' ? add(scan) : change(scan, other))
    await recoverTasks(root, profile)
    await recoverTasks(root, profile)
    const after = await scanVault(root)
    if (step === 'note') assert.equal(after.snapshot.tasks.find(task => task.path === newPath).indexStatus, 'Next')
    else if (step === 'clean' || step === 'move') assert.equal(after.snapshot.tasks.find(task => task.path === other).indexStatus, 'Done')
    else {
      assert.equal(await read(root, index), fixtureNotes[index])
      assert.equal(await read(root, other), fixtureNotes[other])
    }
    assert.deepEqual(await readdir(profile), [])
    for (const path of [base, `${base}/Tasks`]) assert.ok(!(await readdir(join(root, path))).some(name => name.startsWith('.talisman')))
  })
}
