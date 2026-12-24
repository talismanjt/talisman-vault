// Optional integration check: run after build with an absolute OpenCode V2 CLI
// path. Never attach to a running service or use the developer's project config.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { stripVTControlCharacters, promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { ProjectBriefs } from '../dist/main/electron/briefs.js'
import { ProfileMemory } from '../dist/main/electron/profile-memory.js'
import { createStarterVault } from '../dist/main/electron/starter.js'
import { scanVault } from '../dist/main/electron/vault.js'
import { briefSections, renderBrief } from '../dist/main/shared/handoff.js'

const run = promisify(execFile)
const cli = process.argv[2]
if (!cli || !isAbsolute(cli)) throw new Error('Pass an absolute OpenCode V2 CLI path.')
const path = relative => fileURLToPath(new URL(`../${relative}`, import.meta.url))
const root = await realpath(await mkdtemp(join(tmpdir(), 'talisman-opencode-')))
try {
  const cwd = join(root, 'Example client')
  const home = join(root, 'home')
  await Promise.all([cwd, home].map(folder => mkdir(folder, { mode: 0o700 })))
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, PWD: cwd, TMPDIR: root, NO_COLOR: '1',
    XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
    XDG_DATA_HOME: join(home, 'data'), XDG_STATE_HOME: join(home, 'state'),
    OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1',
  }
  const options = { cwd, env, timeout: 30_000, maxBuffer: 256 * 1024 }
  const version = stripVTControlCharacters((await run(cli, ['--version'], options)).stdout).match(/\bv?(2\.\d+\.\d+)\b/)?.[1]
  if (!version) throw new Error('Expected OpenCode V2.')
  const scan = await scanVault(await createStarterVault(root, path('starter-vault')))
  const store = new ProfileMemory(join(root, 'Example profile'))
  const service = new ProjectBriefs(store, process.argv[3] || path('integrations/talisman-briefs.mjs'), () => {})
  const project = 'Lantern Bay'
  const parts = briefSections(scan.snapshot, project)
  const shared = await service.change(scan, {
    kind: 'export', project, sections: parts.map(part => part.path), markdown: renderBrief(project, parts),
  }, async () => true)
  await writeFile(join(cwd, 'opencode.jsonc'), shared.configuration, { mode: 0o600, flag: 'wx' })
  const sources = JSON.parse((await run(cli, ['debug', 'config', '--standalone'], options)).stdout)
  if (!sources.some(source => source.path === join(cwd, 'opencode.jsonc') && source.info?.mcp?.servers?.talisman)) {
    throw new Error('OpenCode did not load the fixture configuration.')
  }
  env.OPENCODE_PASSWORD = randomUUID()
  // A one-shot `mcp list --standalone` can exit before a cold location has
  // discovered its tools. Keep the same private server for the startup check.
  const server = spawn(cli, ['serve', '--stdio', '--hostname', '127.0.0.1', '--port', '0'], { cwd, env, timeout: 45_000 })
  const finished = once(server, 'close')
  server.stderr.resume()
  try {
    const lines = createInterface({ input: server.stdout })
    const line = await Promise.race([once(lines, 'line').then(([line]) => line), finished.then(() => '')])
    const { url } = JSON.parse(line)
    if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url)) throw new Error('Expected a private loopback server.')
    const deadline = Date.now() + 15_000
    let result
    do {
      const { stdout, stderr } = await run(cli, ['mcp', 'list', '--server', url], options)
      result = stripVTControlCharacters(`${stdout}\n${stderr}`)
    } while (/No MCP servers configured|\btalisman\s+pending\b/i.test(result) && Date.now() < deadline)
    if (!/\btalisman\s+connected\b/i.test(result)) throw new Error('OpenCode did not connect to the Talisman fixture.')
  } finally {
    server.stdin.end()
    server.kill()
    await finished
  }
  await store.revoke(scan.snapshot.vaultId, shared.briefs[0].id)
  console.log(`OpenCode ${version} connected to the generated local server in a disposable profile. Fixture revoked.`)
} finally {
  await rm(root, { recursive: true, force: true })
}
