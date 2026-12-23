import assert from 'node:assert/strict'
import test from 'node:test'
import { autoUpdateInterval, shouldCheck, shouldInstall } from '../dist/main/electron/auto-update.js'

const clean = { dirty: false, ahead: 0 }
const release = { version: 'v2.4.0', url: 'https://github.com/talismanjt/talisman-vault/releases/tag/v2.4.0' }

test('a check needs a repository, an enabled preference and a day since the last check', () => {
  const now = 1_000_000_000
  assert.equal(shouldCheck({ preference: 'off', hasRepository: true, lastCheckedAt: 0, now }), false)
  assert.equal(shouldCheck({ preference: 'check', hasRepository: false, lastCheckedAt: 0, now }), false)
  assert.equal(shouldCheck({ preference: 'check', hasRepository: true, lastCheckedAt: now - 1000, now }), false)
  assert.equal(shouldCheck({ preference: 'check', hasRepository: true, lastCheckedAt: now - autoUpdateInterval, now }), true)
  assert.equal(shouldCheck({ preference: 'install', hasRepository: true, lastCheckedAt: 0, now }), true)
})

test('automatic install needs an explicit preference, a packaged app and a newer clean source', () => {
  const base = { preference: 'install', packaged: true, release, version: '2.3.0', status: clean }
  assert.equal(shouldInstall(base), true)
  assert.equal(shouldInstall({ ...base, preference: 'check' }), false)
  assert.equal(shouldInstall({ ...base, packaged: false }), false)
  assert.equal(shouldInstall({ ...base, release: null }), false)
  assert.equal(shouldInstall({ ...base, release: { ...release, version: 'v2.3.0' } }), false)
  assert.equal(shouldInstall({ ...base, status: { dirty: true, ahead: 0 } }), false)
  assert.equal(shouldInstall({ ...base, status: { dirty: false, ahead: 1 } }), false)
})
