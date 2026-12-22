# Talisman Vault design

Source: owner-approved VaultOS design system and six screens in the Obsidian Workspace Dashboard Stitch export (`17275664991079944293`). Talisman Vault is the product name.

## The Vault Keeper

The otter and vault dial share one compact silhouette. Soft saddle and tan shapes keep the otter friendly; concentric olive rings and a three-spoke wheel make the vault legible at a glance. A timber-charcoal tile keeps the palette consistent in either system appearance.

The original vector is `src/assets/vault-keeper.svg`. It is the rail and empty-state mark, and the macOS package derives its icon sizes from that same source. Keep the wordmark separate and allow it to carry the product name.

## Workspace

- Dark-first timber (`#15130C`) with parchment light mode (`#FFF9ED`). Use olive (`#BBCF7E` dark, `#52621E` light) for selected items and primary actions; saddle tones for project context. Pair status colors with words.
- Red Hat Display for headings, Commissioner for interface copy, Red Hat Mono for paths and time. Ship the fonts locally.
- Use a 56 px icon rail, 56 px command bar, 24 px content inset, compact four-column board, and a 320 px inspector on wide windows. Let columns reflow rather than squeezing cards. Use warm tonal layers and 1 px borders; focus rings must be distinguishable from selection.
- Compose Today from the Dashboard and Daily Briefing. Adapt Kanban to the Machine task statuses rather than the sample goals. Borrow the Graph inspector's source-first hierarchy. Preserve the Human/Machine distinction.
- Lead with page and record titles. Use the workspace switch, task status, project and date to carry context. Avoid decorative labels above headings.
- Build accessible controls with shadcn/ui primitives. Default to system appearance, supporting both Stitch palettes. WCAG 2.2 AA is the target; use keyboard-operable navigation and respect reduced motion.
