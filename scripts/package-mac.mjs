import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin') throw new Error('Run this release script on macOS.')

const repo = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
const stage = await mkdtemp(join(tmpdir(), 'talisman-release-'))

try {
  const iconset = join(stage, 'VaultKeeper.iconset')
  const appIcon = join(stage, 'VaultKeeper.icns')
  const artwork = join(stage, 'vault-keeper.png')
  const logo = join(repo, 'src', 'assets', 'vault-keeper.svg')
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
  await mkdir(join(source, 'node_modules'), { recursive: true })
  await cp(join(repo, 'dist'), join(source, 'dist'), { recursive: true })
  // Vite bundles the renderer dependencies. Only YAML is loaded at runtime by main.
  await cp(await realpath(join(repo, 'node_modules', 'yaml')), join(source, 'node_modules', 'yaml'), { recursive: true })
  await writeFile(join(source, 'package.json'), JSON.stringify({
    name: manifest.name,
    productName: manifest.productName,
    version: manifest.version,
    type: manifest.type,
    main: manifest.main,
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
