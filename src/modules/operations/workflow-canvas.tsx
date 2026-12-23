import { Cable, ChevronRight, Clock3, ExternalLink, FileText, History, LockKeyhole, ScrollText, Search, Workflow } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { useEffect, useId, useRef, useState } from 'react'
import type { VaultSnapshot, WorkflowSummary } from '../../../shared/contracts.js'
import type { Selection } from '@/lib/workspace'
import { RecordPanel } from './record-panel'
import { isRunReport, noteField } from './records'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import './workflow-canvas.css'

interface WorkflowCanvasProps {
  readonly snapshot: VaultSnapshot
  readonly selectedPath?: string | null
  readonly onSelect: (selection: Selection) => void
  readonly onOpenSource: (path: string) => void
}

const stages = [
  { id: 'trigger', label: 'Trigger / schedule', icon: Clock3 },
  { id: 'workflow', label: 'Workflow', icon: Workflow },
  { id: 'evidence', label: 'Run evidence', icon: FileText },
] as const

type Stage = (typeof stages)[number]['id']

function findRunNote(snapshot: VaultSnapshot, workflow: WorkflowSummary) {
  // A shared title is not enough to attribute a report to a particular workflow.
  if (snapshot.workflows.some(item => item.path !== workflow.path && item.title === workflow.title)) return
  return snapshot.health.filter(check => isRunReport(check) && check.name === workflow.title && check.name === workflow.project)
    .reduce<VaultSnapshot['health'][number] | undefined>((latest, check) =>
      !latest || check.date > latest.date ? check : latest, undefined)
}

interface WorkflowWorkspaceProps {
  readonly id: string
  readonly workflow: WorkflowSummary
  readonly runNote: ReturnType<typeof findRunNote>
  readonly onOpenSource: WorkflowCanvasProps['onOpenSource']
}

function WorkflowWorkspace({ id, workflow, runNote, onOpenSource }: WorkflowWorkspaceProps) {
  const [stage, setStage] = useState<Stage>('workflow')
  const schedule = noteField(workflow.schedule)
  const lastRun = noteField(workflow.lastRun)
  const status = noteField(workflow.status)
  const evidence = runNote ? `${runNote.date} — ${runNote.detail}` : lastRun
  const nodes = {
    trigger: { title: schedule ? 'Documented schedule' : 'Schedule not indexed', detail: schedule },
    workflow: { title: workflow.title, detail: workflow.project },
    evidence: { title: evidence ? 'Reported run' : 'No run report indexed', detail: evidence },
  }
  const selectedStage = stages.find(item => item.id === stage) ?? stages[1]
  const StageIcon = selectedStage.icon
  const sourcePath = stage === 'evidence' && runNote ? runNote.path : workflow.path

  return (
    <section id={id} className="wc-workspace" aria-labelledby={`${id}-heading`}>
      <div className="wc-map">
        <header className="wc-map-header">
          <div>
            <h2 id={`${id}-heading`}>{workflow.title}</h2>
            <p>{workflow.project}</p>
          </div>
          <Badge variant="outline" className="wc-scheduler">
            <Cable size={14} aria-hidden="true" /> Scheduler not connected
          </Badge>
        </header>
        <div className="wc-stage">
          <ol className="wc-nodes" role="list" aria-label="Workflow stages">
            {stages.map(({ id: kind, label, icon: Icon }) => {
              const node = nodes[kind]
              return (
                <li key={kind} data-stage={kind} data-missing={!node.detail && kind !== 'workflow'}>
                  {kind !== 'trigger' && <span className="wc-edge" aria-hidden="true" />}
                  <Button variant="outline" className="wc-node" aria-pressed={stage === kind}
                    aria-controls={`${id}-details`} onClick={() => setStage(kind)}>
                    {kind !== 'trigger' && <span className="wc-port wc-port-in" aria-hidden="true" />}
                    {kind !== 'evidence' && <span className="wc-port wc-port-out" aria-hidden="true" />}
                    <span className="wc-node-icon" aria-hidden="true"><Icon /></span>
                    <span className="wc-node-label">{label}</span>
                    <strong>{node.title}</strong>
                    {node.detail && <span className="wc-node-summary">{node.detail}</span>}
                  </Button>
                </li>
              )
            })}
          </ol>
        </div>
        <footer className="wc-map-footer">
          <span><LockKeyhole size={14} aria-hidden="true" /> Read-only map of vault records</span>
          <span>Agent not connected</span>
          {(!schedule || !evidence) && <span><i aria-hidden="true" /> Dashed link: record not indexed</span>}
        </footer>
      </div>
      <aside id={`${id}-details`} className="wc-details" aria-labelledby={`${id}-details-heading`}>
        <p className="sr-only" role="status">{selectedStage.label} selected.</p>
        <header className="wc-details-header">
          <span className="wc-node-icon" data-icon={stage} aria-hidden="true"><StageIcon /></span>
          <h3 id={`${id}-details-heading`}>{selectedStage.label} details</h3>
        </header>
        <dl>
          {stage === 'trigger' && (
            <>
              <div>
                <dt>Schedule in workflow note</dt>
                <dd>{schedule ?? 'No trigger or schedule was indexed for this workflow.'}</dd>
              </div>
              <div>
                <dt>Live scheduler state</dt>
                <dd>Unknown. This view reads vault notes, not the scheduler.</dd>
              </div>
            </>
          )}
          {stage === 'workflow' && (
            <>
              <div><dt>Owning project</dt><dd>{workflow.project}</dd></div>
              <div><dt>Status in workflow note</dt><dd>{status ?? 'No status was indexed.'}</dd></div>
              {!!workflow.steps?.length && <div><dt>Documented procedure</dt><dd>
                <ol className="list-decimal space-y-2 pl-5">
                  {workflow.steps.map((step, index) => <li key={`${index}:${step}`}>{noteField(step)}</li>)}
                </ol>
              </dd></div>}
            </>
          )}
          {stage === 'evidence' && (
            <>
              {runNote && <div><dt>Run note · <time dateTime={runNote.date}>{runNote.date}</time></dt><dd>{runNote.detail}</dd></div>}
              {(!runNote || lastRun) && (
                <div>
                  <dt>Last run in workflow note</dt>
                  <dd>{lastRun ?? 'No run evidence was indexed for this workflow.'}</dd>
                </div>
              )}
            </>
          )}
          <div><dt>{runNote && stage === 'evidence' ? 'Run note source' : 'Workflow note source'}</dt><dd className="mono">{sourcePath}</dd></div>
        </dl>
        <Button variant="outline" onClick={() => onOpenSource(sourcePath)}>
          <ExternalLink aria-hidden="true" /> Open in Obsidian
        </Button>
        {stage === 'evidence' && runNote && lastRun && (
          <Button variant="ghost" onClick={() => onOpenSource(workflow.path)}>
            <ExternalLink aria-hidden="true" /> Open workflow note
          </Button>
        )}
      </aside>
    </section>
  )
}

