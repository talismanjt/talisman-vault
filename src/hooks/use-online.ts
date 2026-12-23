import { useSyncExternalStore } from 'react'

function subscribe(change: () => void) {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  return () => {
    window.removeEventListener('online', change)
    window.removeEventListener('offline', change)
  }
}

/** Tracks connectivity so remote decoration can be skipped; content never depends on it. */
export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => false)
}
