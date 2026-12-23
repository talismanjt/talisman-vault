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
  assert.match(missing[0].reason, /Harayan Boetheo/)
})
