// Run after reviewing the isolated screenshots. Only local assets are used.
import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

async function asset(path, mime) {
  const bytes = await readFile(new URL(`../${path}`, import.meta.url))
  return `data:${mime};base64,${bytes.toString('base64')}`
}
const font = name => asset(`node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`, 'font/woff2')
const display = await font('red-hat-display')
const text = await font('commissioner')
const mark = await asset('src/assets/talisman.svg', 'image/svg+xml')
const today = await asset('docs/screenshots/today.png', 'image/png')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const [name, width, height] of [['feature', 1600, 900], ['social', 1280, 640]]) {
    const page = await browser.newPage({ viewport: { width, height }, offline: true })
    const contours = Array.from({ length: 27 }, (_, i) =>
      `<path transform="translate(${i * 4},${i * 13})" d="M-160 590 C240 592 159 240 439 286 S616 122 874 78 S1200 -76 1490 -33"/>`).join('')
    await page.setContent(`<!doctype html><style>
      @font-face{font-family:Display;src:url(${display});font-weight:100 900}
      @font-face{font-family:Text;src:url(${text});font-weight:100 900}
      body{margin:0;background:#fff9ed;color:#15130c;display:flex;align-items:center;height:100vh;overflow:hidden}
      svg{position:absolute;width:100%;height:100%;z-index:-1}
      main{margin-left:5vw;width:32vw;letter-spacing:-.09vw;font:770 2.42vw Display}
      header{display:flex;align-items:center;gap:1vw}
      header img{width:4.8vw}
      h1{font:790 4.65vw/1.07 Display;letter-spacing:-.195vw;margin:3.4vw 0 3vw}
      span{color:#52621e}
      footer{font:520 1.54vw Text;letter-spacing:-.04vw}
      .screen{width:60vw;border-radius:1vw;box-shadow:0 .4vw .75vw #241d121f,0 1.9vw 3vw #241d1238}
    </style>
    <svg viewBox="0 0 1280 640" preserveAspectRatio="xMidYMid slice" fill="none" stroke="#52621e" stroke-opacity=".13">
      <g transform="translate(0,228)">${contours}</g><g transform="translate(0,-497)">${contours}</g>
    </svg>
    <main><header><img src="${mark}">Talisman Vault</header>
      <h1>Turn an<br>Obsidian note<br>into a plan<br><span>for the week.</span></h1>
      <footer>Local Markdown on macOS</footer>
    </main><img class="screen" src="${today}">`)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(image => image.decode()))
      if ([...document.fonts].some(font => font.status !== 'loaded')) throw new Error('Missing typography')
    })
    const png = await page.screenshot()
    if (name === 'social') assert(png.length < 1_000_000)
    await writeFile(new URL(`../docs/marketing/${name}.png`, import.meta.url), png)
    await page.close()
  }
} finally {
  await browser.close()
}
