import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { readStarterFiles } from '../dist/main/electron/starter.js'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin') throw new Error('Run this release script on macOS.')

const repo = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
const stage = await mkdtemp(join(tmpdir(), 'talisman-release-'))

async function dependencyNotices() {
  // Include every installed production dependency, even if Vite tree-shakes it.
  // Tailwind's CSS and Vite's preload helper can also be emitted by the build.
  const [tree] = JSON.parse(execFileSync('pnpm', ['list', '--prod', '--depth', 'Infinity', '--json'], { cwd: repo, encoding: 'utf8' }))
  const packages = new Set(['tailwindcss', 'vite'].map(name => join(repo, 'node_modules', name)))
  function collect(entries) {
    for (const { path, dependencies, optionalDependencies } of Object.values(entries ?? {})) {
      if (packages.has(path)) continue
      if (!path) throw new Error('An installed dependency is missing from the notice inventory.')
      packages.add(path)
      collect(dependencies)
      collect(optionalDependencies)
    }
  }
  collect(tree.dependencies)
  collect(tree.optionalDependencies)
  const notices = await Promise.all([...packages].map(async folder => {
    const { name, version } = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
    const files = (await readdir(folder, { withFileTypes: true }))
      .filter(file => file.isFile() && /^(?:licen[cs]es?|notice|copyright(?:notice)?|copying|ofl)(?:[._-].*|$)/i.test(file.name))
      .map(file => file.name).sort()
    if (!files.length) throw new Error(`No license or notice file found for ${name}@${version}.`)
    const texts = await Promise.all(files.map(async file => `${file}\n\n${await readFile(join(folder, file), 'utf8')}`))
    return `${name}@${version}\n\n${texts.join('\n\n')}`
  }))
  notices.push(`shadcn/ui (adapted component source)\n\n${await readFile(join(repo, 'docs', 'third-party', 'shadcn-ui.txt'), 'utf8')}`)
  return `Third-party licenses and notices for Talisman Vault\n\n${notices.sort().join('\n\n--------------------\n\n')}`
}

try {
  const iconset = join(stage, 'Talisman.iconset')
  const appIcon = join(stage, 'Talisman.icns')
  const artwork = join(stage, 'talisman.png')
  const logo = join(repo, 'src', 'assets', 'talisman.svg')
  await mkdir(iconset)
  execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-z', '1024', '1024', logo, '--out', artwork])
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale)
      const file = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
      execFileSync('/usr/bin/sips', ['-z', pixels, pixels, artwork, '--out', join(iconset, file)])
    }
  }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', appIcon])

  const source = join(stage, 'app')
  const licenses = join(stage, 'Licenses')
  const starter = join(stage, 'starter-vault')
  for (const [path, bytes] of await readStarterFiles(join(repo, 'starter-vault'))) {
    const output = join(starter, path)
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, bytes, { flag: 'wx' })
  }
  const helper = join(repo, 'integrations', 'talisman-briefs.mjs')
  await mkdir(licenses)
  await cp(join(repo, 'LICENSE'), join(licenses, 'LICENSE'))
  await writeFile(join(licenses, 'Dependencies.txt'), await dependencyNotices())
  await mkdir(join(source, 'node_modules'), { recursive: true })
  await cp(join(repo, 'dist'), join(source, 'dist'), { recursive: true })
  // Vite bundles the renderer dependencies. Only YAML is loaded at runtime by main.
  await cp(await realpath(join(repo, 'node_modules', 'yaml')), join(source, 'node_modules', 'yaml'), { recursive: true })
  // The packaged Copy records the source it was built from so Update can compare it.
  const sourceCommit = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
  const sourceDirty = execFileSync('/usr/bin/git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).trim().length > 0
  await writeFile(join(source, 'package.json'), JSON.stringify({
    name: manifest.name,
    productName: manifest.productName,
    version: manifest.version,
    private: manifest.private,
    license: manifest.license,
    type: manifest.type,
    main: manifest.main,
    sourceCommit,
    sourceDirty,
    dependencies: { yaml: manifest.dependencies.yaml },
  }))

  const [bundleFolder] = await packager({
    dir: source,
    name: manifest.productName,
    appVersion: manifest.version,
    appBundleId: 'com.talismantimpac.talisman-vault',
    appCategoryType: 'public.app-category.productivity',
    electronVersion: manifest.devDependencies.electron,
    icon: appIcon,
    platform: 'darwin',
    arch: process.arch,
    asar: true,
    prune: false,
    // The ZIP contains the .app only, so Packager's sibling license files
    // are not enough. Include exact copies from the runtime archive it used.
    afterExtract: [async ({ buildPath }) => {
      await cp(join(buildPath, 'LICENSE'), join(licenses, 'Electron.txt'))
      await cp(join(buildPath, 'LICENSES.chromium.html'), join(licenses, 'Chromium.html'))
    }],
    extraResource: [licenses, starter, helper],
    osxSign: {
      identity: '-',
      identityValidation: false,
      preAutoEntitlements: false,
      // Hardened runtime library validation needs a distribution identity. This is a local build.
      optionsForFile: () => ({ hardenedRuntime: false }),
    },
    out: join(repo, 'release', `v${manifest.version}`),
  })
  if (!bundleFolder) throw new Error('Release output already exists; use a new version or move the previous output.')
  const app = join(bundleFolder, `${manifest.productName}.app`)
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
  const archive = join(repo, 'release', `v${manifest.version}`, `Talisman-Vault-${manifest.version}-mac-${process.arch}.zip`)
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, archive], { stdio: 'inherit' })
  console.log(`Packaged ${app}\nArchive ${archive}`)
} finally {
  await rm(stage, { recursive: true, force: true })
}
