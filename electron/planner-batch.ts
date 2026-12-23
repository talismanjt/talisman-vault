import { isDeepStrictEqual } from 'node:util'
import { isMap, isScalar, parseDocument } from 'yaml'
import type { PlanningBatchChange, PlanningBatchItem, PlanningBatchReceipt, PlanningRecord, PlanningWorkspace } from '../shared/contracts.js'
import { parsePlanningDraft, planningBody } from './planning.js'
import { readBatchHistory, storeBatch } from './planner-recovery.js'

function card(text: string) {
  const note = /^(---[ \t]*\r?\n)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!note) throw new Error('Invalid planner note.')
  const doc = parseDocument(note[2])
  if (doc.errors.length || !isMap(doc.contents) || doc.get('planner') !== true) throw new Error('Invalid planner note.')
  const fields = doc.toJS({ maxAliasCount: 0 })
  const draft = { ...fields, body: planningBody(text) }
  for (const key of ['scheduledDay', 'horizon', 'goalDate', 'topicTags']) {
    if (draft[key] === '' || draft[key] === null) delete draft[key]
  }
  parsePlanningDraft(draft)
  return { fields, map: doc.contents, offset: note[1].length, newline: note[1].endsWith('\r\n') ? '\r\n' : '\n' }
}

// Replace only the target scalar, not a re-serialized approximation of the
// note. Unknown properties can contain e.g. large numbers, tags and comments.
export function patchCard(text: string, change: PlanningBatchChange) {
  const { fields, map, offset, newline } = card(text)
  if ('scheduledDay' in change && fields.recurrence !== undefined) {
    throw new Error('Open the card editor to reschedule a recurring card.')
  }
  const key = 'status' in change ? 'status' : 'scheduledDay'
  const value = 'status' in change ? change.status : change.scheduledDay
  if (fields[key] === value) return text
  const node = map.get(key, true)
  const unsafe = () => new Error('This card’s formatting cannot be changed safely in bulk.')
  let next: string
  if (node === undefined && map.range) {
    const start = offset + map.range[0]
    const at = map.flow ? start + 1 : start
    const indent = text.slice(text.lastIndexOf('\n', start - 1) + 1, start)
    const separator = map.flow ? ', ' : newline + indent
    next = text.slice(0, at) + `${key}: ${value}` + separator + text.slice(at)
  } else {
    if (!isScalar(node) || !node.range || node.type === 'BLOCK_FOLDED' || node.type === 'BLOCK_LITERAL') throw unsafe()
    const [start, end] = node.range
    const replacement = start === end ? ` ${value} ` : value
    next = text.slice(0, offset + start) + replacement + text.slice(offset + end)
  }
  // Includes the exact wall-time check on the destination day, in the
  // card's own time zone. A gap or fold rejects the entire selection.
  const updated = card(next)
  if (!isDeepStrictEqual(updated.fields, { ...fields, ...change }) || planningBody(next) !== planningBody(text)) throw unsafe()
  return next
}

export async function changeBatch(root: string, workspace: PlanningWorkspace, items: PlanningBatchItem[],
  change: PlanningBatchChange): Promise<PlanningBatchItem[]> {
  return storeBatch(root, workspace, { items, change }, patchCard)
}

export async function undoBatch(root: string, workspace: PlanningWorkspace, batchId: string,
  receiptRevision: string, records: readonly PlanningRecord[]): Promise<PlanningBatchItem[]> {
  return storeBatch(root, workspace, { batchId, receiptRevision, records }, patchCard)
}

export async function batchHistory(root: string, workspace: PlanningWorkspace): Promise<PlanningBatchReceipt[]> {
  return readBatchHistory(root, workspace)
}
