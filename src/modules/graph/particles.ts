import type { Point } from './map-layout'

// The legend and Canvas share the same ordered group colors, including system appearance.
const palettes = {
  Human: {
    light: ['#00765b', '#6940b6', '#285db8', '#006b86', '#975300', '#8d4277', '#41703f', '#6253ab'],
    dark: ['#54dca7', '#b29afe', '#73a6ff', '#62bed7', '#f3b34e', '#ed91cf', '#a2cf71', '#989dff'],
  },
  Machine: {
    light: ['#165bab', '#006e78', '#965000', '#4a50b7', '#9d5600', '#006f60', '#6d4891', '#425c82'],
    dark: ['#64adff', '#42d6d7', '#e1a14a', '#919fff', '#ffc560', '#5dd2ae', '#bc93ed', '#9cbbee'],
  },
}

export function palette(machine: boolean) {
  return machine ? palettes.Machine : palettes.Human
}

export function mapColors(canvas: HTMLCanvasElement, machine: boolean) {
  const scheme = getComputedStyle(canvas).colorScheme
  const dark = scheme === 'dark' || (scheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  return { colors: palette(machine)[dark ? 'dark' : 'light'], neutral: dark ? '#a0afbf' : '#536475' }
}

// Decorative square texture is independent of notes, hit testing and path traversal.
export function texture(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, count: number, zoom: number) {
  if (zoom > 2.5 || count < 2) return
  const size = Math.max(1.3, Math.min(4, radius / 95))
  const total = Math.min(1100, count * 3, Math.floor(radius ** 2 / 62))
  ctx.globalAlpha = Math.min(.067, .035 * (2.5 - zoom))
  ctx.lineWidth = size * .36
  ctx.beginPath()
  for (let i = 0; i < total; i++) {
    const r = Math.sqrt((i + .5) / total) * radius * 1.09
    const angle = i * 2.39996323
    ctx.rect(x + r * Math.cos(angle), y + r * Math.sin(angle), size, size)
  }
  ctx.stroke()
  ctx.globalAlpha = 1
}

export function ring(ctx: CanvasRenderingContext2D, dot: Point & { radius: number },
  color: string, rim: string, surface: string, linked: boolean, highlighted: boolean, selected: boolean) {
  const { x, y, radius } = dot
  function circle(r: number) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
  }
  if (radius >= 2.5) {
    circle(radius * 1.52)
    ctx.fillStyle = color + '27'
    ctx.fill()
  }
  circle(radius)
  ctx.fillStyle = surface
  ctx.fill()
  ctx.strokeStyle = linked ? rim : color
  ctx.lineWidth = Math.max(linked ? .85 : 1.3, radius * .22)
  ctx.stroke()
  if (linked) {
    circle(radius * .7)
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(.9, radius * (highlighted || ctx.globalAlpha > .83 ? .44 : .28))
    ctx.stroke()
  }
  if (highlighted) {
    circle(radius + 2.7)
    ctx.strokeStyle = color
    ctx.lineWidth = 1.6
    ctx.stroke()
  }
  if (selected) {
    circle(radius * .38)
    ctx.fillStyle = color
    ctx.fill()
  }
}
