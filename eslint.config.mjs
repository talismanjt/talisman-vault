import js from '@eslint/js'
import { relative, resolve, dirname } from 'node:path'
import tseslint from 'typescript-eslint'

const renderer = resolve(import.meta.dirname, 'src')
const controls = new Set(['input', 'select', 'textarea', 'button', 'dialog'])
const roles = new Set(['button', 'checkbox', 'switch', 'radio', 'combobox', 'tab', 'slider', 'textbox', 'listbox'])

const boundaries = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const file = relative(renderer, context.filename)
    const ui = file.startsWith('components/ui/')
    const report = (node, message) => context.report({ node, message })
    function checkImport({ source }) {
      const spec = source?.value
      if (typeof spec !== 'string') return
      if (!ui && /^(radix-ui|@radix-ui)(\/|$)/.test(spec)) {
        report(source, 'Import the local shadcn/ui component instead of Radix.')
      }
      const target = spec.startsWith('@/') ? resolve(renderer, spec.slice(2)) : resolve(dirname(context.filename), spec)
      const [folder, feature, ...rest] = relative(renderer, target).split('/')
      if (folder === 'modules' && feature && rest.length && !file.startsWith(`modules/${feature}/`)) {
        report(source, `Use the public @/modules/${feature} entry.`)
      }
    }
    return {
      ImportDeclaration: checkImport,
      ExportNamedDeclaration: checkImport,
      ExportAllDeclaration: checkImport,
      ImportExpression: checkImport,
      JSXOpeningElement(node) {
        const tag = node.name.name
        if (ui || typeof tag !== 'string' || !/^[a-z]/.test(tag)) return
        const value = name => node.attributes.find(attr => attr.name?.name === name)?.value?.value
        // The operating system supplies wallpaper selection and native slider behavior.
        if (file === 'modules/settings/appearance.tsx' && tag === 'input' && ['range', 'file'].includes(value('type'))) return
        if (controls.has(tag) || roles.has(value('role'))) {
          report(node, 'Use a shared control or document and test a native exception.')
        }
      },
    }
  },
}

export default tseslint.config(
  { ignores: ['dist/**', 'release/**', 'graphify-out/**', 'test-results/**', 'playwright-report/**'] },
  {
    files: ['**/*.{ts,tsx,cts}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { vault: { rules: { boundaries } } },
    rules: { 'vault/boundaries': 'error' },
  },
)
