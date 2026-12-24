import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = path => readFile(root + path, 'utf8')
const { version } = JSON.parse(await read('package.json'))
const stable = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/
assert(typeof version === 'string' && stable.test(version), 'Expected a stable major.minor.patch version')
const releases = (await readdir(root + 'docs/releases')).filter(name => name.endsWith('.md'))
assert(releases.includes(`v${version}.md`), `Missing release notes for ${version}`)
const files = [
  'README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'SECURITY.md', 'DESIGN.md', 'AGENTS.md',
  'docs/Help.md', 'docs/Tour.md', 'docs/Publishing.md', 'docs/Development.md', 'docs/Architecture.md', 'docs/Starter.md', 'docs/OpenCode.md',
  ...releases.map(name => `docs/releases/${name}`),
]
const docs = new Map(await Promise.all(files.map(async file => [file, (await read(file)).replaceAll('\r\n', '\n')])))
for (const name of releases) {
  const v = name.slice(1, -3)
  const body = docs.get(`docs/releases/${name}`).trim()
  assert(name.startsWith('v') && stable.test(v) && body.startsWith(`# Talisman Vault ${v}\n`), `Invalid release heading: ${name}`)
  assert(docs.get('CHANGELOG.md').includes(`[${v}](docs/releases/${name})`), `Missing changelog entry: ${name}`)
  assert(v.localeCompare(version, 'en', { numeric: true }) <= 0, `Release ${v} is newer than package.json`)
}

// These documents use simple, unique headings and inline links. Check them
// locally so building the published tag never depends on GitHub availability.
const slug = title => title.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-')
const [, contents, ...topics] = docs.get('docs/Help.md').split(/^## /m)
assert(contents?.startsWith('Contents\n') && topics.length, 'Missing help contents or topics')
const titles = topics.map(topic => topic.split('\n')[0])
assert.equal(new Set(titles.map(slug)).size, titles.length, 'Duplicate help anchor')
assert.deepEqual(contents.trim().split('\n').slice(1).filter(Boolean),
  titles.map(title => `- [${title}](#${slug(title)})`), 'Help contents must match the topic headings in order')
for (const [file, body] of docs) {
  assert(body.trim(), `Empty document: ${file}`)
  const links = [...body.matchAll(/(!?)\[([^\]\n]*)\]\(([^)\n]+)\)/g)]
  // GitHub supports centered HTML badges and a sized mark in the README.
  for (const [tag, element, target] of body.matchAll(/<(img|a)\s+[^>]*?(?:src|href)="([^"]+)"[^>]*>/g)) {
    links.push([tag, element === 'img', tag.match(/alt="([^"]+)"/)?.[1] ?? '', target])
  }
  for (const [, image, label, target] of links) {
    if (image) assert(label.trim() && !target.includes(':'), `Use local images with alt text: ${file}`)
    if (target.startsWith('https://')) continue
    const [path, fragment] = decodeURIComponent(target).split('#')
    const dest = path ? posix.join(posix.dirname(file), path) : file
    const message = `${file}: broken local link ${target}`
    assert(!path.startsWith('/') && !dest.startsWith('../') && !path.includes(':'), message)
    const info = await stat(root + dest).catch(() => undefined)
    assert(info?.isFile() && info.size, message)
    if (dest === 'docs/marketing/social.png' || dest === 'docs/marketing/feature.png') {
      const png = await readFile(root + dest)
      const social = dest.endsWith('/social.png')
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], social ? [1280, 640] : [1600, 900], dest)
      if (social) assert(info.size < 1_000_000, 'Social preview must be smaller than 1 MB')
    }
    if (fragment) {
      const headings = [...(docs.get(dest) ?? '').matchAll(/^#{1,6} (.+)$/gm)]
      assert(headings.some(([, title]) => slug(title) === fragment), message)
    }
  }
}
console.log(`v${version}: ${releases.length} release notes, ${topics.length} guide topics and local links verified.`)
