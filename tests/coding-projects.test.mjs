import assert from 'node:assert/strict'
import fs, { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import test from 'node:test'
import { CodingProjects } from '../dist/main/electron/coding-projects.js'
import { scanVault } from '../dist/main/electron/vault.js'

const create = { mode: 'create', name: 'New Board', purpose: 'Organize the design notes.' }
const link = { mode: 'link', name: 'Existing' }
const yes = async () => true
const projects = '01 Machine/Projects'
const shortcuts = '01 Machine/Coding Projects'

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'talisman-coding-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'Vault')
  const profile = join(base, 'Profile')
  const code = join(base, 'Local source')
  const existing = join(root, projects, link.name)
  const human = join(root, '00 Human')
  const planner = join(root, '01 Machine/Planner')
  for (const dir of [profile, code, human, planner, join(existing, 'Tasks')]) await mkdir(dir, { recursive: true })
  for (const dir of [human, planner, code]) await writeFile(join(dir, 'Keep.md'), 'Do not change.')
  for (const key of ['Context', 'Activity', 'Decisions']) await writeFile(join(existing, `${key}.md`), `# ${key}\n\nOriginal.`)
  await writeFile(join(existing, 'Tasks.md'), '## Next\n- [[Tasks/First]]')
  await writeFile(join(existing, 'Tasks/First.md'), '---\nkind: task\nproject: Existing\nstatus: Next\n---\n# First')
  return { root, profile, code, existing, human, planner, service: new CodingProjects(profile), scan: await scanVault(root) }
}

test('link is exclusive and idempotent; preserves the original task notes and opens the indexed board', async t => {
  const { root, scan, service } = await fixture(t)
  const result = await service.add(scan, link, async detail => {
    assert.match(detail, /Existing\.md/)
    assert.match(detail, /Original\./)
    return true
  })
  const path = `${shortcuts}/Existing.md`
  assert.equal(result.plannerProjects[0].codingPath, path)
  assert.deepEqual(result.snapshot.tasks, scan.snapshot.tasks)
  const text = await readFile(join(root, path), 'utf8')
  assert.match(text, /kind: coding-project\nproject: "Existing"\ncontext: "\[\[01 Machine\/Projects\/Existing\/Context\]\]"/)
  for (const key of ['Context', 'Tasks', 'Activity', 'Decisions']) assert.ok(text.includes(`[[${projects}/Existing/${key}|${key}]]`))
  assert.ok(text.includes(`![[${projects}/Existing/Tasks]]`))
  const reopened = await service.add(result, link, async () => assert.fail('already linked'))
  assert.equal(reopened.plannerProjects[0].codingPath, path)
  assert.deepEqual(await readdir(join(root, shortcuts)), ['Existing.md'])
  assert.equal(await readFile(join(root, path), 'utf8'), text)
})

test('creation makes an empty standard project; only the app profile retains the optional folder', async t => {
  const { root, scan, service, profile, code, human, planner } = await fixture(t)
  const selection = await service.choose(scan, code)
  assert.deepEqual(Object.keys(selection).sort(), ['name', 'token'])
  assert.equal(selection.name, 'Local source')
  const result = await service.add(scan, { ...create, folderToken: selection.token }, yes)
  const project = result.plannerProjects.find(item => item.name === create.name)
  assert.equal(project.codingPath, `${shortcuts}/New Board.md`)
  assert.equal(project.purpose, create.purpose)
  assert.deepEqual(project.tasks, { now: [], next: [], blocked: [], done: [] })
  assert.deepEqual(project.issues, [])
  assert.deepEqual((await readdir(join(root, projects, create.name))).sort(),
    ['Activity', 'Activity.md', 'Context.md', 'Decisions', 'Decisions.md', 'Tasks', 'Tasks.md'])
  for (const dir of [human, planner, code]) {
    assert.deepEqual(await readdir(dir), ['Keep.md'])
    assert.equal(await readFile(join(dir, 'Keep.md'), 'utf8'), 'Do not change.')
  }
  for (const path of [project.codingPath, ...Object.values(project.paths)]) {
    assert.ok(!(await readFile(join(root, path), 'utf8')).includes(selection.name))
  }
  await assert.rejects(service.add(result, { ...create, name: 'Another', folderToken: selection.token }, yes))
  const restarted = new CodingProjects(profile)
  const fresh = await scanVault(root)
  await restarted.restore(fresh)
  assert.equal(fresh.plannerProjects.find(item => item.name === create.name).localFolderName, selection.name)
  assert.ok(!JSON.stringify(fresh.snapshot).includes(code))
  const other = await fixture(t)
  const separate = await other.service.add(other.scan, create, yes)
  await restarted.restore(separate)
  assert.equal(separate.plannerProjects.find(item => item.name === create.name).localFolderName, undefined)
})

