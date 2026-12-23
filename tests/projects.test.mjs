import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { projectPurpose, projectTasks, scanProjects } from '../dist/main/electron/projects.js'

test('project purpose skips frontmatter, headings and metadata', () => {
  assert.equal(projectPurpose('---\nproject: A\n---\n# Title\n\nBuilds a thing. More text.'), 'Builds a thing.')
  assert.equal(projectPurpose('# Only heading'), '')
})

test('task groups accept the index format and the blocked heading', () => {
  const tasks = projectTasks('## Now\n- [[Tasks/One|Alias]]\n## Next\n- Plain task\n## Blocked / needs owner\n- [[Tasks/Two]]\n## Done\n- [[Tasks/Three]]')
  assert.deepEqual(tasks, { now: ['Alias'], next: ['Plain task'], blocked: ['Two'], done: ['Three'] })
})

test('scan lists only project folders with Context.md and tolerates missing files', async t => {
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
  assert.deepEqual(projects[0], {
    name: 'Alpha', purpose: 'Alpha purpose.',
    tasks: { now: ['Do'], next: [], blocked: [], done: [] },
  })
  assert.deepEqual(projects[1].tasks, { now: [], next: [], blocked: [], done: [] })
})
