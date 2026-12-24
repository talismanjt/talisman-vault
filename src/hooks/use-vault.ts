import { useEffect, useRef, useState } from 'react'
import type { CodingProjectInput, PlanningBatchChange, PlanningBatchItem, PlanningDraft, PlanningRecord, PlanningWorkspace, StarterFailure, TaskChange, VaultSnapshot } from '../../shared/contracts.js'

type Operation = 'snapshot' | 'chooseVault' | 'refresh' | 'createStarter'
const errors: Record<Operation, string> = {
  snapshot: 'Could not read the saved vault. Try choosing a vault folder.',
  chooseVault: 'Could not open that vault. Check that the folder is available and try again.',
  createStarter: 'Choose a writable folder outside any vault. If Talisman Starter already exists, connect to it or choose another folder.',
  refresh: 'Could not refresh the vault. The last successful snapshot is still visible.',
}
const starterErrors: Record<StarterFailure, string> = {
  examples: 'The bundled starter notes are missing or changed. Restore the original examples or reinstall Talisman Vault.',
  destination: 'Choose a local folder outside any vault. Select the original folder directly.',
  exists: 'Talisman Starter already exists. Connect to that folder or choose a different parent folder.',
  incomplete: 'The copy was interrupted. Check free space, permissions and any partial folder before retrying elsewhere.',
  connect: 'Starter created. Connect to the new Talisman Starter folder.',
}

export function useVault() {
  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null)
  const [operation, setOperation] = useState<Operation | null>('snapshot')
  const [error, setError] = useState<string | null>(null)
  const active = useRef<Operation | 'project' | null>('snapshot')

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
      const next = await window.vault[operation]()
      if (next && 'starterError' in next) {
        setError(starterErrors[next.starterError] ?? errors.createStarter)
        return
      }
      if (next || operation === 'refresh') setSnapshot(next)
      return next
    } catch {
      setError(errors[operation])
    } finally {
      active.current = null
      setOperation(null)
    }
  }

  async function addCodingProject(input: CodingProjectInput) {
    if (!snapshot || active.current) throw new Error('Wait for the vault to finish refreshing.')
    active.current = 'project'
    try {
      const next = await window.vault.addCodingProject(snapshot.vaultId, input)
      if (next.vaultId !== snapshot.vaultId) throw new Error('Vault changed. Refresh before retrying.')
      setSnapshot(next)
    } finally {
      active.current = null
    }
  }

  async function openNote(path: string) {
    setError(null)
    try {
      await window.vault.openNote(path, snapshot?.vaultId ?? '')
      return true
    } catch {
      setError('Could not open the source note. Check that Obsidian and this vault are available.')
      return false
    }
  }

  async function changeTask(input: TaskChange) {
    if (!snapshot || active.current) throw new Error('Wait for the vault to finish refreshing.')
    active.current = 'project'
    try {
      const { snapshot: next, receipt } = await window.vault.changeTask(snapshot.vaultId, input)
      if (next.vaultId !== snapshot.vaultId) throw new Error('Vault changed. Refresh before retrying.')
      setSnapshot(next)
      return receipt
    } finally { active.current = null }
  }

  async function openVideo(id: string) {
    setError(null)
    try {
      await window.vault.openVideo(id)
    } catch {
      setError('Could not open the video on YouTube.')
    }
  }

  async function savePlanning(workspace: PlanningWorkspace, input: PlanningDraft, previous?: PlanningRecord) {
    if (!snapshot || active.current) throw new Error('Wait for the vault to finish refreshing.')
    active.current = 'project'
    try {
      const next = await window.vault.savePlanning(workspace, snapshot.vaultId, input, previous && { id: previous.id, revision: previous.revision })
      const card = next.planning[workspace].find(record => record.id === next.savedCardId)
      if (next.vaultId !== snapshot.vaultId || !card) throw new Error('The change was saved. Refresh the vault to see the card.')
      setSnapshot(next)
      return card
    } finally { active.current = null }
  }

  async function removePlanning(workspace: PlanningWorkspace, record: PlanningRecord) {
    setSnapshot(await window.vault.removePlanning(workspace, snapshot?.vaultId ?? '', { id: record.id, revision: record.revision }))
  }

  async function restorePlanning(workspace: PlanningWorkspace, vaultId: string, archiveId: string) {
    const next = await window.vault.restorePlanning(workspace, vaultId, archiveId)
    setSnapshot(next)
    return next
  }

  async function changeBatch(workspace: PlanningWorkspace, items: PlanningBatchItem[], change: PlanningBatchChange) {
    setSnapshot(await window.vault.changeBatch(workspace, snapshot?.vaultId ?? '', items, change))
  }

  async function undoBatch(workspace: PlanningWorkspace, id: string, revision: string) {
    setSnapshot(await window.vault.undoBatch(workspace, snapshot?.vaultId ?? '', id, revision))
  }

  return { snapshot, operation, error, load, addCodingProject, changeTask, openNote, openVideo, savePlanning, removePlanning, restorePlanning, changeBatch, undoBatch }
}
