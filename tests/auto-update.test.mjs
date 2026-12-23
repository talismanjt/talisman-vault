import assert from 'node:assert/strict'
import test from 'node:test'
import { autoUpdateInterval, shouldCheck, updatePreference } from '../dist/main/electron/auto-update.js'
import { autoUpdatePreferences } from '../dist/main/shared/contracts.js'

test('public checks need no repository, respect Off and are due daily after success', () => {
  const now = 1_000_000_000
  for (const lastCheckedAt of [0, now + 10, NaN, now - autoUpdateInterval]) {
    assert.equal(shouldCheck({ preference: 'off', lastCheckedAt, now }), false)
    assert.equal(shouldCheck({ preference: 'check', lastCheckedAt, now }), true)
  }
  assert.equal(shouldCheck({ preference: 'check', lastCheckedAt: now - autoUpdateInterval + 1, now }), false)
  assert.equal(shouldCheck({ preference: 'check', lastCheckedAt: 0, now: 1 }), true)
})

test('the old installation setting becomes check only and Off is preserved', () => {
  assert.deepEqual(autoUpdatePreferences, ['off', 'check'])
  assert.equal(updatePreference('off'), 'off')
  for (const value of [undefined, 'install', 'check', 'other', null]) {
    assert.equal(updatePreference(value), 'check')
  }
})
