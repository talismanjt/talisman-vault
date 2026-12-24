import type { VaultSnapshot } from '../shared/contracts.js'
import type { BriefChange, BriefState, ExportedBrief } from '../shared/memory.js'
import { verifyBrief } from '../shared/handoff.js'
import { buildInventory } from './inventory.js'
import { resolveProjects } from './projects.js'
import { ProfileMemory } from './profile-memory.js'
import { validateVault } from './vault.js'

type Target = { root: string; snapshot: VaultSnapshot }
type Confirm = (project: string, markdown: string) => Promise<boolean>

export class ProjectBriefs {
  constructor(private readonly store: ProfileMemory, private readonly helper: string, private readonly copy: (text: string) => void) {}

  async read(vaultId: string, updated?: ExportedBrief[]): Promise<BriefState> {
    const briefs = updated ?? await this.store.briefs(vaultId)
    const command = ['node', this.helper, '--store', this.store.briefPath(vaultId)]
    const configuration = JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      mcp: { servers: { talisman: { type: 'local', protocol: 'legacy', command } } },
    }, null, 2)
    return { vaultId, briefs, configuration }
  }

  async change({ root, snapshot }: Target, input: BriefChange, confirm: Confirm): Promise<BriefState | 'copied' | null> {
    const { vaultId } = snapshot
    const invalid = new Error('Check the selected project and preview.')
    if (!input || typeof input !== 'object') throw invalid
    // Revocation remains available even if the original project has disappeared.
    if (input.kind === 'revoke') return this.read(vaultId, await this.store.revoke(vaultId, input.id))
    if (input.kind === 'copy-config') {
      const state = await this.read(vaultId)
      if (!state.briefs.length) throw new Error('Share a project brief first.')
      this.copy(state.configuration)
      return state
    }
    if (input.kind !== 'copy' && input.kind !== 'export') throw invalid
    const { project, sections, markdown, previousId } = input
    if (!verifyBrief(snapshot, project, sections, markdown)) throw invalid
    if (input.kind === 'export' && !await confirm(project, markdown)) return null

    // Check the exact selection again after confirmation, against a fresh,
    // read-only Machine project inventory. No recovery or reference traversal.
    let verified = false
    try {
      if (await validateVault(root) !== root) throw invalid
      const inventory = await buildInventory(root, true)
      const projects = await resolveProjects(inventory, [])
      const machineNotes = Array.from(inventory.documents.values(), item => item.record)
      verified = verifyBrief({ ...projects, machineNotes, diagnostics: inventory.diagnostics }, project, sections, markdown)
    } catch { /* A changed or unavailable project must not publish stale content. */ }
    if (!verified) throw new Error('The project changed or is unavailable. Refresh the vault and review the brief again.')
    if (input.kind === 'copy') {
      this.copy(markdown)
      return 'copied'
    }
    return this.read(vaultId, await this.store.publish(vaultId, project, markdown, previousId))
  }
}