test('canceled and cross-vault folder choices, forged paths and invalid names do not save', async t => {
  const { root, scan, service, code, human } = await fixture(t)
  assert.equal(await service.choose(scan), null)
  await assert.rejects(service.choose(scan, human))
  const { token } = await service.choose(scan, code)
  const other = await fixture(t)
  await assert.rejects(service.add(other.scan, { ...create, folderToken: token }, yes))
  await assert.rejects(service.add(scan, create, async () => false), /Canceled/)
  for (const name of ['.', '..', 'x/../escape', 'a\\b', 'x#part', '[[Target]]', 'a|b', 'bad\nname', 'x.md', 'a'.repeat(256)]) {
    await assert.rejects(service.add(scan, { ...create, name }, yes))
  }
  for (const patch of [{ path: code }, { mode: 'edit' }, { folderToken: code }, { purpose: '' },
    { purpose: 'Line\n---\nkind: task' }, { purpose: '![[00 Human/Keep]]' }]) {
    await assert.rejects(service.add(scan, { ...create, ...patch }, yes))
  }
  assert.deepEqual(await readdir(join(root, projects)), ['Existing'])
  assert.deepEqual((await readdir(join(root, '01 Machine'))).sort(), ['Planner', 'Projects'])
})

test('rechecks preview, project identity, symlinks and offline collisions after confirmation', async t => {
  const { root, scan, service, existing, human } = await fixture(t)
  await assert.rejects(service.add(scan, link, async () => {
    await writeFile(join(existing, 'Tasks/First.md'), 'Changed during preview.')
    return true
  }), /changed/)
  const folder = join(root, shortcuts)
  await symlink(human, folder)
  await assert.rejects(service.add(scan, create, yes))
  assert.deepEqual(await readdir(human), ['Keep.md'])
  await rm(folder)
  await mkdir(folder)
  await writeFile(join(folder, '.New Board.md.icloud'), 'pending')
  await assert.rejects(service.add(scan, create, yes))
  await rm(join(folder, '.New Board.md.icloud'))
  await writeFile(join(folder, 'New Board.md'), 'unrelated')
  await assert.rejects(service.add(scan, create, yes))
  assert.equal(await readFile(join(folder, 'New Board.md'), 'utf8'), 'unrelated')
  await assert.rejects(service.add(scan, { ...create, name: 'existing' }, yes))
  await assert.rejects(service.add(scan, { ...create, name: 'Archive' }, yes))
  assert.deepEqual(await readdir(join(root, projects)), ['Existing'])
})

test('competing creations cannot mix notes or replace the winning project', async t => {
  const { root, scan, service, profile } = await fixture(t)
  const rival = new CodingProjects(profile)
  const results = await Promise.allSettled([
    service.add(scan, create, yes),
    rival.add(scan, { ...create, purpose: 'A different purpose.' }, yes),
  ])
  const successes = results.filter(result => result.status === 'fulfilled')
  assert.equal(successes.length, 1)
  const project = successes[0].value.plannerProjects.find(item => item.name === create.name)
  assert.deepEqual(await readdir(join(root, shortcuts)), ['New Board.md'])
  assert.equal(project.purpose, results[0].status === 'fulfilled' ? create.purpose : 'A different purpose.')
  assert.deepEqual((await scanVault(root)).plannerProjects.find(item => item.name === create.name), project)
})

