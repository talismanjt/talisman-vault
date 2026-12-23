---
name: Talisman Vault — Keystone
colors:
  background: '#15130C'
  surface: '#15130C'
  surface-container: '#1E1B14'
  surface-container-high: '#222018'
  on-surface: '#E8E2D6'
  on-surface-variant: '#C6C8B7'
  primary: '#BBCF7E'
  on-primary: '#283500'
  primary-container: '#2D321B'
  secondary: '#E8BF94'
  outline: '#797B6D'
  outline-variant: '#45483B'
  error: '#FFB597'
  inverse-surface: '#FFF9ED'
  inverse-primary: '#52621E'
rounded:
  DEFAULT: 8px
  sm: 6px
---
# Design System: Talisman Vault

Reading surfaces: pair a 40px Library search with three short collection choices. Keep the 20px desktop gutter between books and logs. Use 16px Commissioner prose at 1.7 line height with a 68ch measure. Collapse paths and properties. At widths below 1120px give the reader a single pane and a labelled return action.

## 1. Visual theme
The desktop workspace pairs dark timber with warm, clear type. Keystone, an olive V with a T cut out of its center, identifies the app in the navigation rail. Documents and task titles carry the most visual weight. Keep reading surfaces quiet and nearly opaque.

## 2. Color roles
Use light olive for the main action on dark timber and deep olive on parchment. In light mode use #FFF9ED for the page, #F9F3E6 for panels, #1E1B14 for text and #555648 for secondary text. In dark mode use the foundation tokens above. Saddle brown (#775935 light, #E8BF94 dark) identifies project context. Pair error and completion colors with words. Draw focus in blue (#274F9C light, #AFD4FF dark).

## 3. Type
Red Hat Display gives headings a compact, rounded silhouette. Page titles scale from 29 to 40 px at weight 760 and line height 1.16. Section titles use 16–22 px at weight 700. Commissioner carries the interface at 14 px with 1.5 line height. Red Hat Mono at 12 px is reserved for paths, code and times. Use proportional type for reading.

## 4. Components
Primary buttons are solid olive; secondary actions use thin borders and quiet utility controls have a transparent fill. Buttons use a 6 px radius, 34 px minimum height, 13 px semibold labels and 16 px icons. Use a visible 2 px focus outline with a 3 px gap. Give panels an 8 px radius and a fine edge. Use inset search fields, explicit labels and a clearly marked selected row.

Match the local shadcn/ui New York components. Use 34 px fields and actions by default and 40 px for prominent controls. Align each row across themes. Use plain text for totals. Below 640 px of workspace width, show a single Planner view picker. Keep Move visible beside status. Show active Library filters even with the five choices collapsed.

Use the same tab selection, search icon placement, error feedback and scrollable dialog frame in both workspaces. Keep the different Today layouts. Distinguish destructive actions by wording and color and start removal previews with Cancel focused.

## 5. Layout
Keep a 202 px labeled sidebar, collapsible to 58 px, a 56 px command bar and a 24 px inset. Content is capped at 1540 px. At 1120 px the current inspector sits beside the main area. At narrow widths bring reading content into view immediately and preserve a route back to the list. Respect reduced motion; existing state transitions use 100 ms, entry 200 ms and exit 140 ms.

## 6. Stitch review
Use Daily focus for Human Today and Agenda and preview for Machine Today. The owner approved the glass layout and Emerald Peaks illustration style. Keep desktop translucency around opaque reading surfaces. Use Solid when requested. Keep the compact Planner controls above the cards, with project context and extra filters collapsed. Distinguish project links on a card from the filter and the context selector. Keep an explicit keyboard path from the reader back to its result.

Keep the current screens separate from proposals. Lead Today with a useful next action. Show each workspace as its own full network and explain strong connections through links and shared neighbors. Frame a document with a readable title, concise properties, callouts and tables. Give the source view its own control. Use synthetic examples throughout.
