import { attachmentPath, attachmentTargets } from '../src/components/library/attachment-targets.js'
import { readBoundedFile } from './inventory.js'

const maxBytes = 4 * 1024 * 1024
const unavailable = () => new Error('Image unavailable. Check the original in Obsidian.')

function checkSize(width: number, height: number) {
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16_000_000) throw unavailable()
}

// Inspect static image headers only. Decoding remains in the sandboxed browser.
function checkPng(bytes: Buffer) {
  if (!bytes.subarray(0, 16).equals(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))) throw unavailable()
  checkSize(bytes.readUInt32BE(16), bytes.readUInt32BE(20))
  let data = false
  for (let at = 33; at + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    at += 12 + length
    if (type === 'IHDR' || type === 'acTL' || type === 'fcTL' || type === 'fdAT') throw unavailable()
    if (type === 'IDAT' && length) data = true
    if (type === 'IEND' && !length && data && at === bytes.length) return
  }
  throw unavailable()
}

function checkJpeg(bytes: Buffer) {
  if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) throw unavailable()
  let frame = false
  for (let at = 2; at + 4 <= bytes.length;) {
    if (bytes[at++] !== 0xff) throw unavailable()
    while (bytes[at] === 0xff) at++
    const marker = bytes[at++]
    const length = bytes.readUInt16BE(at)
    if (length < 2 || at + length > bytes.length - 2) throw unavailable()
    if (marker === 0xda && frame && length >= 8 && at + length < bytes.length - 2) return // start of scan
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (frame || length < 11 || bytes[at + 2] !== 8 || length !== 8 + 3 * bytes[at + 7]) throw unavailable()
      checkSize(bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 3))
      frame = true
    } else if (marker !== 0xc4 && marker !== 0xdb && marker !== 0xdd && marker !== 0xfe &&
      !(marker >= 0xe0 && marker <= 0xef)) throw unavailable()
    at += length
  }
  throw unavailable()
}

function checkWebp(bytes: Buffer) {
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.readUInt32LE(4) !== bytes.length - 8 ||
      bytes.toString('latin1', 8, 12) !== 'WEBP') throw unavailable()
  let frame = false
  for (let at = 12; at < bytes.length;) {
    const type = bytes.toString('latin1', at, at + 4)
    const size = bytes.readUInt32LE(at + 4)
    const start = at + 8
    at = start + size + (size % 2)
    if (at > bytes.length || type === 'ANIM' || type === 'ANMF') throw unavailable()
    if (type === 'VP8X') {
      if (start !== 20 || size !== 10 || bytes[start] & 2) throw unavailable()
      checkSize(1 + bytes.readUIntLE(start + 4, 3), 1 + bytes.readUIntLE(start + 7, 3))
    } else if (type === 'VP8 ') {
      if (frame || size < 10 || bytes[start] & 1 || bytes.readUIntBE(start + 3, 3) !== 0x9d012a) throw unavailable()
      checkSize(bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff)
      frame = true
    } else if (type === 'VP8L') {
      if (frame || size < 5 || bytes[start] !== 0x2f) throw unavailable()
      const dimensions = bytes.readUInt32LE(start + 1)
      checkSize(1 + (dimensions & 0x3fff), 1 + ((dimensions >>> 14) & 0x3fff))
      frame = true
    }
  }
  if (!frame) throw unavailable()
}

/** The caller supplies the current canonical root and indexed note, never renderer-supplied prose. */
export async function readAttachment(root: string, sourcePath: string, sourceBody: string, target: string): Promise<string> {
  try {
    const path = attachmentPath(sourcePath, target)
    if (!path || !attachmentTargets(sourceBody).has(target)) throw unavailable()
    // Inventory checks realpath, single-link regular file, O_NOFOLLOW and stable identity before/after the read.
    const bytes = await readBoundedFile(root, path, maxBytes)
    const type = /\.png$/i.test(path) ? 'png' : /\.webp$/i.test(path) ? 'webp' : 'jpeg'
    if (type === 'png') checkPng(bytes)
    else if (type === 'webp') checkWebp(bytes)
    else checkJpeg(bytes)
    return `data:image/${type};base64,${bytes.toString('base64')}`
  } catch {
    throw unavailable()
  }
}
