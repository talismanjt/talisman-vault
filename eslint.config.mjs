import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/**', 'release/**', 'graphify-out/**', 'test-results/**', 'playwright-report/**'] },
  {
    files: ['**/*.{ts,tsx,cts}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
  },
)
