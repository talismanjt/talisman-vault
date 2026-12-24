import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { briefSections, renderBrief, verifyBrief } from '../dist/main/shared/handoff.js'
import { ProjectBriefs } from '../dist/main/electron/briefs.js'
import { ProfileMemory } from '../dist/main/electron/profile-memory.js'
import { createStarterVault } from '../dist/main/electron/starter.js'
import { scanVault } from '../dist/main/electron/vault.js'

const examples = fileURLToPath(new URL('../starter-vault', import.meta.url))
const helper = fileURLToPath(new URL('../integrations/talisman-briefs.mjs', import.meta.url))
const project = 'Lantern Bay'
const base = `01 Machine/Projects/${project}/`

async function setup(t) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'handoff-')))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const root = await createStarterVault(folder, examples)
  const scan = await scanVault(root)
  const store = new ProfileMemory(join(folder, 'profile'))
  const clipboard = []
  const service = new ProjectBriefs(store, helper, text => clipboard.push(text))
  const parts = briefSections(scan.snapshot, project)
  const selection = parts.filter(part => ['Now', 'Purpose'].includes(part.label))
  const input = { project, kind: 'export', sections: selection.map(part => part.path), markdown: renderBrief(project, selection) }
  return { root, scan, store, clipboard, service, parts, input, vaultId: scan.snapshot.vaultId }
}

test('handoff includes only selected cited Machine project excerpts, with no link expansion or private captures', async t => {
  const { root, scan, store, clipboard, service, parts, input, vaultId } = await setup(t)
  assert.deepEqual(parts.map(item => item.label), ['Purpose', 'Now', 'Blocked', 'Latest dated decision', 'Latest dated activity'])
  assert.match(input.markdown, /Source: `01 Machine\/Projects\/Lantern Bay\/Context.md`/)
  assert.doesNotMatch(input.markdown, /00 Human|amber sundials|shutters|review tomorrow|caretaker|\.obsidian/i)
  await store.change(vaultId, 'Machine', { kind: 'add', text: 'private reminder' })
  await service.change(scan, { ...input, kind: 'copy' }, () => assert.fail('No MCP confirmation for copy'))
  assert.deepEqual(clipboard, [input.markdown])
  assert.deepEqual(await store.briefs(vaultId), [])
  await assert.rejects(readFile(store.briefPath(vaultId)), { code: 'ENOENT' })
  assert.equal(await service.change(scan, input, async () => false), null)
  assert.deepEqual(await store.briefs(vaultId), [])
  const result = await service.change(scan, input, async (name, markdown) => {
    assert.equal(name, project)
    assert.equal(markdown, input.markdown)
    return true
  })
  assert.equal(result.briefs.length, 1)
  assert.equal(result.briefs[0].markdown, input.markdown)
  assert.doesNotMatch(await readFile(store.briefPath(vaultId), 'utf8'), /private reminder|00 Human|amber sundials/)
  const config = JSON.parse(result.configuration).mcp.servers.talisman
  assert.deepEqual(config.command, ['node', helper, '--store', store.briefPath(vaultId)])
  assert.equal(config.protocol, 'legacy')
  assert.ok(!result.configuration.includes(root))
  await service.change(scan, { kind: 'copy-config' })
  assert.equal(clipboard[1], result.configuration)
  await assert.rejects(service.change(scan, input, async () => true), /changed/i)
  const replacement = await service.change(scan, { ...input, previousId: result.briefs[0].id }, async () => true)
  assert.notEqual(replacement.briefs[0].id, result.briefs[0].id)
  await rm(join(root, base), { recursive: true })
  const empty = await service.change(await scanVault(root), { kind: 'revoke', id: replacement.briefs[0].id })
  assert.deepEqual(empty.briefs, [])
  await assert.rejects(service.change(scan, { kind: 'copy-config' }), /share/i)
})

test('duplicate project names, missing or invalid Context, foreign paths and forged previews fail closed', async t => {
  const { scan: { snapshot }, input } = await setup(t)
  const check = (changes, data = input) => verifyBrief({ ...snapshot, ...changes }, project, data.sections, data.markdown)
  assert.ok(check({}))
  const [first] = snapshot.plannerProjects
  for (const name of [project, project.toUpperCase()]) {
    assert.ok(!check({ plannerProjects: [first, { ...first, name }] }))
  }
  assert.ok(!check({ machineNotes: snapshot.machineNotes.filter(note => !note.path.endsWith('Context.md')) }))
  assert.ok(!check({ diagnostics: [{ kind: 'invalid-metadata', path: input.sections[0] }] }))
  for (const sections of [null, false, [], ['00 Human/Start here.md'], [input.sections[0], input.sections[0]], [{}],
    [...input.sections, '01 Machine/Projects/Other/Context.md']]) {
    assert.ok(!check({}, { ...input, sections }))
  }
  assert.ok(!check({}, { ...input, markdown: `${input.markdown}\n\nextra` }))
  for (const name of ['..', 'a/b', 'a\\b', ` ${project}`, '00 Human', 'x\u202e']) assert.deepEqual(briefSections(snapshot, name), [])
})

test('stale sources are rechecked after confirmation before any snapshot or clipboard write', async t => {
  const { scan, service, input, root, store, vaultId, clipboard } = await setup(t)
  const path = join(root, input.sections[0])
  await assert.rejects(service.change(scan, input, async () => {
    await writeFile(path, '# Lantern Bay\n\nRevised after preview.')
    return true
  }), /changed or is unavailable/)
  await rm(path)
  await assert.rejects(service.change(scan, { ...input, kind: 'copy' }), /unavailable/)
  assert.deepEqual(await store.briefs(vaultId), [])
  assert.deepEqual(clipboard, [])
})

test('verified clipboard copy stays available independently of damaged MCP storage', async t => {
  const { scan, service, input, store, vaultId, clipboard } = await setup(t)
  await service.change(scan, input, async () => true)
  await writeFile(store.briefPath(vaultId), 'unreadable')
  await assert.rejects(service.read(vaultId))
  assert.equal(await service.change(scan, { ...input, kind: 'copy' }), 'copied')
  assert.deepEqual(clipboard, [input.markdown])
  assert.equal(await readFile(store.briefPath(vaultId), 'utf8'), 'unreadable')
})

test('known sensitive lines, literal code, comments and cross-project records are omitted', async t => {
  const { scan: { snapshot } } = await setup(t)
  const context = snapshot.machineNotes.find(note => note.path === `${base}Context.md`)
  for (const body of ['<!-- Hidden -->', '%% Hidden %%', '```\nHidden\n```', 'api_key: Hidden',
    'See [[00 Human/Hidden]]', 'file:///home/Hidden', 'https://example.invalid/?q=Hidden']) {
    context.body = `# Lantern Bay\n${body}`
    assert.doesNotMatch(renderBrief(project, briefSections(snapshot, project)), /Hidden/)
  }
  const activity = snapshot.machineNotes.find(note => note.path.includes('/Activity/'))
  activity.properties = { project: 'Other' }
  assert.ok(!briefSections(snapshot, project).some(part => part.path === activity.path))
})
