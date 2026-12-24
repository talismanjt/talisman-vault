import { FolderOpen, Plus } from 'lucide-react'
import { useState } from 'react'
import { ErrorMessage } from '@/components/shared/feedback'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Tabs } from '@/components/ui/tabs'
import type { DirectoryProject, ProjectsProps } from './projects'

interface AddProjectProps {
  vaultId: string
  rows: DirectoryProject[]
  onOpen: (name: string) => void
  onAdd: ProjectsProps['onAdd']
}

export function AddProject(props: AddProjectProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return <Dialog.Root open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
    <Dialog.Trigger asChild><Button variant="primary"><Plus />Add coding project</Button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay />
      <Dialog.Content className="project-dialog">
        <Dialog.Title>Add coding project</Dialog.Title>
        <Dialog.Description className="muted">Review the shortcut before saving. No code is created or changed.</Dialog.Description>
        <ProjectForm {...props} busy={busy} setBusy={setBusy} close={() => setOpen(false)} />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}

function ProjectForm({ vaultId, rows, onOpen, onAdd, busy, setBusy, close }: AddProjectProps & {
  busy: boolean
  setBusy: (value: boolean) => void
  close: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [selection, setSelection] = useState('')
  const [draft, setDraft] = useState('')
  const [purpose, setPurpose] = useState('')
  const [folder, setFolder] = useState<{ name: string; token: string }>()
  const [error, setError] = useState('')
  const existing = rows.filter(({ codingPath, paths }) =>
    codingPath || (paths?.Context && paths.Tasks && paths.Activity && paths.Decisions))
  const selected = existing.find(row => row.name === selection)
  const name = creating ? draft.trim() : selected?.name
  const linked = !creating && selected?.codingPath
  const invalid = creating && name && (/[/\\:]/.test(name) || name.startsWith('.'))
  const ready = name && !invalid && (!creating || purpose.trim())

  async function chooseFolder() {
    setBusy(true)
    setError('')
    try {
      const choice = await window.vault.chooseCodeFolder(vaultId)
      if (choice) setFolder(choice)
    } catch {
      setError('Could not select that code folder. Try again or continue without a folder.')
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!ready || !name || busy) return
    if (linked) return onOpen(name)
    setBusy(true)
    setError('')
    try {
      await onAdd(creating
        ? { mode: 'create', name, purpose: purpose.trim(), ...(folder && { folderToken: folder.token }) }
        : { mode: 'link', name })
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        : 'Could not save the project. Refresh the vault and try again.')
    } finally {
      setBusy(false)
    }
  }

  return <fieldset className="project-form" disabled={busy} aria-busy={busy}>
    <Tabs.Root value={creating ? 'create' : 'link'} onValueChange={value => { setCreating(value === 'create'); setError('') }}>
      <Tabs.List aria-label="Add project method">
        <Tabs.Trigger value="link">Link existing</Tabs.Trigger>
        <Tabs.Trigger value="create">Create new</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="link">
        <label>Machine project
          <NativeSelect value={selected?.name ?? ''} onChange={event => { setSelection(event.target.value); setError('') }}>
            <option value="">{existing.length ? 'Choose a project' : 'No projects available to link'}</option>
            {existing.map(row => <option key={row.name}>{row.name}</option>)}
          </NativeSelect>
        </label>
        <p className="muted">Linking requires readable Context, Tasks, Activity and Decisions notes.</p>
      </Tabs.Content>
      <Tabs.Content value="create">
        <label>Project name
          <Input required controlSize="default" maxLength={100} value={draft} onChange={event => { setDraft(event.target.value); setError('') }} />
        </label>
        <label>Purpose
          <Input required controlSize="default" maxLength={1000} value={purpose} onChange={event => { setPurpose(event.target.value); setError('') }} />
        </label>
        <div className="project-actions">
          <Button onClick={chooseFolder}><FolderOpen />Choose code folder</Button>
          {folder ? <><span>{folder.name}</span><Button variant="ghost" onClick={() => setFolder(undefined)}>Remove folder</Button></>
            : <span className="muted">Optional · This Mac only</span>}
        </div>
      </Tabs.Content>
    </Tabs.Root>
    {invalid ? <ErrorMessage>Enter a project name, not a path.</ErrorMessage>
      : name && <div className="project-preview" role="region" aria-label="Project preview">
        {creating ? <>
          <p className="mono">01 Machine/Projects/{name}/</p>
          <p>Context only · Register the checkout in Engineering/Coding Projects.md before using OpenCode.</p>
        </> : selected && <>
          <strong>{name} · {selected.total} {selected.total === 1 ? 'task' : 'tasks'}</strong>
          <p>{selected.purpose || 'No purpose recorded.'}</p>
        </>}
        {linked ? <p>Already linked. No changes needed.</p>
          : <p className="mono">01 Machine/Coding Projects/{name}.md</p>}
      </div>}
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <div className="project-actions">
      <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
      <Button variant="primary" disabled={!ready || busy} onClick={confirm}>
        {linked ? 'Open project' : creating ? 'Create project' : 'Link project'}
      </Button>
    </div>
  </fieldset>
}
