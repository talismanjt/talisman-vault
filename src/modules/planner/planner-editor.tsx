import { NativeSelect } from '@/components/ui/native-select'
import { useCloseGuard } from '@/hooks/use-close-guard'
import { Textarea } from '@/components/ui/textarea'
import { ExternalLink, X } from 'lucide-react'
import { AlertDialog, Dialog } from '@/components/ui/dialog'
import { useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import {
  cleanPlanningTag, maxPlanningTags, planningHorizons, planningKinds, planningTagKey, uniquePlanningTags,
  type PlanningDraft, type PlanningKind, type PlanningRecord, type PlanningStatus,
} from '../../../shared/contracts'
import { resolveWallTime } from '../../../shared/scheduling'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CardDetails } from './card-details'
import { SeriesEditor } from './series'
import { PlannerError, StatusOptions, type EditField, type Operation } from './planner-fields'

const zones = Intl.supportedValuesOf('timeZone')
const priorities = ['Low', 'Medium', 'High'] as const

type Editor = { draft: PlanningDraft; previous?: PlanningRecord; imported: boolean; focus?: EditField }

export function usePlannerEditor(initial: () => Editor | null) {
  const [editor, setEditor] = useState(initial)
  const [dirty, setDirty] = useState(false)
  const [topicInput, setTopicInput] = useState('')
  const [editorError, setEditorError] = useState('')

  function openEditor(next: Editor) {
    setDirty(false)
    setEditorError('')
    setTopicInput('')
    setEditor(next)
  }

  function closeEditor() {
    setDirty(false)
    setEditor(null)
  }

  return {
    editor, openEditor, closeEditor, setEditor, dirty, setDirty,
    topicInput, setTopicInput, editorError, setEditorError,
  }
}

interface PlannerEditorProps {
  state: ReturnType<typeof usePlannerEditor>
  records: readonly PlanningRecord[]
  options: {
    projects: ReadonlyMap<string, string>
    sourceTitles: ReadonlyMap<string, string>
    suggestions: readonly string[]
    tagsFor: (path: string) => readonly string[]
  }
  today: string
  zone: string
  isHuman: boolean
  blocked?: string
  operation: Operation | null
  writeLock: RefObject<boolean>
  onSave: (draft: PlanningDraft, previous?: PlanningRecord) => Promise<void>
  onOpenSource: (path: string) => void
  returnDialogFocus: (event: Event) => void
}

