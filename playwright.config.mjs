import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.desktop.spec.mjs',
  workers: 1,
  timeout: 30_000,
})
