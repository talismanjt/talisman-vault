import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { MemoryChange, MemoryItem, MemorySource, MemoryState } from '../../../shared/memory'
import type { Workspace } from '@/lib/workspace'

const empty: MemoryItem[] = []
export type MemoryDraft = { text: string; source?: MemorySource; item?: MemoryItem; trigger: HTMLElement | null; row?: number }
export type MemoryVisit = { id?: string; review?: boolean }
export type Memory = ReturnType<typeof useMemory>

export function needsReview(item: MemoryItem, now: number) {
  return item.state === 'inbox' || (item.state === 'later' && Date.parse(item.reviewAt!) <= now)
}

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  if (message.includes('This item changed')) return 'This thought changed. Keep a copy of your text, then reload Memory to see the latest version.'
  if (message.includes('Remove a thought')) return 'Memory is full. Remove a thought before saving another.'
  if (message.includes('Refresh this source')) return 'The linked note is unavailable. Check the source or save without the link.'
  return 'Could not save to Memory. Check the app profile and free space, then try again.'
}

export function useMemory(vaultId: string | undefined, workspace: Workspace) {
  const scope = `${vaultId}:${workspace}`
  const [result, setResult] = useState<MemoryState>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<MemoryDraft>()
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(Date.now)
  const sequence = useRef(0)
  const pending = useRef(false)
  // Even before effects run, a result from a different scope cannot render.
  const current = result?.vaultId === vaultId && result?.workspace === workspace ? result : undefined
  const items = current?.items ?? empty

  const reload = useCallback(async () => {
    if (!vaultId || pending.current) return
    const id = ++sequence.current
    setProblem('')
    try {
      const next = await window.vault.readMemory(vaultId, workspace)
      if (next.vaultId !== vaultId || next.workspace !== workspace) throw new Error()
      if (sequence.current === id) setResult(next)
    } catch {
      if (sequence.current === id) setProblem('Could not read local Memory. Check the app profile, then reload.')
    }
  }, [vaultId, workspace])

  useLayoutEffect(() => {
    pending.current = false
    setBusy(false)
    setDraft(undefined)
    setNotice('')
    setResult(undefined)
    setProblem('')
    void reload()
    return () => { sequence.current++ }
  }, [reload])

  useLayoutEffect(() => {
    const refresh = () => setNow(Date.now())
    refresh()
    if (!items.some(item => item.state === 'later')) return
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [items])

  async function change(input: MemoryChange) {
    if (!vaultId || pending.current) throw new Error('Wait for the current save to finish.')
    const id = ++sequence.current
    pending.current = true
    setBusy(true)
    setNotice('')
    try {
      const next = await window.vault.changeMemory(vaultId, workspace, input)
      if (id !== sequence.current || next.vaultId !== vaultId || next.workspace !== workspace) throw new Error()
      setResult(next)
      setProblem('')
      setNotice(input.kind === 'delete' ? 'Thought deleted.' : input.kind === 'review'
        ? input.state === 'later' ? 'Back for review tomorrow.' : input.state === 'kept' ? 'Moved to Kept.' : 'Ready to review.'
        : `Saved to ${workspace} Memory on this Mac.`)
      return next
    } catch (error) {
      throw new Error(failure(error), { cause: error })
    } finally {
      if (id === sequence.current) {
        pending.current = false
        setBusy(false)
      }
    }
  }

  function capture(text = '', source?: MemorySource, item?: MemoryItem, trigger = document.activeElement, row?: number) {
    if (!vaultId || pending.current) return
    setNotice('')
    setDraft({ text, source, item, trigger: trigger instanceof HTMLElement ? trigger : null, row })
  }
  return {
    scope, workspace, items, now, review: items.filter(item => needsReview(item, now)), draft,
    problem, busy, loading: !!vaultId && !current && !problem, notice, capture, change, reload,
    dismiss: () => setNotice(''), close: () => setDraft(undefined),
  }
}
