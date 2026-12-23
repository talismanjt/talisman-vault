import { wallpapers, type AppearancePreferences, type MaterialState } from './contracts.js'

export const defaultAppearance: AppearancePreferences = {
  layout: 'sidebar', surface: 'desktop', opacity: 84, theme: 'system', motion: 'system',
  wallpaper: 'emerald', tint: 20, intensity: 80, saturation: 100, depth: 45, blur: 16, lowPower: false,
}

export function normalizeAppearance(input: unknown): AppearancePreferences {
  const data = input && typeof input === 'object' ? input as Record<string, unknown> : {}
  function scale(key: 'opacity' | 'tint' | 'intensity' | 'saturation' | 'depth' | 'blur', min = 0, max = 100) {
    const value = data[key]
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.round(Math.max(min, Math.min(max, value))) : defaultAppearance[key]
  }
  const { surface, motion, wallpaper } = data
  return {
    layout: data.layout === 'island' ? 'island' : 'sidebar',
    theme: data.theme === 'dark' || data.theme === 'light' ? data.theme : 'system',
    surface: surface === 'solid' || surface === 'illustrated' || surface === 'layered' ? surface : 'desktop',
    motion: motion === 'reduced' ? 'off' : motion === 'full' ? 'balanced'
      : motion === 'cinematic' || motion === 'minimal' || motion === 'balanced' || motion === 'off' ? motion : 'system',
    wallpaper: typeof wallpaper === 'string' && (wallpaper === 'custom' || Object.hasOwn(wallpapers, wallpaper))
      ? wallpaper as AppearancePreferences['wallpaper'] : 'emerald',
    opacity: scale('opacity', 65), tint: scale('tint'), intensity: scale('intensity'),
    saturation: scale('saturation', 0, 160), depth: scale('depth'), blur: scale('blur', 0, 32),
    lowPower: data.lowPower === true,
  }
}

export function effectiveAppearance(prefs: AppearancePreferences, state: MaterialState, reducedMotion: boolean) {
  const native = prefs.surface === 'desktop' || prefs.surface === 'layered'
  const surface = state.reduceTransparency || (native && !state.desktop && prefs.surface === 'desktop')
    ? 'solid' : native && !state.desktop ? 'illustrated' : prefs.surface
  const economy = prefs.lowPower || state.onBattery
  const motion = reducedMotion || prefs.motion === 'off' ? 'off'
    : economy ? 'minimal' : prefs.motion === 'system' ? 'balanced' : prefs.motion
  return { surface, motion, economy }
}