export function PlannerEditor({
  state, records, options, today, zone, isHuman, blocked, operation, writeLock, onSave, onOpenSource, returnDialogFocus,
}: PlannerEditorProps) {
  const { editor, setEditor, dirty, setDirty, topicInput, setTopicInput, editorError, setEditorError } = state
  const { projects, sourceTitles, suggestions, tagsFor } = options
  const busy = operation !== null || !!blocked
  const [discard, setDiscard] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const dayInput = useRef<HTMLInputElement>(null)
  const dueInput = useRef<HTMLInputElement>(null)
  const priorityInput = useRef<HTMLSelectElement>(null)
  const timeInput = useRef<HTMLInputElement>(null)
  const horizonInput = useRef<HTMLSelectElement>(null)
  const goalDateInput = useRef<HTMLInputElement>(null)
  const tagInput = useRef<HTMLInputElement>(null)
  const editorLabelId = useId()
  const unsaved = !!editor && (dirty || !!topicInput.trim())
  useCloseGuard(unsaved || !!operation, () => {
    if (unsaved && !writeLock.current) setDiscard(true)
  })

  function changeField<K extends keyof PlanningDraft>(key: K, value: PlanningDraft[K]) {
    setDirty(true)
    setEditor((current) => current && { ...current, draft: { ...current.draft, [key]: value,
      ...((key === 'scheduledDay' || key === 'scheduledTime') && !value && current.draft.planningDetails
        ? { planningDetails: { ...current.draft.planningDetails, remindBefore: undefined } } : {}),
      ...(key === 'scheduledDay' && !value ? { scheduledTime: undefined, timeZone: undefined } : {}),
      ...(key === 'scheduledTime' ? { timeZone: value ? current.draft.timeZone || zone : undefined } : {}),
      ...(key === 'source' ? { sourceFragment: undefined } : {}) } })
    if (editorError) setEditorError('')
  }

  function addTopicTag(draft: PlanningDraft) {
    const tag = cleanPlanningTag(topicInput)
    if (!tag) {
      setEditorError('Enter a topic tag of 1–96 characters.')
      tagInput.current?.focus()
      return null
    }
    const tags = uniquePlanningTags([...(draft.topicTags ?? []), tag])
    if (tags.length > maxPlanningTags) {
      setEditorError(`Use up to ${maxPlanningTags} topic tags on a card.`)
      tagInput.current?.focus()
      return null
    }
    return tags
  }

  function commitTopicTag() {
    if (!editor || !topicInput.trim()) return
    const tags = addTopicTag(editor.draft)
    if (!tags) return
    changeField('topicTags', tags)
    setTopicInput('')
    tagInput.current?.focus()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || writeLock.current) return
    const draft = { ...editor.draft, title: editor.draft.title.trim() }
    if (!draft.title) {
      setEditorError('Enter a title for this card.')
      titleInput.current?.focus()
      return
    }
    if (draft.scheduledTime) {
      const matches = resolveWallTime(draft.scheduledDay ?? '', draft.scheduledTime, draft.timeZone ?? '')
      if (matches.length !== 1) {
        setEditorError(matches.length ? 'This local time occurs twice. Choose a time outside the clock change.'
          : 'This time does not exist on the selected day in this zone. Choose another time or zone.')
        timeInput.current?.focus()
        return
      }
    }
    if (isHuman && topicInput.trim()) {
      const tags = addTopicTag(draft)
      if (!tags) return
      draft.topicTags = tags
    }
    await onSave(draft, editor.previous)
  }

  return (
    <>
      <Dialog.Root open={editor !== null} onOpenChange={open => {
        if (open || writeLock.current) return
        if (unsaved) setDiscard(true)
        else setEditor(null)
      }}>
        <Dialog.Portal>
          <Dialog.Overlay className="planner-overlay" />
          <Dialog.Content className="planner-dialog" onCloseAutoFocus={returnDialogFocus}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              const field = editor?.focus
              const target = field === 'horizon' ? horizonInput : field === 'goalDate' ? goalDateInput
                : field === 'topics' ? tagInput : field === 'schedule' ? timeInput : field === 'day' ? dayInput
                  : field === 'due' ? dueInput : field === 'priority' ? priorityInput : titleInput
              const control = target.current ?? titleInput.current
              control?.focus()
            }}
            onPointerDownOutside={(event) => event.preventDefault()}
          >
            <div className="planner-dialog-heading">
              <Dialog.Title>{editor?.previous ? 'Edit planning card' : editor?.imported ? 'Import planning card' : 'New planning card'}</Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="Close card editor" disabled={!!operation}><X aria-hidden="true" /></Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="planner-dialog-description">
              {editor?.previous ? 'Saved in ' : 'Creates a Markdown file in '}
              <span className="mono">{editor?.previous?.path ?? `01 Machine/Planner/${isHuman ? 'Human' : 'Machine'}/`}</span>
              {editor?.draft.source && ' The linked source stays unchanged.'}
            </Dialog.Description>
            {editor?.previous && <Button variant="link" onClick={() => onOpenSource(editor.previous!.path)}>
              <ExternalLink size={14} aria-hidden="true" /> Open saved card in Obsidian
            </Button>}
            {editor && (
              <form className="planner-editor" onChange={() => setDirty(true)} onSubmit={(event) => { void save(event) }}>
                {blocked && <PlannerError>{blocked}</PlannerError>}
                <fieldset disabled={busy}>
                  <label className="planner-field">
                    <span>Title <span className="planner-required">(required)</span></span>
                    <Input ref={titleInput} value={editor.draft.title} aria-required="true" maxLength={160}
                      aria-invalid={!!editorError && !editor.draft.title.trim() || undefined}
                      aria-describedby={editorError && !editor.draft.title.trim() ? `${editorLabelId}-error` : undefined}
                      onChange={(event) => changeField('title', event.target.value)}
                    />
                  </label>
                  <label className="planner-field">
                    <span>Notes</span>
                    <Textarea rows={3} value={editor.draft.body} onChange={(event) => changeField('body', event.target.value)} />
                  </label>
                  <div className="planner-fields">
                    <label className="planner-field">
                      <span>Type</span>
                      <NativeSelect controlSize="lg" value={editor.draft.kind} onChange={(event) => changeField('kind', event.target.value as PlanningKind)}>
                        {planningKinds.map((kind) => <option key={kind}>{kind}</option>)}
                      </NativeSelect>
                    </label>
                    <label className="planner-field">
                      <span>Status</span>
                      <NativeSelect controlSize="lg" value={editor.draft.status} onChange={(event) => changeField('status', event.target.value as PlanningStatus)}>
                        <StatusOptions />
                      </NativeSelect>
                    </label>
                    <label className="planner-field">
                      <span>Scheduled day</span>
                      <Input ref={dayInput} type="date" min="0001-01-01" max="9998-12-31" value={editor.draft.scheduledDay ?? ''}
                        onChange={event => changeField('scheduledDay', event.target.value || undefined)} />
                    </label>
                    <label className="planner-field">
                      <span>Due date</span>
                      <Input ref={dueInput} type="date" value={editor.draft.due} onChange={(event) => changeField('due', event.target.value)} />
                    </label>
                    <label className="planner-field">
                      <span>Scheduled time</span>
                      <Input ref={timeInput} type="time" step={60} value={editor.draft.scheduledTime ?? ''}
                        aria-describedby={`${editorLabelId}-time-help`} disabled={!editor.draft.scheduledDay}
                        onChange={event => changeField('scheduledTime', event.target.value || undefined)} />
                    </label>
                    <label className="planner-field">
                      <span>Time zone</span>
                      <NativeSelect controlSize="lg" disabled={!editor.draft.scheduledTime} value={editor.draft.timeZone ?? zone}
                        onChange={event => changeField('timeZone', event.target.value)}>
                        {Array.from(new Set([zone, 'UTC', editor.draft.timeZone ?? zone, ...zones])).map(value =>
                          <option key={value} value={value}>{value}</option>)}
                      </NativeSelect>
                    </label>
                    <label className="planner-field">
                      <span>Estimate (minutes)</span>
                      <Input type="number" min={1} max={1440} step={1} placeholder="No estimate" value={editor.draft.estimateMinutes ?? ''}
                        onChange={event => changeField('estimateMinutes', event.target.value ? event.target.valueAsNumber : undefined)} />
                    </label>
                    <label className="planner-field">
                      <span>Priority</span>
                      <NativeSelect ref={priorityInput} controlSize="lg" value={editor.draft.priority} onChange={(event) => changeField('priority', event.target.value as PlanningDraft['priority'])}>
                        <option value="">No priority</option>
                        {priorities.map((priority) => <option key={priority}>{priority}</option>)}
                      </NativeSelect>
                    </label>
                  </div>
                  <p className="planner-field-help" id={`${editorLabelId}-time-help`}>
                    Choose a day, then a time or leave it blank for all day. Clear the day to unschedule. The deadline stays separate.
                  </p>
                  {isHuman && (
                    <div className="planner-human-fields">
                      <div className="planner-fields">
                        <label className="planner-field">
                          <span>Goal horizon</span>
                          <NativeSelect controlSize="lg" ref={horizonInput} value={editor.draft.horizon ?? ''}
                            onChange={(event) => changeField('horizon', planningHorizons.find((value) => value === event.target.value))}>
                            <option value="">No horizon</option>
                            {planningHorizons.map((horizon) => <option key={horizon}>{horizon}</option>)}
                          </NativeSelect>
                        </label>
                        <label className="planner-field">
                          <span>Goal date</span>
                          <Input ref={goalDateInput} type="date" value={editor.draft.goalDate ?? ''}
                            aria-describedby={`${editorLabelId}-goal-help`}
                            onChange={(event) => changeField('goalDate', event.target.value || undefined)} />
                        </label>
                      </div>
                      <div className="planner-actions">
                        <Button type="button" variant="outline" className="planner-chip" data-property="goal"
                          onClick={() => changeField('goalDate', today)}>Set as today’s goal</Button>
                        {editor.draft.goalDate && <Button type="button" variant="ghost" className="planner-chip"
                          onClick={() => { changeField('goalDate', undefined); goalDateInput.current?.focus() }}>Clear goal date</Button>}
                      </div>
                      <p id={`${editorLabelId}-goal-help`} className="planner-field-help">
                        The goal date controls the Today view. It does not change the deadline or horizon.
                      </p>
                      <label className="planner-field" htmlFor={`${editorLabelId}-tag`}>Topic tags</label>
                      {(editor.draft.topicTags?.length ?? 0) > 0 && (
                        <div className="planner-property-chips">
                          {editor.draft.topicTags?.map((tag) => <Button key={tag} type="button" variant="outline"
                            className="planner-chip" aria-label={`Remove ${tag} topic tag`}
                            onClick={() => {
                              changeField('topicTags', editor.draft.topicTags?.filter((value) => value !== tag))
                              tagInput.current?.focus()
                            }}>{tag}<X aria-hidden="true" /></Button>)}
                        </div>
                      )}
                      <div className="planner-tag-editor">
                        <Input ref={tagInput} id={`${editorLabelId}-tag`} list={`${editorLabelId}-suggestions`}
                          aria-describedby={`${editorLabelId}-topic-help`} placeholder="e.g. Music" value={topicInput}
                          maxLength={97} onChange={(event) => { setTopicInput(event.target.value); if (editorError) setEditorError('') }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing && topicInput.trim()) {
                              event.preventDefault()
                              commitTopicTag()
                            }
                          }} />
                        <datalist id={`${editorLabelId}-suggestions`}>
                          {suggestions.filter((tag) => !editor.draft.topicTags?.some((selected) => planningTagKey(selected) === planningTagKey(tag)))
                            .map((tag) => <option key={tag} value={tag} />)}
                        </datalist>
                        <Button type="button" variant="outline" disabled={!topicInput.trim()} onClick={commitTopicTag}>Add tag</Button>
                      </div>
                      <p id={`${editorLabelId}-topic-help`} className="planner-field-help">
                        Choose an existing topic or type your own. Only tags added here are saved to the card.
                      </p>
                      {tagsFor(editor.draft.source).length > 0 && <p className="planner-field-help">
                        Linked note topics (read-only): {uniquePlanningTags(tagsFor(editor.draft.source)).join(' · ')}
                      </p>}
                    </div>
                  )}
                  <label className="planner-field">Link this card to a project
                    <NativeSelect controlSize="lg" value={editor.draft.linkedProject ?? ''}
                      onChange={event => changeField('linkedProject', event.target.value || undefined)}>
                      <option value="">No project</option>
                      {editor.draft.linkedProject && !projects.has(editor.draft.linkedProject) &&
                        <option value={editor.draft.linkedProject}>{editor.draft.linkedProject} (unavailable)</option>}
                      {[...projects].map(([path, name]) => <option key={path} value={path}>{name}</option>)}
                    </NativeSelect>
                  </label>
                  <label className="planner-field">
                    <span>Obsidian source</span>
                    <NativeSelect controlSize="lg" value={editor.draft.source} aria-describedby={editorLabelId}
                      onChange={(event) => changeField('source', event.target.value)}
                    >
                      <option value="">No linked note</option>
                      {editor.draft.source && !sourceTitles.has(editor.draft.source) && (
                        <option value={editor.draft.source}>{editor.draft.source} (not in the source list)</option>
                      )}
                      {[...sourceTitles].map(([path, title]) => <option key={path} value={path}>{title} — {path}</option>)}
                    </NativeSelect>
                  </label>
                  <p id={editorLabelId} className="planner-field-help">Link a note for reference without changing it.</p>
                  <CardDetails draft={editor.draft} records={records} id={editor.previous?.id}
                    change={details => changeField('planningDetails', details)} />
                  <SeriesEditor draft={editor.draft} onChange={draft => {
                    setDirty(true)
                    setEditor({ ...editor, draft })
                    setEditorError('')
                  }} />
                  {editor.draft.source && <label className="planner-field">
                    <span>Heading or ^block ID (optional)</span>
                    <Input value={editor.draft.sourceFragment ?? ''} maxLength={512}
                      onChange={event => changeField('sourceFragment', event.target.value || undefined)} />
                  </label>}
                  {!editor.previous && editor.draft.source && records.some(record => record.source === editor.draft.source) &&
                    <p role="status">Already linked to: {records.filter(record => record.source === editor.draft.source)
                      .map(record => `${record.title} (${record.status})`).join(' · ')}. Saving creates a separate card.</p>}
                </fieldset>
                {editorError && <PlannerError id={`${editorLabelId}-error`}>{editorError}</PlannerError>}
                <div className="planner-actions planner-dialog-actions">
                  <Dialog.Close asChild><Button variant="outline" disabled={!!operation}>Cancel</Button></Dialog.Close>
                  <Button variant="primary" type="submit" aria-disabled={busy || undefined}>
                    {operation?.kind === 'save' ? 'Saving…' : editor.previous ? 'Save changes' : 'Create card'}
                  </Button>
                </div>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <AlertDialog.Root open={discard} onOpenChange={setDiscard}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="planner-overlay" />
          <AlertDialog.Content className="planner-dialog">
            <AlertDialog.Title>Discard unsaved changes?</AlertDialog.Title>
            <AlertDialog.Description className="planner-dialog-description">Your edits have not been saved to this card.</AlertDialog.Description>
            <div className="planner-actions planner-dialog-actions">
              <AlertDialog.Cancel asChild><Button variant="outline">Keep editing</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button variant="destructive" onClick={() => {
                setDirty(false)
                setTopicInput('')
                setEditor(null)
              }}>Discard changes</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  )
}
