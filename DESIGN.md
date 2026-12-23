# Talisman Vault design

Source: owner-approved VaultOS design system and six screens in the Obsidian Workspace Dashboard Stitch export (`17275664991079944293`). Talisman Vault is the product name.

## The Vault Keeper

The otter and vault dial share one compact silhouette. Soft saddle and tan shapes keep the otter friendly; concentric olive rings and a three-spoke wheel make the vault legible at a glance. A timber-charcoal tile keeps the palette consistent in either system appearance.

The original vector is `src/assets/vault-keeper.svg`. It is the rail and empty-state mark, and the macOS package derives its icon sizes from that same source. Keep the wordmark separate and allow it to carry the product name.

## Workspace

At workspace widths under 640 px, show one Planner lane with a labeled selector and filtered counts. Keep the title and status controls before the card description. At wider sizes use three or five lanes. Keep keyboard Move available at every width.

On return, preserve the Planner lane and page position. Return focus to a visible card title when possible. Keep optional Machine manifest comparisons in a disclosure alongside graph coverage and label unverified inputs explicitly.

Keep project context and extra filters collapsible so the Planner opens on work. Use distinct labels for the scheduled day, deadline and goal target. In Library, give the document more width than the results at desktop sizes. Provide a direct keyboard return to the selected result. Keep unsupported views selectable so the reader can switch to a supported table. Graph lists expose the same indexed notes as the map, including isolates.

The desktop glass treatment and illustrated backgrounds are under separate visual review. This build retains the solid timber and parchment surfaces.

The [Stitch token reference](.stitch/DESIGN.md) records the implemented colors and typography. Use explicit confirmation language, clear progress when an operation ends, and keep the watch history selection count visible even when selected rows are filtered out.

- Dark-first timber (`#15130C`) with parchment light mode (`#FFF9ED`). Use olive (`#BBCF7E` dark, `#52621E` light) for selected items and primary actions; saddle tones for project context. Pair status colors with words.
- Red Hat Display for headings, Commissioner for interface copy, Red Hat Mono for paths and time. Ship the fonts locally.
- Use the attached Stitch **Solid / No Glass** dashboard and **Sidebar Layout** together: a 202 px labeled sidebar collapses to a 58 px rail, with a 56 px command bar and a 24 px content inset. Use opaque warm surfaces and subtle borders. On narrow windows, stack content and keep control names available to assistive technology.
- Settings can replace the sidebar with a centered island. At very short heights the island moves into the document flow to keep focused content clear.
- Desktop Glass is the default on supported Macs. Respect a saved Solid choice and force Solid for reduced transparency. Keep reading cards at least 96% opaque. Use native vibrancy for the desktop and renderer blur on navigation. Illustrated Glass uses bundled art or a resized local copy. Layered Glass combines artwork with desktop color.
- Use the six original JPEG pairs in `public/wallpapers`. Keep motion optional, pause decorative work on inactive windows and suppress depth motion for reduced motion. Keep the active workspace outlined in addition to its fill.
- Use VaultOS timing: 100 ms for state changes, 200 ms for entry, 140 ms for exit. Respect macOS reduced motion by default; reduced mode keeps status changes visible without spatial movement. Avoid decorative loops.
- Human Today starts with dated goals, topic tidbits and watched-today cards, then offers review and reading. Keep video browsing in Human and import health evidence in Machine. Use compact property chips for goal horizons and inherited topics, with visible labels and keyboard editing. Personal boards keep the keyboard Move control. The video reader uses a Radix dialog; About uses the Settings panels and disclosures with the Vault Keeper mark.
- Adapt Stitch **Control Center** with an n8n-inspired dotted canvas. The keyboard-selectable nodes show the documented trigger, the workflow and reported outcome with links to evidence. Use dashed edges for missing records. Never imply a live connection from a vault note.
- Compose Today from the Dashboard and Daily Briefing. Adapt Kanban to the Machine task statuses rather than the sample goals. Borrow the Graph inspector's source-first hierarchy. Preserve the Human/Machine distinction.
- Lead with page and record titles. Use the workspace switch, task status, project and date to carry context. Avoid decorative labels above headings.
- Build accessible controls with shadcn/ui primitives. Default to system appearance, supporting both Stitch palettes. WCAG 2.2 AA is the target; use keyboard-operable navigation and respect reduced motion.
