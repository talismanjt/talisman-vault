import { useCallback, useEffect, useState } from 'react'
import type { PlannerProject } from '../../shared/contracts'

/** Reads Machine project context through the main process; the renderer has no filesystem. */
export function usePlannerProjects() {
  const [projects, setProjects] = useState<PlannerProject[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    setError('')
    void window.vault.projects().then(setProjects).catch((reason: unknown) => {
      setProjects([])
      setError(reason instanceof Error
        ? reason.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
        : 'Projects could not be read.')
    })
  }, [])
  useEffect(load, [load])
  return { projects, error, reload: load }
}
