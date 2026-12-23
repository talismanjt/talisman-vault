import assert from 'node:assert/strict'
import test from 'node:test'
import { autoUpdateInterval, shouldCheck, updatePreference } from '../dist/main/electron/auto-update.js'
import { autoUpdatePreferences } from '../dist/main/shared/contracts.js'

test('a check needs a repository, an enabled preference and a day since the last check', () => {
  const now = 1_000_000_000
  assert.equal(shouldCheck({ preference: 'off', hasRepository: true, lastCheckedAt: 0, now }), false)
  assert.equal(shouldCheck({ preference: 'check', hasRepository: false, lastCheckedAt: 0, now }), false)
  assert.equal(shouldCheck({ preference: 'check', hasRepository: true, lastCheckedAt: now - 1000, now }), false)
  assert.equal(shouldCheck({ preference: 'check', hasRepository: true, lastCheckedAt: now - autoUpdateInterval, now }), true)
})

test('the old installation setting becomes check only and Off is preserved', () => {
  assert.deepEqual(autoUpdatePreferences, ['off', 'check'])
  assert.equal(updatePreference('off'), 'off')
  for (const value of [undefined, 'install', 'check', 'other', null]) {
    assert.equal(updatePreference(value), 'check')
  }
})
