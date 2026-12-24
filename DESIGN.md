# Talisman Vault design

Source: owner-approved VaultOS design system and six screens in the Obsidian Workspace Dashboard Stitch export (`17275664991079944293`). Talisman Vault is the product name.

## Today and Memory

Give one action the strongest emphasis. Show the reason and source before the button. Keep the Headland illustration clear of the text and reduce it at narrow widths. Offer capture and search immediately below, followed by up to three distinct ways to resume. Keep the full dashboard one action away.

In search, pair a highlighted passage with its workspace, path and heading. Keep expansion to the other workspace explicit. Preserve the query, page and focused result on return. In Memory, use text for review state and date. Name the local save destination and show the linked path before saving.

In a handoff, keep the section choices, selected count and exact Markdown together. Separate copying from persistent sharing. Identify the vault when revoking access from Settings. Support compact widths, keyboard return, visible retry and cancellation in every dialog.

## Machine project directory

Lead with Coding Projects. Keep other projects one disclosure away. Show purpose and open and blocked totals alongside each name. Keep the project selector visible across Kanban and To-dos. Put completed work and context links behind disclosures so recent work stays in reach. Use native keyboard controls, text status labels and a destination preview before saving.

## Software Update

Show the running and public versions together. Give the next available action visual priority. Keep the download size, progress and Cancel control together. Explain verification failures and offer retry. Pair **Show in Finder** with installation and rollback instructions. Keep developer source tools collapsed.

## Human → Videos

Keep the view switch, search, sort, layout and More together. Underline the active view and use a single olive fill for the selected subject. Let search take a full line in narrow windows. Put secondary filters behind one button with a count. Keep selection optional and the dated trash button beside the bookmark in Watch history.

The reader pairs a 16:9 image or privacy placeholder with metadata and a saved excerpt. Give **My take** a labeled opinion field and a separate Save action. Confirm before discarding edits.

## Keystone

An olive V surrounds a T cut into a timber tile. Keep the broad shoulders, rounded foot and open space around the T. Check the cutout at 16 and 32 px in both appearances. Keep the Talisman Vault wordmark separate.

`src/assets/talisman.svg` is the source for the navigation rail, empty state, Appearance, About, favicon, README and macOS icon set. Adjacent product names carry the accessible label. Preserve the silhouette in monochrome.

## Shared controls

