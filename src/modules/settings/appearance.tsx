import { Checkbox, Radio } from '@/components/ui/choice'
import { useContext, useRef, useState } from 'react'
import { defaultAppearance } from '../../../shared/appearance'
import { wallpapers } from '../../../shared/contracts'
import { MaterialContext, customKey } from '@/hooks/use-material'
import type { Preferences } from '@/hooks/use-preferences'
import { Button } from '@/components/ui/button'
import talisman from '@/assets/talisman.svg'
import './appearance.css'

// Store a reduced JPEG only. Never keep the path, original bytes or EXIF.
async function localPicture(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP no larger than 12 MiB.')
  }
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1920 / image.width, 1440 / image.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error()
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', .8)
    if (data.length >= 2_000_000 || !data.startsWith('data:image/jpeg;base64,')) throw new Error()
    return data
  } finally { image.close() }
}

const materials = { desktop: 'Desktop Glass', illustrated: 'Illustrated Glass', layered: 'Layered Glass', solid: 'Solid' }

export default function Appearance({ preferences: prefs, onChange }: {
  preferences: Preferences
  onChange: (value: Preferences) => void
}) {
  const state = useContext(MaterialContext)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const illustrated = state.surface === 'illustrated' || state.surface === 'layered'
  const glass = state.surface !== 'solid'
  const selected = prefs.wallpaper === 'custom' ? 'Local image' : wallpapers[prefs.wallpaper]
  function choices<K extends 'theme' | 'layout' | 'surface' | 'motion'>(key: K, title: string, options: Record<Preferences[K], string>) {
    return <fieldset className="settings-choice"><legend>{title}</legend><div>
      {Object.entries(options).map(([value, label]) => <label key={value}>
        <Radio name={key} checked={prefs[key] === value} onChange={() => onChange({ ...prefs, [key]: value })} />
        <span>{String(label)}</span>
      </label>)}
    </div></fieldset>
  }
  function slider(key: 'tint' | 'opacity' | 'blur' | 'intensity' | 'saturation' | 'depth', label: string, max = 100, disabled = !glass) {
    const unit = key === 'blur' ? 'px' : '%'
    return <label className="settings-range"><span>{label}</span>
      <input type="range" aria-label={label} min={key === 'opacity' ? 65 : 0} max={max} value={prefs[key]}
        disabled={disabled} aria-valuetext={`${prefs[key]}${unit}`}
        onChange={event => onChange({ ...prefs, [key]: event.currentTarget.valueAsNumber })} />
      <output>{prefs[key]}{unit}</output>
    </label>
  }
  async function chooseLocal(file: File) {
    setNotice('')
    setBusy(true)
    try {
      const picture = await localPicture(file)
      if (!input.current?.isConnected) return
      localStorage.setItem(customKey, picture)
      window.dispatchEvent(new Event('wallpaper-change'))
      onChange({ ...prefs, wallpaper: 'custom', surface: prefs.surface === 'layered' ? 'layered' : 'illustrated' })
      setNotice('Saved a smaller copy in this app profile.')
    } catch {
      setNotice('Could not save this image. Try a smaller JPEG, PNG or WebP under 12 MiB.')
    } finally { setBusy(false) }
  }
  return <section className="settings-panel appearance-panel">
    <div className="appearance-heading">
      <h2>Appearance</h2>
      <Button variant="outline" disabled={busy} onClick={() => {
        onChange({ ...prefs, ...defaultAppearance })
        setNotice('Appearance reset. Other settings are unchanged.')
      }}>Reset appearance</Button>
    </div>
    <fieldset className="appearance-controls" disabled={busy}>
      <legend className="sr-only">Live appearance settings</legend>
      {choices('theme', 'Theme', { system: 'System', light: 'Light', dark: 'Dark' })}
      {choices('layout', 'Navigation', { sidebar: 'Sidebar', island: 'Floating island' })}
      {choices('surface', 'Surface', materials)}
      <div className="appearance-preview">
        {illustrated && <img className="appearance-scene" alt="" src={state.picture} />}
        <div><img src={talisman} width="44" height="44" alt="" />
          <span><strong>{materials[state.surface]}</strong>
          <small>{illustrated ? state.missing ? 'Emerald Peaks · fallback' : selected : 'Keystone'} · {state.dark ? 'Dark' : 'Light'}</small></span>
        </div>
      </div>
      <p role="status" className="muted">
        {state.reduceTransparency ? 'Transparency is disabled by the system or unavailable. Solid is active.'
          : state.surface !== prefs.surface ? 'Desktop blur is unavailable here. Showing the fallback above.'
          : state.desktop ? 'Desktop Glass can reveal colors from windows behind this one. Choose Solid for privacy.'
          : 'Changes apply immediately on this Mac.'}
      </p>
      <fieldset className="settings-choice"><legend>Wallpaper</legend>
        <div className="art-choices">
          {(Object.keys(wallpapers) as (keyof typeof wallpapers)[]).map(id =>
            <label key={id}>
              <img loading="lazy" src={`./wallpapers/${id}-${state.dark ? 'dark' : 'light'}.jpg`} alt="" />
              <span><Radio name="wallpaper" checked={prefs.wallpaper === id}
                onChange={() => onChange({ ...prefs, wallpaper: id, surface: prefs.surface === 'layered' ? 'layered' : 'illustrated' })} />
                {wallpapers[id]}</span>
            </label>)}
        </div>
      </fieldset>
      <div className="settings-actions">
        <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void chooseLocal(file)
        }} />
        <Button variant="outline" onClick={() => input.current?.click()}>Choose local image</Button>
        <Button variant="ghost" onClick={() => {
          try {
            localStorage.removeItem(customKey)
            window.dispatchEvent(new Event('wallpaper-change'))
            if (prefs.wallpaper === 'custom') onChange({ ...prefs, wallpaper: 'emerald' })
            setNotice('Local wallpaper copy removed. Your original is unchanged.')
          } catch { setNotice('Could not remove the copy from this app profile.') }
        }}>Remove local copy</Button>
      </div>
      <small>Choosing an image enables artwork. A resized copy of your local image stays in this app profile until you remove it.</small>
      <span role="status">{busy ? 'Preparing image…' : notice}</span>
      <div className="appearance-sliders">
        {slider('opacity', 'Panel opacity')}
        {slider('tint', 'Olive tint')}
        {slider('intensity', 'Artwork intensity', 100, !illustrated)}
        {slider('saturation', 'Saturation', 160)}
        {slider('depth', 'Depth')}
        {slider('blur', 'Navigation blur', 32, !glass || prefs.lowPower || state.onBattery)}
      </div>
      {choices('motion', 'Motion', { system: 'Follow system', cinematic: 'Cinematic', balanced: 'Balanced', minimal: 'Minimal', off: 'Off' })}
      <label className="settings-toggle"><span><strong>Low power</strong>
        <small>Limit motion and disable navigation blur. Also active on battery. System Reduce Motion always takes priority.</small></span>
        <Checkbox role="switch" aria-label="Low power" checked={prefs.lowPower}
          onChange={event => onChange({ ...prefs, lowPower: event.currentTarget.checked })} /></label>
    </fieldset>
  </section>
}
