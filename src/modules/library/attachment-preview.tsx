import { Button } from '@/components/ui/button'
import { useMemo, useState } from 'react'
import type { VaultNote } from '../../../shared/contracts'
import { attachmentPath, attachmentTargets } from '../../../shared/attachment-targets'

type Preview = { note: VaultNote; id: string; url?: string; failed?: boolean }

/** Retain at most one preview. Late replies cannot replace a newer selection. */
export function useAttachmentPreview(vaultId: string, note: VaultNote) {
  const targets = useMemo(() => attachmentTargets(note.body), [note.body])
  const [preview, setPreview] = useState<Preview>()

  async function load(id: string, target: string) {
    const request = { note, id }
    setPreview(request)
    try {
      const url = await window.vault.attachment(vaultId, note.path, target)
      if (!/^data:image\/(?:png|jpeg|webp);base64,/.test(url)) throw new Error()
      setPreview(current => current === request ? { ...request, url } : current)
    } catch {
      setPreview(current => current === request ? { ...request, failed: true } : current)
    }
  }

  return (target: string, caption: string, index: number) => {
    const id = `${index}:${target}`
    const label = /^\d+(?:x\d+)?$/.test(caption) ? target : caption
    if (!targets.has(target) || !attachmentPath(note.path, target)) {
      return <span className="muted" key={id}>{label} · Image unavailable here</span>
    }
    const active = preview?.id === id && preview.note === note ? preview : undefined
    const loading = active && !active.url && !active.failed
    return <span className="reader-image" key={id}>
      <Button variant="link" type="button" title={target} aria-disabled={loading} aria-expanded={!!active?.url}
        onClick={() => {
          if (active?.url) setPreview(undefined)
          else if (!loading) void load(id, target)
        }}>
        {loading ? 'Loading image' : active?.url ? 'Hide image' : active?.failed ? 'Retry image' : 'Load image'} · {label}
      </Button>
      {active?.failed && <span role="status" className="muted">Image unavailable. Check the original in Obsidian.</span>}
      {active?.url && <img src={active.url} alt={label} decoding="async"
        onError={() => setPreview(current => current === active ? { note, id, failed: true } : current)} />}
    </span>
  }
}
