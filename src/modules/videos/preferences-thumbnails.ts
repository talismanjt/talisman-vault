export const thumbnailLimit = 24
export type ThumbnailMode = 'hidden' | 'online' | 'cached'
const modeKey = 'talisman-vault.video-thumbnails'

// Today and Videos share this privacy setting. Only the setting persists, never image bytes.
function readMode(): ThumbnailMode {
  try {
    const mode = window.localStorage.getItem(modeKey)
    if (mode === null || mode === 'online') return 'online'
    return mode === 'cached' ? 'cached' : 'hidden'
  } catch {
    return 'hidden'
  }
}

function draw(target: HTMLCanvasElement, source: CanvasImageSource) {
  const context = target.getContext('2d')
  if (!context) return false
  context.drawImage(source, 0, 0, 320, 180)
  return true
}

export function createThumbnailStore(makeCanvas = () => document.createElement('canvas')) {
  const copies = new Map<string, HTMLCanvasElement>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach(listener => listener())
  let mode = readMode()
  let unavailable = false
  let saveFailed = false

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    mode: () => mode,
    size: () => copies.size,
    unavailable: () => unavailable,
    saveFailed: () => saveFailed,
    setMode(next: ThumbnailMode) {
      mode = next
      if (mode !== 'cached') copies.clear()
      try {
        window.localStorage.setItem(modeKey, mode)
        saveFailed = false
      } catch {
        saveFailed = true
      }
      notify()
    },
    clear() {
      copies.clear()
      notify()
    },
    has: (id: string) => copies.has(id),
    // Draw only already-loaded images. Cross-origin canvases remain display-only;
    // no pixel reads, CORS changes, extra requests, or browser-cache operations.
    capture(id: string, image: HTMLImageElement) {
      if (mode !== 'cached' || unavailable || copies.has(id)) return
      try {
        const canvas = makeCanvas()
        canvas.width = 320
        canvas.height = 180
        if (!draw(canvas, image)) throw new Error()
        if (copies.size >= thumbnailLimit) copies.delete(copies.keys().next().value!)
        copies.set(id, canvas)
      } catch {
        unavailable = true
        copies.clear()
      }
      notify()
    },
    paint(id: string, target: HTMLCanvasElement) {
      const canvas = copies.get(id)
      if (!canvas) return false
      try {
        return draw(target, canvas)
      } catch {
        return false
      }
    },
  }
}