Use the local [shadcn/ui](https://ui.shadcn.com/docs/components) New York components with the VaultOS palette. Standard actions and fields are 34 px, with 16 px icons. Prominent controls are 40 px. Align controls in the same row. Preserve the visible focus outline across materials. Use plain text for counts and reserve solid olive for primary actions and selections.

Use Tabs for panels, ToggleGroup for related choices and SearchField for search. Keep selected text and its outline visible. Use the shared dialog surface, with a named title and a safe initial focus target for destructive actions. Let long labels wrap in lists and allow dialog contents to scroll at high zoom. Keep native file selection and range sliders in Appearance.

The Planner view group uses one keyboard stop with arrow navigation and Space to choose. Below 640 px of workspace width the same value appears in a native select. Keep Move explicit. In Library, keep scope, sorting and search beside a Filters disclosure. Active filter names and removal controls remain available when collapsed.

## Reading

The Human Library opening view leads with full-index search, three destinations, bookmarks and at most five recent notes. Collection results lead with a title and one useful detail. Reveal file paths for duplicate titles or on request. The reader uses 16px text at 1.7 line height, up to 68 characters per line, with a separate disclosure for file details.

Learning pairs a two-fifths reading list with a three-fifths session history. Use the olive action for logging in Obsidian. Distinguish uncertain links in words. Below 1120px, show one pane at a time with a visible return action. Restore keyboard focus to the originating row.

## Knowledge graph

Closing the evidence drawer keeps the route visible. Place Show path and Clear path together at the upper left so the map can be explored at compact widths. Return keyboard focus to the selected List result after reading.

Use a rounded cloud on near-black `#101010` or parchment `#fffdf7` with a subtle 24 px grid. Stack Fit, Center, zoom and Legend at lower left and collapse them into a row on compact maps. Start with details closed. Below 800 px, overlay the drawer and keep the covered stage out of keyboard navigation.

Scale rings by connection count. Use a single rim for isolated notes and a second fine edge for linked notes. Human uses teal and violet by first tag; Machine uses blue, cyan and amber by project. Reserve bright lines for inspection and routes. At Fit, reveal a title on hover or keyboard exploration. Show link direction in text and retain List.

The selected note is the one exception to the decorative motion rule. Two points travel along tilted ellipses. Keep the marker still in Minimal, Off, reduced motion and power saving. Pause on request, when inactive and when the selection leaves the viewport. Never animate note positions.

## Workspace

At workspace widths under 640 px, show one Planner lane with a labeled selector and filtered counts. Keep the title and status controls before the card description. At wider sizes use three or five lanes. Keep keyboard Move available at every width.

Put the lane count beside the status and the add action at the right. Start Planner cards with an editable title, grip and completion control. Give the saved `.md` and the linked source separate actions. Let a quick title expand into the full editor. Keep the saved path selectable and offer a way back to a result hidden by filters. Machine Kanban uses the same confirmation and compact lane picker. Preview the project folder and index link before creating a task.

After a rejected task move, announce the conflict and return keyboard focus to **Move** as the form unlocks. After a quick Planner save, focus the saved title or **Show saved card** if filtered out. Respect any new focus the user chose during the save.

On return, preserve the Planner lane and page position. Return focus to a visible card title when possible. Keep optional Machine manifest comparisons in a disclosure alongside graph coverage and label unverified inputs explicitly.

Keep project context and extra filters collapsible so the Planner opens on work. Use distinct labels for the scheduled day, deadline and goal target. In Library, give the document more width than the results at desktop sizes. Provide a direct keyboard return to the selected result. Keep unsupported views selectable so the reader can switch to a supported table. Graph lists expose the same indexed notes as the map, including isolates.

Keep offline help searchable and readable without artwork. Use headings, lists and keyboard focus to guide the reader through each task. Keep temporary GitHub codes visible only during an active browser handoff.

The [Stitch token reference](.stitch/DESIGN.md) records the implemented colors and typography. Use explicit confirmation language, clear progress when an operation ends, and keep the watch history selection count visible even when selected rows are filtered out.

- Dark-first timber (`#15130C`) with parchment light mode (`#FFF9ED`). Use olive (`#BBCF7E` dark, `#52621E` light) for selected items and primary actions; saddle tones for project context. Pair status colors with words.
- Red Hat Display for headings, Commissioner for interface copy, Red Hat Mono for paths and time. Ship the fonts locally.
- Use the attached Stitch **Solid / No Glass** dashboard and **Sidebar Layout** together: a 202 px labeled sidebar collapses to a 58 px rail, with a 56 px command bar and a 24 px content inset. Use opaque warm surfaces and subtle borders. On narrow windows, stack content and keep control names available to assistive technology.
- Settings can replace the sidebar with a centered island. At very short heights the island moves into the document flow to keep focused content clear.
- Desktop Glass is the default on supported Macs and uses native vibrancy. Respect a saved Solid choice and force Solid for reduced transparency. Keep reading cards at least 96% opaque. Illustrated and Layered Glass use bundled art or a resized local copy over an opaque base. Layered Glass blends the artwork more softly. Blur navigation within the renderer.
- Use the six original JPEG pairs in `public/wallpapers`. Keep motion optional, pause decorative work on inactive windows and suppress depth motion for reduced motion. Keep the active workspace outlined in addition to its fill.
- Use VaultOS timing: 100 ms for state changes, 200 ms for entry, 140 ms for exit. Respect macOS reduced motion by default; reduced mode keeps status changes visible without spatial movement. Avoid decorative loops.
- Human Today starts with dated goals, topic tidbits and watched-today cards, then offers review and reading. Keep video browsing in Human and import health evidence in Machine. Use compact property chips for goal horizons and inherited topics, with visible labels and keyboard editing. Personal boards keep the keyboard Move control. The video reader uses a Radix dialog; About uses the Settings panels and disclosures with the Keystone mark.
- Adapt Stitch **Control Center** with an n8n-inspired dotted canvas. The keyboard-selectable nodes show the documented trigger, the workflow and reported outcome with links to evidence. Use dashed edges for missing records. Never imply a live connection from a vault note.
- Compose Today from the Dashboard and Daily Briefing. Adapt Kanban to the Machine task statuses rather than the sample goals. Borrow the Graph inspector's source-first hierarchy. Preserve the Human/Machine distinction.
- Lead with page and record titles. Use the workspace switch, task status, project and date to carry context. Avoid decorative labels above headings.
- Build accessible controls with shadcn/ui primitives. Default to system appearance, supporting both Stitch palettes. WCAG 2.2 AA is the target; use keyboard-operable navigation and respect reduced motion.
