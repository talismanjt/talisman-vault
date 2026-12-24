import { useRef, useState } from 'react'
import { AlertDialog, Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ErrorMessage } from '@/components/shared/feedback'
import { useCloseGuard } from '@/hooks/use-close-guard'
import { memoryTextLimit } from '../../../shared/memory'
import type { Memory, MemoryDraft } from './use-memory'

export function ThoughtEditor({ memory, draft }: { memory: Memory; draft: MemoryDraft }) {
  const [text, setText] = useState(draft.text)
  const [source, setSource] = useState(draft.source)
  const [discard, setDiscard] = useState(false)
  const [error, setError] = useState('')
  const [pasteError, setPasteError] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const dirty = text !== draft.text || source !== draft.source || !!error
  const tooLong = text.length > memoryTextLimit
  const { busy, close, workspace } = memory
  useCloseGuard(dirty || busy, () => { if (!busy) setDiscard(true) })

  async function save() {
    if (!text.trim() || busy || tooLong) return
    setError('')
    try {
      await memory.change(draft.item
        ? { kind: 'edit', text: text.trim(), id: draft.item.id, revision: draft.item.revision }
        : { kind: 'add', text: text.trim(), source })
      close()
    } catch (error) {
      setError((error as Error).message)
      requestAnimationFrame(() => field.current?.focus())
    }
  }
  return <Dialog.Root open onOpenChange={open => {
    if (!open && !busy) {
      if (dirty) setDiscard(true)
      else close()
    }
  }}>
    <Dialog.Portal>
      <Dialog.Overlay />
      <Dialog.Content className="thought-editor" onOpenAutoFocus={event => {
        event.preventDefault()
        field.current?.focus()
        field.current?.setSelectionRange(text.length, text.length)
      }} onCloseAutoFocus={event => {
        event.preventDefault()
        const trigger = draft.trigger
        if (trigger?.isConnected && trigger !== document.body && trigger.getClientRects().length) trigger.focus()
        else if (draft.row !== undefined) {
          const rows = document.querySelectorAll<HTMLElement>('.thought-list article')
          const next = rows[Math.min(draft.row, rows.length - 1)] ?? document.querySelector<HTMLElement>('.memory-tools [role="status"]')
          next?.focus()
        } else document.querySelector('h1')?.focus()
      }}>
        <Dialog.Title>{draft.item ? 'Edit thought' : 'Capture thought'}</Dialog.Title>
        <Dialog.Description>Saved in {workspace} Memory for this vault, on this Mac. Only you decide what goes into a note.</Dialog.Description>
        <form onSubmit={event => { event.preventDefault(); void save() }}>
          <label>Thought
            <Textarea ref={field} rows={5} placeholder="What do you want to remember?" value={text}
              maxLength={memoryTextLimit} required readOnly={busy} onChange={event => {
                setPasteError(false)
                setText(event.target.value)
              }}
              onPaste={event => {
                const { selectionStart, selectionEnd } = event.currentTarget
                const paste = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
                if (text.length - (selectionEnd - selectionStart) + paste.length > memoryTextLimit) {
                  event.preventDefault()
                  setPasteError(true)
                }
              }}
              onKeyDown={event => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing && !event.repeat) {
                  event.preventDefault()
                  void save()
                }
              }} />
          </label>
          {source && <div className="thought-citation">
            <span className="mono">{source.path}{source.fragment && ` › ${source.fragment}`}</span>
            {!draft.item && <Button variant="link" disabled={busy} onClick={() => setSource(undefined)}>Remove link</Button>}
          </div>}
          {tooLong && <ErrorMessage>Shorten this selection to {memoryTextLimit.toLocaleString()} characters to save it.</ErrorMessage>}
          {pasteError && !tooLong && <ErrorMessage>That paste would exceed {memoryTextLimit.toLocaleString()} characters. Nothing was pasted. Try a shorter passage.</ErrorMessage>}
          {error && <ErrorMessage>{error} Your draft is still here.</ErrorMessage>}
          <div className="thought-controls">
            <small className="muted">{text.length.toLocaleString()} / {memoryTextLimit.toLocaleString()} · ⌘↵ to save</small>
            <Dialog.Close asChild><Button disabled={busy}>Cancel</Button></Dialog.Close>
            <Button variant="primary" type="submit" disabled={!text.trim() || busy || tooLong}>
              {busy ? 'Saving…' : draft.item ? 'Save changes' : 'Save thought'}
            </Button>
          </div>
        </form>
        <AlertDialog.Root open={discard} onOpenChange={setDiscard}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay />
            <AlertDialog.Content className="thought-editor" onCloseAutoFocus={event => {
              event.preventDefault()
              field.current?.focus()
            }}>
              <AlertDialog.Title>Discard this draft?</AlertDialog.Title>
              <AlertDialog.Description>Your changes haven’t been saved to Memory.</AlertDialog.Description>
              <div className="thought-controls">
                <AlertDialog.Cancel asChild><Button>Keep editing</Button></AlertDialog.Cancel>
                <AlertDialog.Action asChild><Button variant="destructive" onClick={close}>Discard draft</Button></AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
