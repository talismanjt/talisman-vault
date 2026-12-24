import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { projectPurpose, projectTasks, scanProjects } from '../dist/main/electron/projects.js'
import { scanVault } from '../dist/main/electron/vault.js'
import { createVault } from './fixture.mjs'

test('project purpose skips frontmatter, headings and metadata', () => {
  assert.equal(projectPurpose('---\nproject: A\n---\n# Title\n\nBuilds a thing. More text.'), 'Builds a thing.')
  assert.equal(projectPurpose('# Only heading'), '')
})

test('task groups accept the index format and the blocked heading', () => {
  const tasks = projectTasks('## Now\n- [[Tasks/One|Alias]]\n## Next\n- Plain task\n## Blocked / needs owner\n- [[Tasks/Two]]\n## Done\n- [[Tasks/Three]]')
  assert.deepEqual(tasks, { now: ['Alias'], next: ['Plain task'], blocked: ['Two'], done: ['Three'] })
})

test('scan lists taskless projects and reports broken links without inventing tasks', async t => {
  const root = await mkdtemp(join(tmpdir(), 'talisman-projects-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, '01 Machine/Projects/Beta'), { recursive: true })
  await mkdir(join(root, '01 Machine/Projects/Alpha'), { recursive: true })
  await mkdir(join(root, '01 Machine/Projects/No context'), { recursive: true })
  await writeFile(join(root, '01 Machine/Projects/Alpha/Context.md'), '# Alpha\n\nAlpha purpose.')
  await writeFile(join(root, '01 Machine/Projects/Alpha/Tasks.md'), '## Now\n- [[Tasks/Do]]')
  await writeFile(join(root, '01 Machine/Projects/Beta/Context.md'), '# Beta\n\nBeta purpose.')
  const projects = await scanProjects(root)
  assert.deepEqual(projects.map(project => project.name), ['Alpha', 'Beta'])
  assert.equal(projects[0].purpose, 'Alpha purpose.')
  assert.deepEqual(projects[0].paths, {
    Context: '01 Machine/Projects/Alpha/Context.md', Tasks: '01 Machine/Projects/Alpha/Tasks.md',
  })
  assert.equal(projects[0].issues[0].kind, 'unresolved')
  assert.deepEqual(projects[0].tasks.now, [])
  assert.deepEqual(projects[1].tasks, { now: [], next: [], blocked: [], done: [] })
})

test('all projects and tasks survive the old 32-project and 50-label limits, including graph evidence', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const base = '01 Machine/Projects'
  for (let i = 0; i < 35; i++) {
    const folder = join(root, base, `Example ${i}`)
    await mkdir(join(folder, 'graphify-out'), { recursive: true })
    await writeFile(join(folder, 'Context.md'), `# Example ${i}`)
    await writeFile(join(folder, 'graphify-out/graph.json'), JSON.stringify({
      directed: false, multigraph: false, links: [], nodes: [{ id: 'x', label: 'context', source_file: 'Context.md' }],
    }))
  }
  const project = `${base}/Example 0`
  await mkdir(join(root, project, 'Tasks'))
  const order = Array.from({ length: 56 }, (_, i) => 55 - i)
  for (const i of order) {
    await writeFile(join(root, project, `Tasks/${i}.md`), `---\nproject: Example 0\nkind: task\nstatus: Done\n---\n# Task ${i}`)
  }
  await writeFile(join(root, project, 'Tasks.md'), `## Done\n${order.map(i => `- [[Tasks/${i}#Heading]]`).join('\n')}`)
  const { snapshot, plannerProjects } = await scanVault(root)
  const example = plannerProjects.find(item => item.name === 'Example 0')
  assert.equal(plannerProjects.filter(item => item.name.startsWith('Example ')).length, 35)
  assert.equal(snapshot.projectGraphs.length, 35)
  assert.deepEqual(example.tasks.done, order.map(i => `Task ${i}`))
  assert.deepEqual(example.taskPaths, snapshot.tasks.filter(task => task.project === example.name).map(task => task.path))
  assert.deepEqual(await scanProjects(root), plannerProjects)
})

test('large project graphs keep indexed evidence within the byte, node and edge limits', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, '01 Machine/Projects/Survey')
  await mkdir(join(folder, 'graphify-out'), { recursive: true })
  await writeFile(join(folder, 'Context.md'), '# Survey')
  const graph = join(folder, 'graphify-out/graph.json')
  const nodes = Array.from({ length: 2_000 }, (_, i) => ({
    id: String(i), label: `Heading ${i}`, source_file: i === 0 ? '../Other/Context.md' : 'Context.md',
  }))
  const links = Array.from({ length: 6_000 }, (_, i) => ({
    source: String(i % 2_000), target: String((i + 1 + Math.floor(i / 2_000)) % 2_000),
    relation: 'contains', confidence: 'EXTRACTED', source_file: 'Context.md',
  }))
  const data = { directed: true, multigraph: false, nodes, links }
  const json = JSON.stringify(data)
  assert.ok(json.length > 512 * 1024 && json.length < 2 * 1024 * 1024)
  await writeFile(graph, json)
  const { snapshot } = await scanVault(root)
  const result = snapshot.projectGraphs.find(item => item.project === 'Survey')
  assert.equal(result.nodes.length, 1_999)
  assert.equal(result.edges.length, 5_994)
  assert.ok(result.nodes.every(node => node.path === '01 Machine/Projects/Survey/Context.md'))
  for (const oversized of [
    json.padEnd(2 * 1024 * 1024 + 1),
    JSON.stringify({ ...data, nodes: [...nodes, { ...nodes[1], id: 'extra' }] }),
    JSON.stringify({ ...data, links: [...links, { ...links[1], target: '25' }] }),
  ]) {
    await writeFile(graph, oversized)
    const { snapshot } = await scanVault(root)
    assert.equal(snapshot.projectGraphs.some(item => item.project === 'Survey'), false)
    assert.ok(snapshot.machineNotes.some(note => note.path === '01 Machine/Projects/Survey/Context.md'))
    assert.ok(snapshot.diagnostics.some(issue => issue.path === '01 Machine/Projects/Survey' && issue.kind === 'unavailable'))
  }
})

test('Machine graph compares original Markdown bytes and paths without following manifest links', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, '01 Machine/Projects/Studio')
  const graph = join(folder, 'graphify-out')
  const context = join(folder, 'Context.md')
  const manifest = join(graph, 'manifest.json')
  await mkdir(graph, { recursive: true })
  const text = '\uFEFF# Studio\r\n'
  await writeFile(context, text)
  await writeFile(join(graph, 'graph.json'), JSON.stringify({
    directed: false, multigraph: false, links: [], nodes: [{ id: 'x', label: 'context', source_file: 'Context.md' }],
  }))
  const check = async () => (await scanVault(root)).snapshot.projectGraphs[0].manifest
  assert.equal(await check(), 'unknown')
  const checksum = { ast_hash: createHash('md5').update(text).digest('hex') }
  await writeFile(manifest, JSON.stringify({ 'Context.md': checksum }))
  assert.equal(await check(), 'matches')
  await writeFile(context, text.trim())
  assert.equal(await check(), 'differs')
  await writeFile(context, text)
  await writeFile(join(folder, 'New.md'), '# New')
  assert.equal(await check(), 'differs')
  await writeFile(manifest, JSON.stringify({ 'Context.md': checksum, '../New.md': checksum }))
  assert.equal(await check(), 'differs')
  await writeFile(manifest, '{')
  assert.equal(await check(), 'unknown')
  await rm(manifest)
  await symlink(context, manifest)
  assert.equal(await check(), 'unknown')
})

