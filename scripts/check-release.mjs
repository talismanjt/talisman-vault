import { readFile } from 'node:fs/promises'

// Every update gets a version: the manifest version must have its own bundled release note.
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const version = manifest.version
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version)) {
  console.error('package.json has no valid version.')
  process.exit(1)
}
try {
  const notes = await readFile(new URL(`../docs/releases/v${version}.md`, import.meta.url), 'utf8')
  if (!notes.trim()) throw new Error('empty')
} catch {
  console.error(`Missing release notes: docs/releases/v${version}.md`)
  process.exit(1)
}
console.log(`v${version} has bundled release notes.`)