const views = [
  ['canvas', 'Canvas', Workflow],
  ['scripts', 'Scripts', ScrollText],
  ['schedules', 'Schedules', Clock3],
  ['history', 'Run History', History],
] as const

export function WorkflowCanvas(props: WorkflowCanvasProps) {
  const [view, setView] = useState('canvas')
  // A workflow chosen in global search must reveal the canvas, not a report.
  useEffect(() => setView('canvas'), [props.selectedPath, props.snapshot.vaultId])
  return (
    <Tabs.Root key={props.snapshot.vaultId} value={view} onValueChange={setView} className="wc-container">
      <Tabs.List className="wc-tabs" aria-label="Operations views">
        {views.map(([view, label, Icon]) => (
          <Tabs.Trigger key={view} value={view} className="button button-ghost">
            <Icon aria-hidden="true" />{label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value="canvas" forceMount hidden={view !== 'canvas'}>
        <Canvas {...props} />
      </Tabs.Content>
      {views.map(([view]) => view !== 'canvas' && (
        <Tabs.Content key={view} value={view}>
          <RecordPanel view={view} snapshot={props.snapshot} onOpenSource={props.onOpenSource} />
        </Tabs.Content>
      ))}
    </Tabs.Root>
  )
}

function Canvas({ snapshot, selectedPath, onSelect, onOpenSource }: WorkflowCanvasProps) {
  const [filter, setFilter] = useState('')
  const filterInput = useRef<HTMLInputElement>(null)
  const id = useId()
  const workflows = snapshot.workflows
  const workflow = workflows.find(item => item.path === selectedPath) ?? workflows[0]
  const query = filter.trim().toLocaleLowerCase()
  const visible = query ? workflows.filter(item => `${item.title} ${item.project}`.toLocaleLowerCase().includes(query)) : workflows

  if (!workflow) {
    return (
      <section className="wc-empty" aria-labelledby={`${id}-empty`}>
        <span className="wc-node-icon" data-icon="workflow" aria-hidden="true"><Workflow /></span>
        <h2 id={`${id}-empty`}>No workflows indexed</h2>
        <p>Workflow notes in the Machine workspace appear here after the vault is scanned.</p>
      </section>
    )
  }

  return (
    <div>
      <div className="wc-layout">
        <section className="wc-picker" aria-labelledby={`${id}-workflows`}>
          <header className="wc-picker-header">
            <h2 id={`${id}-workflows`}>Workflow index</h2>
            <Badge variant="outline" className="mono" aria-label={`${workflows.length} workflows indexed`}>{workflows.length}</Badge>
          </header>
          <div className="wc-filter">
            <Search size={16} aria-hidden="true" />
            <Input ref={filterInput} aria-label="Filter workflows by name or project" placeholder="Filter workflows" type="search"
              value={filter} onChange={event => setFilter(event.target.value)} />
          </div>
          <p className="sr-only" role="status">{query ? `${visible.length} matching workflows.` : `${workflows.length} workflows indexed.`}</p>
          {visible.length ? (
            <ul className="wc-picker-list" role="list">
              {visible.map(item => (
                <li key={item.path}>
                  <Button variant="ghost" className="wc-picker-row" aria-controls={`${id}-workspace`}
                    aria-current={item.path === workflow.path ? 'true' : undefined}
                    onClick={() => {
                      if (item.path !== selectedPath) onSelect({ kind: 'workflow', path: item.path })
                    }}>
                    <Workflow aria-hidden="true" />
                    <span><strong>{item.title}</strong><small>{item.project}</small></span>
                    <ChevronRight className="wc-picker-arrow" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="wc-picker-empty">
              <p>No matching workflows.</p>
              <Button variant="ghost" onClick={() => {
                setFilter('')
                filterInput.current?.focus()
              }}>Clear filter</Button>
            </div>
          )}
        </section>
        <WorkflowWorkspace key={workflow.path} id={`${id}-workspace`} workflow={workflow} runNote={findRunNote(snapshot, workflow)}
          onOpenSource={onOpenSource} />
      </div>
    </div>
  )
}
