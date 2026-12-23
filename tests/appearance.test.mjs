import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultAppearance, effectiveAppearance, normalizeAppearance } from '../dist/main/shared/appearance.js'

test('new profiles prefer Desktop Glass; saved solid and reduced motion survive migration', () => {
  assert.deepEqual(normalizeAppearance(null), defaultAppearance)
  assert.equal(defaultAppearance.surface, 'desktop')
  const saved = normalizeAppearance({ surface: 'solid', motion: 'reduced', layout: 'island', opacity: 73 })
  assert.deepEqual(saved, { ...defaultAppearance, surface: 'solid', motion: 'off', layout: 'island', opacity: 73 })
  assert.equal(normalizeAppearance({ surface: 'glass', motion: 'full' }).motion, 'balanced')
  for (const wallpaper of ['../outside', 'constructor', '__proto__', 1, {}]) {
    assert.equal(normalizeAppearance({ wallpaper }).wallpaper, 'emerald')
  }
  const clamped = normalizeAppearance({ opacity: 1, depth: Infinity, saturation: 400, blur: -2 })
  assert.deepEqual([clamped.opacity, clamped.depth, clamped.saturation, clamped.blur], [65, 45, 160, 0])
})

test('native preferences override visual effects, including on battery and unsupported platforms', () => {
  const state = { desktop: true, reduceTransparency: false, onBattery: false }
  for (const surface of ['solid', 'desktop', 'illustrated', 'layered']) {
    const prefs = { ...defaultAppearance, surface, motion: 'cinematic' }
    assert.equal(effectiveAppearance(prefs, state, false).surface, surface)
    assert.equal(effectiveAppearance(prefs, { ...state, reduceTransparency: true }, false).surface, 'solid')
    assert.equal(effectiveAppearance(prefs, { ...state, onBattery: true }, false).motion, 'minimal')
    assert.equal(effectiveAppearance(prefs, state, true).motion, 'off')
    assert.equal(effectiveAppearance({ ...prefs, motion: 'off', lowPower: true }, state, false).motion, 'off')
  }
  const unsupported = { ...state, desktop: false }
  assert.equal(effectiveAppearance(defaultAppearance, unsupported, false).surface, 'solid')
  assert.equal(effectiveAppearance({ ...defaultAppearance, surface: 'layered' }, unsupported, false).surface, 'illustrated')
})