async function withFault(t, method, intercept, run) {
  const original = fs[method]
  const fault = t.mock.method(fs, method, (...args) => intercept(original, ...args))
  syncBuiltinESMExports()
  try {
    await run()
  } finally {
    fault.mock.restore()
    syncBuiltinESMExports()
  }
}

async function interruptWrite(t, match, run) {
  let interrupted = false
  await withFault(t, 'open', async (open, path, ...args) => {
    const file = await open(path, ...args)
    if (basename(path).startsWith('.talisman-') && (args[0] & fs.constants.O_CREAT)) {
      const write = file.writeFile.bind(file)
      file.writeFile = async text => {
        if (!match(text)) return write(text)
        interrupted = true
        await write(text.slice(0, 5))
        throw new Error('Interrupted after writing a prefix')
      }
    }
    return file
  }, run)
  assert.ok(interrupted)
}

test('interrupted save resumes only matching notes and never replaces an intervening edit', async t => {
  const { root, profile, scan, service } = await fixture(t)
  const base = join(root, projects, create.name)
  await interruptWrite(t, text => text.startsWith('# Activity'), () =>
    assert.rejects(service.add(scan, create, yes), /interrupted/))
  assert.deepEqual((await readdir(base)).sort(), ['Activity', 'Decisions', 'Tasks', 'Tasks.md'])
  const original = await readFile(join(base, 'Tasks.md'), 'utf8')
  const restarted = new CodingProjects(profile)
  await assert.rejects(restarted.add(await scanVault(root), { ...create, purpose: 'Different.' }, yes))
  await writeFile(join(base, 'Tasks.md'), 'Owner edit')
  await assert.rejects(restarted.add(await scanVault(root), create, yes), /changed/)
  assert.equal(await readFile(join(base, 'Tasks.md'), 'utf8'), 'Owner edit')
  await assert.rejects(readdir(join(root, shortcuts)), { code: 'ENOENT' })
  await writeFile(join(base, 'Tasks.md'), original)
  const result = await restarted.add(await scanVault(root), create, yes)
  assert.equal(result.plannerProjects.find(item => item.name === create.name).codingPath, `${shortcuts}/New Board.md`)
  assert.deepEqual(await readdir(profile), [])
})

test('interrupted reservation needs a matching claim and explicit consent before reusing an empty directory', async t => {
  const { root, profile, scan, service } = await fixture(t)
  const folder = join(root, projects, create.name)
  await interruptWrite(t, text => text.startsWith('{"parent"'), () =>
    assert.rejects(service.add(scan, create, yes), /interrupted/))
  assert.deepEqual(await readdir(profile), [])
  await assert.rejects(readdir(folder), { code: 'ENOENT' })
  await interruptWrite(t, text => text.startsWith('{"id"'), () =>
    assert.rejects(service.add(scan, create, yes), /interrupted/))
  assert.deepEqual(await readdir(folder), [])
  assert.equal((await readdir(profile)).length, 1)
  const restarted = new CodingProjects(profile)
  await assert.rejects(restarted.add(scan, { ...create, purpose: 'Other project' }, yes))
  await assert.rejects(restarted.add(scan, create, async detail => !detail.includes('empty folder')), /Canceled/)
  await writeFile(join(folder, 'Owner.md'), 'Not ours')
  await assert.rejects(restarted.add(scan, create, yes))
  assert.deepEqual(await readdir(folder), ['Owner.md'])
  await rm(join(folder, 'Owner.md'))
  const result = await restarted.add(await scanVault(root), create, yes)
  assert.equal(result.plannerProjects.find(item => item.name === create.name).codingPath, `${shortcuts}/New Board.md`)
  assert.deepEqual(await readdir(profile), [])
})

