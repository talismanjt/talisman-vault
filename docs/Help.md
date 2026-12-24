# Talisman Vault help

## Contents

- [Connect your vault](#connect-your-vault)
- [Choose a focus and find a note](#choose-a-focus-and-find-a-note)
- [Capture and review thoughts](#capture-and-review-thoughts)
- [Read and edit in Obsidian](#read-and-edit-in-obsidian)
- [Log a reading session](#log-a-reading-session)
- [Plan a follow-up](#plan-a-follow-up)
- [Schedule work and reminders](#schedule-work-and-reminders)
- [Review and undo changes](#review-and-undo-changes)
- [Explore the knowledge graph](#explore-the-knowledge-graph)
- [Check project progress](#check-project-progress)
- [Share a project handoff](#share-a-project-handoff)
- [Manage videos and watch history](#manage-videos-and-watch-history)
- [Back up and recover](#back-up-and-recover)
- [Adjust appearance and privacy](#adjust-appearance-and-privacy)
- [Connect GitHub](#connect-github)
- [Install and update](#install-and-update)
- [Troubleshoot missing content](#troubleshoot-missing-content)

## Connect your vault

1. To use your own vault, check that it contains `00 Human` and `01 Machine` at its top level. Choose **Connect vault** and select the folder containing both.
2. To explore fictional notes instead, choose **Try a starter vault** on the welcome screen or in **Settings → Vault & Sync**. Pick a private folder outside any vault. Talisman creates and connects to a new `Talisman Starter` folder. If it already exists, connect to that copy or choose another parent.
3. In the starter, open **Human → Today → Read note**. Follow **West wall at dusk**. Switch to **Machine → Today** to see the field test. In Obsidian, use **Open folder as vault** on the same copy.

The app leaves original Human notes untouched. It saves editable Planner cards as separate Markdown files in `01 Machine/Planner`. If you chose the wrong folder, open **Settings → Vault & Sync → Choose vault**. Back up your vault before making changes.

## Choose a focus and find a note

- **Today** leads with a suggested action, its reason and source. Look below it to resume recent work. Choose **Full dashboard** for the expanded view or **Simple view** to switch back. Each workspace remembers your choice for this vault.
- In the full **Human** dashboard, browse reading and topics or reveal a review answer before grading it. In the full **Machine** dashboard, change the date to inspect work and the records behind it.
- Press `⌘K` to search this workspace. Try `"amber sundials"` in the starter. Use double quotes for a phrase, or type `>` for actions such as `> review`. Search checks titles, paths, details and indexed text locally.
- Press `Enter` for the first match or use the arrow keys to choose one. **Show more results** reveals another 30. From a note, **Back to search** restores the query and your place. Press `Esc` to dismiss search.
- Choose **Include Machine notes** or **Include Human notes** to widen this search. Opening a match switches to its workspace. The other workspace’s private thoughts and Planner cards stay out of the results.
- Press `⌘N` to capture a card in the current workspace. Press `⌘,` for Settings. You can read this guide in **About** even with no vault connected.
- In Settings, use Up and Down when the sections run down the side. Use Left and Right when they run across the top. Home and End jump to the first and last sections.

## Capture and review thoughts

1. Press `⌘⇧M` or choose **Capture thought**. Type what you want to remember and press `⌘Enter` or **Save thought**. If saving fails, keep the window open while you retry or copy your draft somewhere safe.
2. To remember a source, open a note and choose **Save to Memory**. Select text in the preview first or start with the matching passage or title. Check the text and path. **Remove link** saves just the thought.
3. In **Memory → Review**, choose **Keep** to file it under **Kept** or **Tomorrow** to put it under **Later** until this time tomorrow. **Review again** brings it back now. Search **All saved** by text or source.
4. On a thought linked to a Human note or Machine project note, choose **Plan a follow-up**. Check the source and heading in the draft. Saving writes a new card to Machine. Private thought text stays out of the draft.

Memory stores up to 2,000 thoughts per workspace and 4,000 characters per thought. **Delete thought** permanently removes that entry. The source stays intact. If a source moves, the thought keeps its saved text and original path.

Thoughts are plain text in this Mac’s app profile, separate for each workspace and vault location. Moving or renaming the vault can make its Memory appear empty. Reconnect at the original location to recover access. Protect your account and back up the profile separately. Never put credentials in Memory.

## Read and edit in Obsidian

1. In **Human → Library**, search all notes or choose **Source materials**, **My notes** or **All notes**. Choose a source collection to narrow the search. In results, expand **Filters** to refine your selection or show paths. Saved searches, bookmarks and recent opens stay on this Mac for the current vault.
2. Select a note. Expand **File details** for the path and properties. Follow links, inspect backlinks or use **Source** to read the indexed Markdown. **Back** returns through the notes you visited.
3. For a Human Markdown note, choose **Edit in Obsidian**. Save your changes there. Return and choose **Check for changes** if the preview still looks old.

Create new Human notes in Obsidian. Refresh the index after saving. Previews support a subset of Markdown, embedded notes and Base tables. Load supported local images on demand. Open the original in Obsidian for unsupported views, complex embeds or a truncated preview.

## Log a reading session

1. Open **Human → Learning**. Choose a book or open **All logs** to browse every session. From Today, **Continue reading** opens the book’s history. In Library, choose **Open in Learning** from a book preview.
2. Choose **Log reading in Obsidian**. This opens the selected book. In editing mode, press `⌘⇧J` if assigned to **Daily Reading**, or run your configured Daily Reading command. Enter pages and reflections in the new note. Save it in Obsidian. Set book status yourself.
3. Return to Learning. Choose **View log** when a new linked note appears. Use **Check again** if the file is still syncing. To revise a previous session, use its **Edit in Obsidian** action.

Without the command, create a Markdown note under `00 Human/2 - Source Material/Books/Reading Logs` in Obsidian. Start the body with a link to the book. Add a `date` property in YYYY-MM-DD format and an optional `pages` property such as `42–58`. Logs with unclear links stay in **All logs**. A folder-only match is labelled separately.

## Plan a follow-up

1. Open a Human note or a Machine project task. Choose **Plan a follow-up**.
2. Give the card a concrete action, such as “Check the trail map.” Keep the source link so you can return to the original.
3. Save the card and open **Planner**. Use **Board** to change status or **Agenda** to see what is due.

To start from the board, choose **+** in a lane, type a title and press **Enter**. **More details** keeps the title and opens the editor. Use **Steps** on the card to check off an item. Select the title to edit the whole card. If a filter hides your new card, choose **Show saved card** to see it while keeping the filter.

**Find the file in Obsidian.** Human cards live in `01 Machine/Planner/Human/` and Machine cards in `01 Machine/Planner/Machine/`. Each gets a unique `.md` filename, even when two titles match. New cards include the title as an Obsidian alias. Choose **Open card in Obsidian** after saving or use **.md** on the card later. The source link opens the original note.

The card and its source have separate statuses. Moving the card leaves the original task and checkboxes intact. The project selector shows context; assign a project on the card itself. In a narrow window, choose a view beside search and use **Show lane** on the board. Choose a card’s destination status, then press **Move**. On a wide board, you can also drag by the grip. **Undo move** returns the card to its previous lane.

## Schedule work and reminders

1. In **Week** or **Month**, choose a day for an unscheduled card, or set the schedule in its editor. A scheduled day is when you plan to work. Moving it keeps the deadline and goal target intact.
2. Add a time, time zone and estimate to see overlaps and workload warnings. Choose a different time if a daylight-saving change skips or repeats the one you entered.
3. Use **Repeating work** to complete, move or skip one date. **Moving the card to Done ends the entire series.**

For alerts, allow Talisman Vault in macOS System Settings → Notifications, enable reminders in **Settings → Notifications** and check quiet hours. Keep the app open for timely alerts. It checks again on launch. Notifications omit note text and titles.

## Review and undo changes

- Start in **Review** to find overdue or blocked work. Use **Timeline** to compare dates and **Portfolio** to inspect goals, dependencies and milestones.
- In **List** or **Review**, select up to 100 cards. Preview every affected card, including any hidden by filters. Confirm only the changes you intend. Handle repeating dates separately in **Repeating work**.
- Open **Batch history** to preview an Undo. If someone has changed a card since the batch, refresh and inspect the newer version before deciding what to do.
- To recover an individual card, open **Recently removed** and choose **Restore**. Recovery works after a restart if the archive is intact and the original location is free.

Keep `01 Machine/Planner/Archive` and `.recovery` together. Starting in 2.15.0, new backup copies use `.md.txt` so Obsidian can find the current card by title without listing its previous revisions as notes. Existing `.md` backups stay in place. Use 2.15.0 or later to restore new removals or undo new batches.

## Explore the knowledge graph

Open **Knowledge graph** to see the current workspace. Choose **Show in graph** from a Library note or indexed Kanban task to start with its direct links. Each additional hop reveals one more layer. **Full map** clears the focus and filters.

- Each ring is one note. Double rings have links in this workspace. The faint squares are decoration. Hover to see a title and direct links, or zoom in for more labels.
- Select a ring to mark it with two orbits. **Pause orbit** keeps the marker still. It also stays still with Reduce Motion, Minimal motion, Motion off or power saving. **Clear selection** removes it.
- Drag empty space to pan or drag a ring to move it. Scroll or pinch to zoom. **Fit** shows the map. **Center** brings the selected note or map center into view at the same zoom. **Expand graph** hides navigation. Escape closes the panel, exits expanded view, then clears selection.
- Use **List** for every matching note, including notes with no links. With the map focused, use arrows to pan, `+` or `-` to zoom, `0` or `Z` to fit, `C` to center, `[` or `]` to move between visible rings and Enter to select.
- Search the visible notes by name, path, alias or tag. Select **Focus here** to explore a note. **Filters** controls folders, tags, labels and group colors. **Legend** shows the first tags in Human or projects in Machine.
- Choose **Find a path** and pick two notes. Arrows show the actual link direction. A backlink follows that link in reverse. If a filter hides a step, try the full map. Close the panel to pan or zoom along the highlighted route. **Show path** reopens the evidence. **Clear path** removes the highlight.
- **Read source** opens the note containing the link. **Return to graph** restores your view. If you opened a note from List, it returns you to that result.
- In Human, **Related reading** explains suggestions with shared notes or tags. A suggestion creates no links. **Plan a follow-up** opens a draft; saving creates a separate Planner record in Machine.
- In Machine, choose **Filters**, a project and **Trace a task**. Pick a task to see nearby records and open it in Kanban. **Skip project indexes** avoids shortcuts through Context, Tasks, Decisions and Activity. Check the cited record before treating a link as a dependency.
- **Review links** lists isolated notes, cross-workspace-only references and unresolved or ambiguous names. A missing result can mean a file was excluded. Cross-workspace links open separately in Obsidian. Machine's **Project manifests** compares optional Graphify snapshots with indexed Markdown. An unverified manifest gives no freshness guarantee.

## Check project progress

Open **Machine → Projects**. Expand **Coding Projects** or **Other Machine Projects**, choose a name, then select **Kanban** or **To-dos**. Use **All projects** to clear the filter. The app remembers your choice for this vault. In Machine Planner, choose **Project context** to consult the same tasks while keeping the card filter independent.

Choose **Add coding project** to link an existing project or create one. Check the name, purpose and destination before confirming. Linking creates a Markdown shortcut in `01 Machine/Coding Projects/`. Creation also adds a project under `01 Machine/Projects/` with empty indexes. Keep the shortcut filename identical to the project name. The optional local folder stays on your device. Register a checkout separately before using a coding command.

In **Machine → Kanban**, choose **New task** or **+** in a lane. Enter a title, choose a project and review both paths. **Create task** adds a named `.md` file in that project’s `Tasks/` folder and links it in `Tasks.md`. If the filename already exists, use a different title. **Open task in Obsidian** takes you to the new note.

Drag a task by its grip, or choose **Now**, **Next**, **Blocked** or **Done** and press **Move**. This updates the task’s status and its link in `Tasks.md`. **Undo move** restores both files for the most recent move while the confirmation is available and the files are unchanged. Use **To-dos** to expand checklists. Edit project checklist text and checkboxes in Obsidian, then refresh.

If the index changed while you were adding a task, use **Refresh project** in the dialog, review the destination and try again. For a move conflict, review the task and `Tasks.md` in Obsidian, then choose **Refresh vault**. From 2.16.1, focus returns to **Move** unless you selected another control while waiting. Use one plain list item per task under the matching heading. Keep any hidden `.talisman` files together with the notes if recovery needs review.

If a save stops, refresh and check both folders first. For an incomplete new project, retry with the same name and purpose. The app checks the files it already wrote and stops if another edit would be lost. If a shortcut already exists, open the project. If a conflict remains, preserve the files and review them in Obsidian before proceeding.

1. In **Machine → Kanban**, filter by project and open a task. Its individual task note supplies status; the task index supplies order.
2. Inspect the source and any project workflow. Choose **Open in Obsidian** to visit the original.
3. In **Operations**, compare the documented schedule with dated run history. A schedule alone cannot confirm a successful run.

The board cannot delete project tasks or run workflows. Use [Plan a follow-up](#plan-a-follow-up) to track your own action separately.

## Share a project handoff

1. Open **Machine → Projects → Prepare handoff**. Choose a project. For a shorter brief, try **Purpose and first task**. Review the exact Markdown and source paths. Uncheck excerpts that contain personal details, secrets or irrelevant context. Automatic filters can miss sensitive text.
2. For a one-time handoff, choose **Copy brief**. Paste it into a trusted tool. The system clipboard may sync or retain history. Copying alone creates no MCP snapshot.
3. For repeated access, choose **Share with MCP** and confirm. Open **Connect OpenCode V2** and choose **Copy OpenCode config**. Merge the server entry into `mcp.servers` in a trusted project’s `opencode.jsonc`. Check that Node.js 22 or 24 is available to OpenCode, then use `opencode mcp list` to check the connection.
4. Ask OpenCode to use `search_briefs` for a project and `get_brief` for one result. Treat returned text as reference material. The helper reads every snapshot you share for the configured vault, including future exports. It cannot open the vault or your private Memory. OpenCode may use other tools or send text to a model provider.

Changes to notes stay out of a shared snapshot until you choose **Replace shared snapshot** and confirm. Replacement invalidates the previous ID. If a source changed before copying or sharing, refresh the vault and review a new preview.

Choose **Stop sharing** for a project to stop new reads. Even with a disconnected vault, open **Settings → Vault & Sync → Review shared snapshots**. Match the short vault ID to the start of the folder name in the configuration. If a store is unavailable, disable the client connection and check the profile. Switching vaults or disconnecting a client leaves saved snapshots in place. Revocation cannot remove copies already received.

## Manage videos and watch history

In **Human → Videos**, choose a subject or sort by **Type**. **All** includes clips with no matching subject. Use **Filters** to search the original tags or narrow by creator, watch dates, summary or personal status. Under **More video options** (⋯) you can manage thumbnails, revisit history and summary requests. A revisit or summary request records your intent only.

Choose **View video** or **Read summary** for a preview and any saved description. Use **My take** to mark **Watched** or **Not yet**, add your opinion and choose **Save**. Both fields are optional. Clear the status and erase the text, then save to remove your entry. Your take stays on this Mac for this vault, separate from imported watches and Obsidian notes.

Open **Saved** to revisit bookmarks. When upgrading, choose **More video options → Bookmarks from earlier versions → Copy matching bookmarks** to bring matching items into this vault. The older shared list stays intact.

1. Open **Watch history** and choose the trash icon for one watch. For several, choose **Select** and then **Preview removal**. Review the titles and Manila dates, including hidden selections. Each record represents a video on one day. The preview starts on **Cancel**. Escape returns to your selection.
2. With a compatible importer, confirm removal to update Machine history and generated logs. Same-day re-import is suppressed. A watch on a later day can still appear.
3. Choose **Undo** immediately or **Removed watches → Undo removal** to restore records after restarting.

Human notes, bookmarks, summaries and your YouTube account history stay intact. Keep the importer's hidden recovery folder and use one Mac for writes. If removal is unavailable, check importer compatibility or let an active import finish.

## Back up and recover

1. Open **Settings → Storage & Memory → Backup & Recovery**. Choose **Backup now** and a private folder outside the vault.
2. Review the verified ZIP and file counts. Optional daily or weekly backups need your confirmation and an open app.
3. Select the backup you want, choose **Recover backup**, then confirm a separate destination. Inspect the recovered files before copying anything back.

**ZIP files are unencrypted.** Keep a separate full backup. The app excludes hidden recovery data, raw watch history JSON, credential-like files and generated caches. Private Memory and shared snapshots live in the app profile outside vault backups. Restoring an old profile can also restore old shares. Review sharing before reconnecting a client.

If a scheduled backup fails, check the destination and free space, run a manual backup and re-enable the schedule.

## Adjust appearance and privacy

Choose **Settings → Appearance**. Desktop Glass can show colors from windows behind the app. From 2.7.1 onward, both **Illustrated Glass** and **Layered Glass** keep the wallpaper and glass effects inside an opaque window. Choose **Solid** for a plain background. System accessibility settings can override transparency and motion.

Indexing runs on your Mac. Book lookups can send the title and author to Open Library. Video thumbnail requests can send video IDs to YouTube; you can disable thumbnails in Videos. Public release checks contact GitHub. Open a link only if you want to visit its destination.

## Connect GitHub

GitHub is optional. You can open your vault, connect public source and check public releases while signed out.

1. Open **Settings → Profile**. An existing GitHub CLI session can supply your verified name and handle. If the CLI is missing, use the install guide or skip this step.
2. Choose **Sign in with GitHub**. Enter the temporary code only at `https://github.com/login/device` in your browser. Use **Open GitHub device page** if it did not open.
3. Review GitHub's permissions and approve only a request you started. Return to Profile and check the handle. If the code expires, retry with a fresh code.

GitHub CLI manages a shared account on this Mac. Manage accounts through the CLI, then refresh Profile. Cancel a pending attempt in the app. Never include a code or credential in a screenshot or issue.

## Install and update

The Apple silicon ZIP includes Electron. Unzip it and move the app to Applications. These builds are ad hoc signed and lack Apple notarization. If macOS blocks launch, check the download source and checksum before proceeding. Keep system protections enabled.

1. In **Settings → About**, check the running version. Bundled notes can include builds that were never published.
2. In **Settings → Update**, check for public releases. Automatic checks fetch metadata. Choose **Off** to stop them.
3. Starting in 2.12.0, choose **Download update** for a newer compatible version. You can cancel or retry. The app verifies the ZIP size and SHA-256 against GitHub before offering **Show in Finder**. The ZIP stays in a separate folder in Downloads.
4. Save your work, quit the app and keep the previous app in a separate folder. Unzip the download, move the new app into Applications and open it. Check **Settings → About**. If launch fails, restore the previous app. Leave your vault in place.

On 2.11.0 or earlier, download the ZIP directly from the official GitHub release page and compare its SHA-256 with the release notes. Version 2.4.0 offered automatic installation. Newer builds migrate that choice to checks only and preserve Off.

GitHub sign-in and developer tools are optional. Developers can sync an official Git checkout outside the vault in **Developer settings**. This leaves the installed app unchanged.

## Troubleshoot missing content

- **A note is missing:** Check the vault root and filters. Download iCloud files in Finder, then choose **Settings → Vault & Sync → Refresh index**. Templates, archives, hidden paths, links to files on disk and oversized files may be excluded.
- **A link is ambiguous:** Open the original note in Obsidian and inspect the target path. Give it an unambiguous vault-relative path if appropriate.
- **The wrong note appears:** Check the workspace and source path. Verify that the same vault is open in Obsidian.
- **A save is blocked:** Let other writes finish. Refresh and review the current version. Keep any recovery files until you have verified the result.
- **You need help:** Record the app version, macOS version and steps with fictional data. Leave out vault paths, private notes, GitHub codes and credentials.
