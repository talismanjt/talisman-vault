import { useEffect, useEffectEvent } from 'react'

/** Electron cancels the native close. Keep the draft and offer its normal
 * discard dialog; closing again is safe once the user has resolved it. */
export function useCloseGuard(enabled: boolean, onAttempt: () => void) {
  const warn = useEffectEvent((event: BeforeUnloadEvent) => {
    event.preventDefault()
    event.returnValue = true
    onAttempt()
  })
  useEffect(() => {
    if (!enabled) return
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [enabled])
}
