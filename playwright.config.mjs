import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.desktop.spec.mjs',
  globalSetup: './tests/desktop-setup.mjs',
  reporter: 'list',
  workers: 1,
  timeout: 30_000,
})