test('a partial shortcut write never occupies the final destination', async t => {
  const { root, service, scan } = await fixture(t)
  await interruptWrite(t, text => text.startsWith('---\nkind: coding-project'), () =>
    assert.rejects(service.add(scan, link, yes), /interrupted/))
  assert.deepEqual(await readdir(join(root, shortcuts)), [])
  const result = await service.add(await scanVault(root), link, yes)
  assert.equal(result.plannerProjects[0].codingPath, `${shortcuts}/Existing.md`)
})

test('a project folder swapped for a symlink between inspection and child creation is refused', async t => {
  const { root, service, scan, human } = await fixture(t)
  const folder = join(root, projects, create.name)
  let swapped = false
  await withFault(t, 'readdir', async (read, path, ...args) => {
    const entries = await read(path, ...args)
    if (path === folder && !swapped) {
      swapped = true
      await rename(folder, `${folder}.moved`)
      await symlink(human, folder)
    }
    return entries
  }, () => assert.rejects(service.add(scan, create, yes)))
  assert.ok(swapped)
  assert.deepEqual(await readdir(human), ['Keep.md'])
})

test('an ancestor swapped during staging cannot redirect the shortcut or cleanup to Human', async t => {
  const { root, service, scan, human } = await fixture(t)
  const machine = join(root, '01 Machine')
  const redirected = join(human, 'Coding Projects')
  await mkdir(redirected)
  let swapped = false
  await withFault(t, 'open', async (open, path, ...args) => {
    const file = await open(path, ...args)
    if (dirname(path) === join(root, shortcuts) && basename(path).startsWith('.talisman-')) {
      const sync = file.sync.bind(file)
      file.sync = async () => {
        await sync()
        swapped = true
        await rename(machine, `${machine}.moved`)
        await symlink(human, machine)
      }
    }
    return file
  }, () => assert.rejects(service.add(scan, link, yes)))
  assert.ok(swapped)
  assert.deepEqual(await readdir(redirected), [])
  assert.equal(await readFile(join(human, 'Keep.md'), 'utf8'), 'Do not change.')
})

test('Darwin refuses a symlink inserted after the last check but before opening a staging file',
  { skip: process.platform !== 'darwin' }, async t => {
    const { root, service, scan, human } = await fixture(t)
    const machine = join(root, '01 Machine')
    const redirected = join(human, 'Coding Projects')
    await mkdir(redirected)
    let rejected
    await withFault(t, 'open', async (open, path, ...args) => {
      if (dirname(path) === join(root, shortcuts) && basename(path).startsWith('.talisman-')) {
        await rename(machine, `${machine}.moved`)
        await symlink(human, machine)
        try { return await open(path, ...args) } catch (error) {
          rejected = error.code
          throw error
        }
      }
      return open(path, ...args)
    }, () => assert.rejects(service.add(scan, link, yes)))
    assert.equal(rejected, 'ELOOP')
    assert.deepEqual(await readdir(redirected), [])
  })

test('exhausting the optional graph allowance alone does not block creation', async t => {
  const { root, service } = await fixture(t)
  const graph = JSON.stringify({ directed: true, multigraph: false, nodes: [
    { id: 'a', label: 'Context', source_file: 'Context.md' },
  ], links: [] }).padEnd(512 * 1024)
  for (let i = 0; i < 32; i++) {
    const folder = join(root, projects, `Board ${i}`)
    await mkdir(join(folder, 'graphify-out'), { recursive: true })
    await writeFile(join(folder, 'Context.md'), '# Board')
    await writeFile(join(folder, 'graphify-out/graph.json'), graph)
  }
  const scan = await scanVault(root)
  assert.ok(scan.snapshot.diagnostics.some(issue => issue.kind === 'limit' && issue.reason.includes('graph')))
  const result = await service.add(scan, create, yes)
  assert.equal(result.plannerProjects.find(item => item.name === create.name).codingPath, `${shortcuts}/New Board.md`)
})
