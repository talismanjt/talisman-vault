import { createRequire } from 'node:module'
import { rm } from 'node:fs/promises'

// Electron normally treats app.asar as a virtual directory. Cleanup must remove
// the archive as one ordinary file, including after failed verification.
const nativeRemove: typeof rm = process.versions.electron
  ? createRequire(import.meta.url)('original-fs').promises.rm
  : rm

export function removeStaging(path: string) {
  return nativeRemove(path, { recursive: true, force: true, maxRetries: 3 })
}