test('only exact available project paths are offered; missing context does not hide valid tasks', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  assert.equal((await scanVault(root)).snapshot.diagnostics.some(issue => issue.kind === 'missing-project'), false)
  const folder = join(root, '01 Machine/Coding Projects')
  await mkdir(folder)
  for (const name of ['Dakila', 'Unavailable']) {
    await writeFile(join(folder, `${name}.md`), `---\nkind: coding-project\nproject: ${name}\n---\n[[01 Machine/Projects/${name}/Context|Open]]`)
  }
  const base = '01 Machine/Projects/Dakila'
  const path = `${base}/Tasks/One.md`
  await mkdir(join(root, base, 'Tasks'), { recursive: true })
  await writeFile(join(root, path), '---\nproject: Dakila\nkind: task\nstatus: Next\n---\n# One')
  await writeFile(join(root, base, 'Activity.md'), '# Activity')
  await writeFile(join(root, base, 'Tasks.md'), `## Now\n- [[${path}|Old title]]\n- [[Tasks/One]]\n- [[../Notebook/Tasks/Other task]]`)
  await symlink(join(root, base, 'Activity.md'), join(root, base, 'Decisions.md'))
  const { snapshot, plannerProjects } = await scanVault(root)
  const project = plannerProjects.find(item => item.name === 'Dakila')
  assert.deepEqual(project.paths, { Activity: `${base}/Activity.md`, Tasks: `${base}/Tasks.md` })
  assert.deepEqual(project.taskPaths, [path])
  assert.deepEqual(project.tasks.next, ['One'])
  assert.ok(project.issues.some(issue => issue.kind === 'missing-context'))
  assert.ok(project.issues.some(issue => issue.kind === 'unresolved'))
  assert.ok(project.issues.some(issue => issue.reason.includes('Duplicate')))
  assert.equal(snapshot.diagnostics.filter(issue => issue.kind === 'missing-project').length, 2)
  await writeFile(join(root, base, 'Context.md'), '# Dakila')
  const next = await scanVault(root)
  const missing = next.snapshot.diagnostics.filter(issue => issue.kind === 'missing-project')
  assert.equal(missing.length, 1)
  assert.equal(missing[0].path, '01 Machine/Coding Projects/Unavailable.md')
  assert.equal(next.plannerProjects.find(item => item.name === 'Dakila').codingPath, '01 Machine/Coding Projects/Dakila.md')
})

