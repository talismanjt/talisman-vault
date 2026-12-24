import { useState } from 'react'
import { useCloseGuard } from '@/hooks/use-close-guard'
import { ErrorMessage } from '@/components/shared/feedback'
import { Button } from '@/components/ui/button'
import { AlertDialog, Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { taskStatuses, type PlannerProject, type TaskChange, type TaskStatus } from '../../../shared/contracts.js'
import { taskFileName } from '../../../shared/task-file.js'

export interface TaskDraft {
  project: string
  projects: PlannerProject[]
  status: TaskStatus
  trigger: HTMLButtonElement
}

interface NewTaskProps {
  draft: TaskDraft
  busy: boolean
  error: string
  close: () => void
  save: (input: TaskChange) => void
  refresh: () => Promise<void>
}

export function NewTask({ draft, busy, error, close, save, refresh }: NewTaskProps) {
  const [project, setProject] = useState(draft.project)
  const [status, setStatus] = useState(draft.status)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [confirm, setConfirm] = useState(false)
  const indexRevision = draft.projects.find(row => row.name === project)?.indexRevision
  const file = taskFileName(title)
  const dirty = !!(title || body || project !== draft.project || status !== draft.status)

  useCloseGuard(dirty || busy, () => { if (!busy) setConfirm(true) })

  return <Dialog.Root open onOpenChange={open => {
    if (!open && !busy) {
      if (dirty) setConfirm(true)
      else close()
    }
  }}>
    <Dialog.Portal>
      <Dialog.Overlay />
      <Dialog.Content className="project-dialog task-dialog" onCloseAutoFocus={event => {
        event.preventDefault()
        if (document.activeElement === document.body) draft.trigger.focus()
      }}>
        <Dialog.Title>New task</Dialog.Title>
        <Dialog.Description className="muted">Create a Markdown note and link it in Tasks.md.</Dialog.Description>
        <form onSubmit={event => {
          event.preventDefault()
          if (!busy && file && indexRevision) save({ kind: 'create', project, title: title.trim(), body, status, indexRevision })
        }}>
          <fieldset className="project-form" disabled={busy} aria-busy={busy}>
            <label>Task title
              <Input required maxLength={200} value={title} controlSize="default" onChange={event => setTitle(event.target.value)} />
            </label>
            <div className="task-fields">
              <label>Project
                <NativeSelect required disabled={!!draft.project} value={project} onChange={event => setProject(event.target.value)}>
                  {!draft.project && <option value="">Choose a project</option>}
                  {draft.projects.map(row => <option key={row.name} disabled={!row.indexRevision} value={row.name}>
                    {row.name}{!row.indexRevision && ' (read only)'}
                  </option>)}
                </NativeSelect>
              </label>
              <label>Status
                <NativeSelect value={status} onChange={event => setStatus(event.target.value as TaskStatus)}>
                  {taskStatuses.map(value => <option key={value}>{value}</option>)}
                </NativeSelect>
              </label>
            </div>
            <label>Markdown notes (optional)
              <Textarea rows={3} maxLength={16000} value={body} onChange={event => setBody(event.target.value)} />
            </label>
            {title.trim() && !file && <ErrorMessage>Choose a shorter title with a valid note name.</ErrorMessage>}
            {project && <div className="project-preview mono" aria-label="Save destination" role="region">
              <p><strong>New note</strong>01 Machine/Projects/{project}/Tasks/{file || '…'}</p>
              <p><strong>Index update · {status}</strong>01 Machine/Projects/{project}/Tasks.md</p>
            </div>}
            {project && !indexRevision && <ErrorMessage>This project is unavailable for editing. Check its Context.md and Tasks.md files.</ErrorMessage>}
            {error && <ErrorMessage>{error}</ErrorMessage>}
            <div className="project-actions">
              {(error || (project && !indexRevision)) && <Button onClick={() => void refresh()}>Refresh project</Button>}
              <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
              <Button type="submit" variant="primary" disabled={busy || !file || !indexRevision}>{busy ? 'Saving…' : 'Create task'}</Button>
            </div>
          </fieldset>
        </form>
        <AlertDialog.Root open={confirm} onOpenChange={setConfirm}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay />
            <AlertDialog.Content className="project-dialog">
              <AlertDialog.Title>Discard task draft?</AlertDialog.Title>
              <AlertDialog.Description>Your changes haven’t been saved.</AlertDialog.Description>
              <div className="project-actions">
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
