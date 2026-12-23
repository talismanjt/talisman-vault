import { mkdir, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { stringify } from 'yaml'

export const zone = 'Asia/Manila'
export const instant = '2026-09-16T09:15:00+08:00'
export const trail = 'Cedar Ridge trail'
export const fieldTrip = 'Walk the Cedar Ridge trail'
export const followUp = 'Draw the trail map'
export const mapTask = 'Review the trail map'
const notePath = title => `00 Human/6 - Main Notes/${title}.md`
const day = number => `2026-09-${number}`

// All links resolve within this disposable vault. Do not copy a connected vault
// or the fault-injection examples from the desktop test suite into the gallery.
const trailNotes = `Follow the creek to the old stone bridge. Turn uphill through the cedars and look for the saddle just below the ridge.

> [!tip] Sketch from the saddle. The whole valley fits on one page.

## Route at a glance

| Waypoint | Distance | Field notes |
| --- | --- | --- |
| [[Stone bridge]] | 1.2 km | Listen for the creek |
| [[Fern hollow]] | 2.8 km | Sketch the canopy |
| [[North lookout]] | 4.6 km | Mark the skyline |

## Back at the desk

Use the [[Contour lines]] and [[Ridge sketches]] to draw the trail map. Compare it with the [[Valley survey]] before printing.`

// Reciprocal paths and cross-links give the focused graph real neighbors.
const notes = [
  ['Stone bridge', 'Wayfinding', 'Two basalt arches carry the footpath across the creek.', ['Fern hollow', 'Creek crossing']],
  ['Fern hollow', 'Botany', 'Look for the pale tips of new fronds in the shade.', ['Cedar grove', 'Canopy study']],
  ['North lookout', 'Sketching', 'Block in the skyline before drawing individual trees.', ['Ridge sketches', 'West saddle']],
  ['Contour lines', 'Cartography', 'Close contours mark steep ground.', ['Valley survey', 'Map legend']],
  ['Ridge sketches', 'Sketching', 'Leave the paper bare where the morning mist gathers.', ['West saddle', 'Light studies']],
  ['Valley survey', 'Cartography', 'Align the valley floor with the creek before tracing the ridge.', ['Map legend', 'Creek crossing']],
  ['Canopy study', 'Botany', 'Trace the gaps between branches.', ['Cedar grove']],
  ['Cedar grove', 'Botany', 'Tall cedars line the sheltered slope.', ['Fern hollow']],
  ['Creek crossing', 'Wayfinding', 'The footbridge is just beyond the bend in the water.', ['Stone bridge']],
  ['Light studies', 'Sketching', 'Keep three washes ready for the distant hills.', ['North lookout']],
  ['Map legend', 'Cartography', 'Use a solid line for the trail and a dotted line for the spur.', ['Contour lines']],
  ['West saddle', 'Wayfinding', 'From the saddle, a narrow spur leads to the viewpoint.', ['North lookout']],
]

const cards = [
  [fieldTrip, 'Active', 16, '09:00', 180, { priority: 'High', kind: 'Goal', source: notePath(trail), topicTags: ['Wayfinding', 'Sketching'] },
    'Sketch the valley from the north lookout and mark the turn by the stone bridge.'],
  [followUp, 'Planned', 17, '08:30', 120, { source: notePath(trail) }],
  ['Trace the creek', 'Done', 14, '08:30', 90],
  ['Study contours', 'Done', 15, '11:30', 120, { goalDate: day(16) }],
  ['Ink the skyline', 'Planned', 18, '12:30', 120],
  ['Scout west spur', 'Waiting', 19, '09:30', 150],
  ['Print first proof', 'Waiting', 20, '11:00', 90],
  ['Test map folds', 'Inbox', null, null, 30],
  ['Compare pencils', 'Inbox', null, null, 45, { kind: 'Want' }],
]

// Fictional books and tiny original jackets, served entirely by Playwright.
export const books = [
  { title: 'The Shape of a Valley', author: 'Mira Vale', genre: 'Landscapes', tag: 'Cartography', color: '#93bfc0', ink: '#1f4543' },
  { title: 'Drawing the Hills in Ink', author: 'Kit Rowan', genre: 'Drawing', tag: 'Sketching', color: '#efae74', ink: '#522423' },
]

export function jacket({ color, ink, tag }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="156" height="234" viewBox="0 0 156 234">
    <rect width="156" height="234" fill="${color}"/>
    <circle cx="97" cy="83" r="34" fill="#fff3cc"/>
    <path d="M0 87L32 74 84 126 156 86V234H0Z" fill="${ink}" opacity=".45"/>
    <path d="M0 141L55 105 111 151 156 135V234H0Z" fill="${ink}"/>
    <path d="M39 234Q120 198 75 178Q53 166 97 151Q65 166 87 176Q141 197 91 234" fill="${color}"/>
    <text x="78" y="29" font-family="Georgia" font-size="19" text-anchor="middle" fill="${ink}">${tag}</text>
    <path d="M6 0V234" stroke="#000" stroke-opacity=".15" stroke-width="7"/>
  </svg>`
}

const tasks = {
  Now: [mapTask, 'Verify creek crossings', 'Label the viewpoints'],
  Next: ['Set the cover type', 'Proof the index', 'Export the pocket guide'],
  Blocked: ['Confirm print date', 'Check paper samples'],
  Done: ['Trace the ridgeline', 'Scan the sketches', 'Choose a map scale'],
}

export async function createFieldGuide(directory) {
  const root = join(directory, 'Field Guide')
  async function write(path, body, properties) {
    const file = join(root, path)
    await mkdir(dirname(file), { recursive: true })
    const metadata = properties ? `---\n${stringify(properties)}---\n` : ''
    await writeFile(file, `${metadata}${body}\n`, { flag: 'wx' })
    const stamp = new Date(instant)
    await utimes(file, stamp, stamp)
  }
  await write(notePath(trail), trailNotes, { status: 'In progress' })
  for (const [title, topic, text, links] of notes) {
    const related = [trail, ...links].map(label => `[[${label}]]`).join(' · ')
    await write(notePath(title), `${text}\n\n${related}`, { tags: [topic] })
  }
  for (const { title, author, genre, tag } of books) {
    await write(`00 Human/2 - Source Material/Books/Non-fiction/${title}.md`,
      `**Author:** ${author}\n\nReading notes for [[Ridge sketches]].`, { status: 'Reading', genre, tags: [tag] })
  }
  const intelligence = '01 Machine/Projects/Machine Intelligence'
  await write(`${intelligence}/Context.md`, '# Machine Intelligence\n\nReview prompts for the Field Guide.')
  await write(`${intelligence}/Cards/Terrain.md`,
    `# What do closely spaced contours tell you?\n\nSource: [[${notePath('Contour lines')}|Contour lines]]\n\n> [!question]- Reveal answer\n> A steep slope. Look for wider gaps to find an easier climb.`, { due: day(16) })
  await write(`${intelligence}/Briefs/${day(16)}.md`,
    `# Daily brief\n\n## Review due\n- [[${intelligence}/Cards/Terrain.md|Reading terrain]]`, { date: day(16) })

  for (const [index, [title, status, date, scheduledTime, estimateMinutes, props, body]] of cards.entries()) {
    const id = `1a323514-8ac2-4be3-a0b7-${String(index).padStart(12, '0')}`
    await write(`01 Machine/Planner/Human/${id}.md`, body ?? '', {
      planner: true, title, kind: 'Task', status, priority: '', source: '', due: '', estimateMinutes,
      ...(date && { scheduledDay: day(date), scheduledTime, timeZone: zone }), ...props,
    })
  }

  const project = '01 Machine/Projects/Field Guide'
  await write(`${project}/Context.md`, '# Field Guide\n\nA pocket atlas of the Cedar Ridge trail.')
  let index = ''
  for (const [status, titles] of Object.entries(tasks)) {
    index += `\n## ${status}\n`
    for (const title of titles) {
      index += `- [[Tasks/${title}]]\n`
      const detail = title === mapTask ? 'Check the first proof.' : ''
      await write(`${project}/Tasks/${title}.md`, `# ${title}\n\n${detail}`, { project: 'Field Guide', kind: 'task', status })
    }
  }
  await write(`${project}/Tasks.md`, index)
  await write('01 Machine/Workflows/Field Guide/README.md', `# Map proofing

- **Status:** Manually verified
- **Owning project:** [[${project}/Context|Field Guide]]
- **Last run:** ${day(15)} — contour check

Compare the route against the field notes before each print run.`)
  return root
}
