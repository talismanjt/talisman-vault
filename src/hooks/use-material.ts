import { createContext, useEffect, useState, useSyncExternalStore } from 'react'
import type { AppearancePreferences, MaterialState } from '../../shared/contracts'
import { effectiveAppearance } from '../../shared/appearance'

const initial: MaterialState = { desktop: false, reduceTransparency: true, onBattery: false }
export const customKey = 'talisman-custom-wallpaper'
export const MaterialContext = createContext({
  ...initial, surface: 'solid' as AppearancePreferences['surface'], dark: false, picture: '', missing: false,
})

function useMedia(query: string) {
  return useSyncExternalStore(listener => {
    const mq = window.matchMedia(query)
    mq.addEventListener('change', listener)
    return () => mq.removeEventListener('change', listener)
  }, () => window.matchMedia(query).matches)
}

function customImage() {
  try {
    const image = localStorage.getItem(customKey)
    return image && image.length < 2_000_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image) ? image : ''
  } catch { return '' }
}

export function useMaterial(prefs: AppearancePreferences) {
  const [state, setState] = useState(initial)
  const [failed, setFailed] = useState('')
  const darkMode = useMedia('(prefers-color-scheme: dark)')
  const reduce = useMedia('(prefers-reduced-transparency: reduce)')
  const lessMotion = useMedia('(prefers-reduced-motion: reduce)')
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && darkMode)
  const wantsNative = !reduce && (prefs.surface === 'desktop' || prefs.surface === 'layered')
  useEffect(() => {
    let active = true
    const update = (value: MaterialState) => { if (active) setState(value) }
    const unsubscribe = window.vault.onMaterialChange(update)
    void window.vault.setDesktopGlass(wantsNative).then(update, () => update(initial))
    return () => { active = false; unsubscribe() }
  }, [wantsNative])
  const current = { ...state, reduceTransparency: state.reduceTransparency || reduce }
  const effective = effectiveAppearance(prefs, current, lessMotion)
  const custom = useSyncExternalStore(listener => {
    window.addEventListener('wallpaper-change', listener)
    return () => window.removeEventListener('wallpaper-change', listener)
  }, () => prefs.wallpaper === 'custom' ? customImage() : '')
  const fallback = `./wallpapers/emerald-${dark ? 'dark' : 'light'}.jpg`
  const requested = prefs.wallpaper === 'custom' ? custom : `./wallpapers/${prefs.wallpaper}-${dark ? 'dark' : 'light'}.jpg`
  const missing = !requested || failed === requested
  return { ...current, ...effective, dark, picture: missing ? fallback : requested, missing, onError: () => setFailed(requested) }
}
