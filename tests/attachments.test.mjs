import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { readAttachment } from '../dist/main/electron/attachments.js'

const source = '00 Human/Notes/Study #1 50%.md'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC', 'base64')
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ/AB//Z', 'base64')
const webp = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=', 'base64')
const lossless = Buffer.from('UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAcQEf0PRET/Aw==', 'base64')

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'talisman-attachments-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  async function put(path, bytes = png) {
    await mkdir(join(root, dirname(path)), { recursive: true })
    await writeFile(join(root, path), bytes)
  }
  const read = (target, body = `![[${target}]]`, note = source) => readAttachment(root, note, body, target)
  const deny = (...args) => assert.rejects(read(...args), { message: 'Image unavailable. Check the original in Obsidian.' })
  return { root, put, read, deny }
}

test('only exact, locally embedded images are read; no alternate basename lookup', async t => {
  const { put, read, deny } = await fixture(t)
  await put('00 Human/Notes/One.png')
  await put('00 Human/Assets/One.jpg', jpeg)
  await put('01 Machine/Art/Lossy file.webp', webp)
  await put('01 Machine/Art/Lossless.webp', lossless)
  assert.equal(await read('One.png', 'Here: ![[One.png|350]]'), `data:image/png;base64,${png.toString('base64')}`)
  assert.equal(await read('00 Human/Assets/One.jpg'), `data:image/jpeg;base64,${jpeg.toString('base64')}`)
  assert.equal(await read('./Lossy%20file.webp', '![Study](./Lossy%20file.webp)', '01 Machine/Art/Note.md'),
    `data:image/webp;base64,${webp.toString('base64')}`)
  assert.equal(await read('01 Machine/Art/Lossless.webp', undefined, '01 Machine/Note.md'), `data:image/webp;base64,${lossless.toString('base64')}`)
  await deny('One.jpg')
  await deny('One.png', '![[./One.png]]')
  await deny('One.png', '![[One.png]]', '00 Human/Notes/Table.base')
  await deny('01 Machine/Art/Lossless.webp')
  await deny('00 Human/Assets/One.jpg', undefined, '01 Machine/Note.md')
  await deny(null, '![[One.png]]')
})

test('a plain link, comment, escaped opener, alias, code or unrelated note cannot grant access', async t => {
  const { put, deny } = await fixture(t)
  await put('00 Human/Notes/One.png')
  for (const body of ['One.png', '[[One.png]]', '[title](One.png)', '![[Other.png|One.png]]', '![One.png](Other.png)',
    '<img src="One.png">', '<span title="![[One.png]]">', '\\![[One.png]]', '\\![](One.png)', '`![[One.png]]`', '    ![[One.png]]',
    '%%\n![[One.png]]\n%%', '<!-- ![](One.png) -->', '!<!-- comment -->[[One.png]]', '```\n![[One.png]]\n```',
    '> ~~~js\n> ![](One.png)\n> ~~~', '![[One.png#detail]]']) await deny('One.png', body)
})

test('reject traversal, hidden/generated/sensitive paths, linked directories, symlinks and hard links', async t => {
  const { root, put, deny } = await fixture(t)
  await put('00 Human/Notes/One.png')
  await put('00 Human/One.png')
  for (const folder of ['.hidden', 'Saved_Passwords', 'API Keys', 'Secrets', 'Cache', 'graphify-out', 'Watch Recovery',
    'Recovery Journal', 'Backups', 'Archives', 'node_modules', 'App.asar', '%2e%2e']) {
    await put(`00 Human/Notes/${folder}/One.png`)
    await deny(`${folder}/One.png`)
  }
  await link(join(root, '00 Human/One.png'), join(root, '00 Human/Notes/Hard.png'))
  await symlink(join(root, '00 Human/Notes/One.png'), join(root, '00 Human/Notes/Soft.png'))
  await symlink(join(root, '00 Human/Notes'), join(root, '00 Human/Notes/Linked'))
  for (const target of ['Hard.png', 'Soft.png', 'Linked/One.png', '../One.png', '00 Human/Notes/../One.png',
    '00 Human//One.png', 'https://example.invalid/One.png', '//example.invalid/One.png', 'file:///One.png',
    'C:\\One.png', 'One.png?x', 'One.png#fragment', '/One.png', join(root, '00 Human/Notes/One.png')]) await deny(target)
})

test('reject oversized files, malformed containers, wrong signatures and excessive dimensions before returning bytes', async t => {
  const { put, deny } = await fixture(t)
  const hugePng = Buffer.from(png)
  hugePng.writeUInt32BE(5000, 16)
  hugePng.writeUInt32BE(5000, 20)
  const hugeJpeg = Buffer.from(jpeg)
  hugeJpeg.writeUInt16BE(8193, jpeg.indexOf(Buffer.from([0xff, 0xc0])) + 5)
  const hugeWebp = Buffer.from(webp)
  hugeWebp.writeUInt16LE(8193, 26)
  const hugeLossless = Buffer.from(lossless)
  hugeLossless.writeUInt32LE(8192, 21)
  const animated = Buffer.from(png)
  animated.write('acTL', 37)
  const oversized = Buffer.alloc(4 * 1024 * 1024 + 1)
  png.copy(oversized)
  for (const [name, bytes] of [['bad.png', '<svg/>'], ['bad.png', png.subarray(0, 24)], ['bad.jpg', jpeg.subarray(0, 10)],
    ['bad.webp', webp.subarray(0, 20)], ['bad.webp', png], ['bad.png', jpeg], ['bad.svg', png],
    ['bad.png', hugePng], ['bad.jpeg', hugeJpeg], ['bad.webp', hugeWebp], ['bad.webp', hugeLossless],
    ['bad.png', animated], ['bad.png', oversized]]) {
    await put(`00 Human/Notes/${name}`, bytes)
    await deny(name)
  }
})
