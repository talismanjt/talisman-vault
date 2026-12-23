import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

export const taskPath = '01 Machine/Projects/Notebook/Tasks/Nested/Check café #1 50%.md'
export const taskTitle = 'Check the notebook import'
export const humanPath = '00 Human/6 - Main Notes/Practice.md'
export const fixtureNotes = {
  [taskPath]: `---\nproject: Notebook\nkind: task\nstatus: Now\n---\n# ${taskTitle}\n\nVerify the source and record the result.`,
  '01 Machine/Projects/Notebook/Context.md': '# Notebook',
  '01 Machine/Projects/Notebook/Tasks.md': '## Next\n- [[Tasks/Nested/Check café #1 50%|Stale index alias]]\n## Now\n- [[Tasks/Other task]]',
  '01 Machine/Projects/Notebook/Tasks/Other task.md': '---\nproject: Notebook\nkind: task\nstatus: Now\n---\n# Other task',
  '01 Machine/Projects/Notebook/Tasks/Waiting.md': '---\nproject: Notebook\nkind: task\nstatus: "Blocked / needs owner"\n---\n# Waiting for review',
  '01 Machine/Workflows/Notebook/README.md': '# Notebook workflow\n\n- **Status:** Manually verified\n- **Owning project:** [[01 Machine/Projects/Notebook/Context|Notebook]]\n- **Last run:** 2026-12-22 — dry run\n\nRun at the top of each hour in Asia/Manila.',
  [humanPath]: '# Practice\n\nA read-only note.',
  '01 Machine/Outputs/2026-12-22 YouTube/Watch Log.md': '# Watch log\n\n- [[00 Human/2 - Source Material/Videos/YouTube/Practice video|Practice video]] · #youtube/piano',
  '00 Human/2 - Source Material/Videos/YouTube/Practice video.md': '# Practice video\n\nTags: [[Music]], [[Practice]]\n**Creator:** Demo Teacher\n**Video link:** https://www.youtube.com/watch?v=0123456789A\n\n## What stood out?\nPractise slowly before increasing the tempo.',
  '00 Human/2 - Source Material/Books/Non-fiction/001 - Practice book.md': '---\nstatus: Reading\ngenre: "[[Practice]]"\n---\nTags: [[Music]]\n**Author:** Fixture Author\n\nA book used by the synthetic vault.',
  '00 Human/2 - Source Material/Books/Non-fiction/002 - Up next book.md': '---\nstatus: Unread\n---\n**Author:** Another Author\n',
  '00 Human/2 - Source Material/Books/Reading Logs/Practice book/001 - log.md': '---\nstatus: Reading\n---\n# Reading log\n',
  '01 Machine/Projects/Machine Intelligence/Briefs/2026-12-22.md': '---\ndate: "2026-12-22"\n---\n# Daily brief\n\n## Review due\n- [[01 Machine/Projects/Machine Intelligence/Cards/First|Review one thing]]',
  '01 Machine/Projects/Machine Intelligence/Cards/First.md': '# Review one thing\n\nRecall the prior result.',
}

export async function createVault() {
  const root = await mkdtemp(join(tmpdir(), 'talisman-test-'))
  for (const [path, content] of Object.entries(fixtureNotes)) {
    const target = join(root, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
  return root
}
