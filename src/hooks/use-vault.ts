import { useEffect, useRef, useState } from 'react'
import type { VaultSnapshot } from '../../shared/contracts.js'

type Operation = 'snapshot' | 'chooseVault' | 'refresh'
const errors: Record<Operation, string> = {
  snapshot: 'Could not read the saved vault. Try choosing a vault folder.',
  chooseVault: 'Could not open that vault. Check that the folder is available and try again.',
  refresh: 'Could not refresh the vault. The last successful snapshot is still visible.',
}

export function useVault() {
  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null)
  const [operation, setOperation] = useState<Operation | null>('snapshot')
  const [error, setError] = useState<string | null>(null)
  const active = useRef<Operation | null>('snapshot')

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        const snapshot = await window.vault.snapshot()
        if (!ignore) setSnapshot(snapshot)
      } catch {
        if (!ignore) setError(errors.snapshot)
      } finally {
        if (!ignore) {
          active.current = null
          setOperation(null)
        }
      }
    }
    void load()
    return () => { ignore = true }
  }, [])

  async function load(operation: Exclude<Operation, 'snapshot'>) {
    if (active.current) return
    active.current = operation
    setOperation(operation)
    setError(null)
    try {
      const next = operation === 'chooseVault'
        ? await window.vault.chooseVault()
        : await window.vault.refresh()
      if (next || operation === 'refresh') setSnapshot(next)
      return next
    } catch {
      setError(errors[operation])
    } finally {
      active.current = null
      setOperation(null)
    }
  }

  async function openNote(path: string) {
    setError(null)
    try {
      await window.vault.openNote(path)
    } catch {
      setError('Could not open the source note. Check that Obsidian and this vault are available.')
    }
  }

  return { snapshot, operation, error, load, openNote }
}