test('coding shortcuts use exact context links and preserve a single board per project', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, '01 Machine/Coding Projects')
  await mkdir(folder)
  const header = '---\nkind: coding-project\nproject: Notebook\n---\n'
  const link = '[[01 Machine/Projects/Notebook/Context|Context]]'
  for (const [file, body] of Object.entries({ Alias: link, Notebook: link, Wrong: link.replace('Notebook', 'Other'),
    Code: `\`${link}\``, Relative: '[[../Projects/Notebook/Context]]' })) {
    await writeFile(join(folder, `${file}.md`), header + body)
  }
  const { snapshot } = await scanVault(root)
  assert.equal(snapshot.plannerProjects.filter(project => project.codingPath).length, 1)
  assert.equal(snapshot.plannerProjects.find(project => project.codingPath).codingPath, '01 Machine/Coding Projects/Notebook.md')
  assert.equal((await scanProjects(root)).filter(project => project.codingPath).length, 1)
  const issues = snapshot.diagnostics.filter(issue => issue.path.startsWith('01 Machine/Coding Projects/'))
  assert.equal(issues.filter(issue => issue.kind === 'conflict').length, 1)
  assert.equal(issues.filter(issue => issue.kind === 'invalid-metadata').length, 3)
  assert.equal(snapshot.tasks.filter(task => task.project === 'Notebook').length, 3)
})

test('checkout registration reports shared and blocked sources independently of membership and task status', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const machine = join(root, '01 Machine')
  await mkdir(join(machine, 'Engineering'))
  await mkdir(join(machine, 'Coding Projects'))
  const row = (name, key, status) => `| \`${key}\` | [[01 Machine/Projects/${name}/Context|${name}]] | ${status} |`
  await writeFile(join(machine, 'Engineering/Coding Projects.md'), [
    row('Shared','site-a','Ready'), row('Shared','site-b','Ready'), row('Pending','waiting','Blocked'),
    row('Notebook','extra','Ready'),
  ].join('\n'))
  for (const name of ['Shared', 'Pending']) {
    await mkdir(join(machine, 'Projects', name))
    await writeFile(join(machine, 'Projects', name, 'Context.md'), `# ${name}`)
    await writeFile(join(machine, `Coding Projects/${name}.md`), `---\nkind: coding-project\nproject: ${name}\n---\n[[01 Machine/Projects/${name}/Context]]`)
  }
  const { plannerProjects } = await scanVault(root)
  assert.deepEqual(plannerProjects.filter(p => p.codingPath).map(p => [p.name, p.checkoutStatus, p.taskPaths.length]),
    [['Pending', 'Blocked', 0], ['Shared', 'Ready', 0]])
  assert.equal(plannerProjects.find(p => p.name === 'Notebook').checkoutStatus, undefined)
})
