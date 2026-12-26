# Window

A rail of signs at the window's left edge picks the list beside it, and one of two boards fills the rest, the sessions' panes or a folder's files, with the other beside it. [Architecture › Interface](../architecture/interface.md) says how the page is drawn.

## Layout

As in Claude's and Codex's desktop apps there is no top bar. Three things lay the window out:

- **The rail**, as VS Code's activity bar: a sign for each list, Sessions, Files, Source Control, Links, Search and Hosts, and at its foot the monitor, Settings and your picture. A sign puts its list in the column beside the rail, and a plate behind the lit sign glides to the one picked. The lit sign, the sidebar's button and ⌘H hide the column and leave the rail, as VS Code and Obsidian do; so does dragging the column's edge to the rail, and dragging it out again shows it. Rows of sessions and of files are one size, which Settings › Appearance sets as **List text**; the row in front carries the accent at its left edge, and the lines that mark the levels show while the pointer is on the column. As in VS Code, a level's line drops from its folder's sign, left of every sign inside, and runs unbroken past the domains, sessions or files of that level.
- **The switch**, two icons after the window's buttons, or in full screen after the rail, as the switch of Claude's desktop app: **Sessions**, the open panes, and **Folders**, a folder's files. The rail offers every list in both, and each comes back to the list it was left on. The sidebar's button stands at the list's right edge, which it follows as the list is dragged wider, and after the switch when the list is hidden.
- **Two boards**, the panes as they tile and the [side panel](side-panel.md)'s tabs. The switch says which is the middle: the panes in Sessions, the panel of the folder shown in Folders. The other stands beside it at the right, at a width of its own that its edge drags, and the button at the window's top right corner hides it and brings it back.

Every list has one head row: its name, or the folder and branch it is about, then its few tools. The empty parts of the headers drag the window.

The row at the window's top, with the switch, a group's tabs and the map's tools, is 32 px high: what stands in it is 26 px high and a tab 24, around 16 px icons, the size of a list head's tools. The sidebar's toggle is the size of one of the switch's buttons beside it. A rail sign's plate is as high as a list's head row and stands beside it. The window's buttons keep their size and place as the page is zoomed, and are set on the middle of that row at 110%.

The frame is meant to take what comes without another bar: something that lists becomes a list on the rail, something that fills becomes a kind of tab, and something about a whole folder a chip on the head row.

| Part | Content |
| --- | --- |
| Sessions list | The head: the map's button, search and **＋**, which starts a session or a shell. Then the open panes; the hosts; every domain as a folder holding its subdomains and its sessions, newest first, each marked with its agent; then the [routines](routines.md). Each of these four parts folds away at a click on its heading, moves when its heading is dragged above or below another, and is taken out of the list or brought back from its menu, which the heading's button and a right click open. The list keeps the order, and says how many parts are out. |
| Folder lists | Files, Source Control, Links and Search, each about the folder in front: the one Folders shows, and beside the panes the one the active pane works in. [Side panel › Lists](side-panel.md#lists) tells each. |
| Map | The sessions' own view, in the panes' place: the button on the Sessions list's head opens it and goes back to the panes, and the switch still names Sessions. Domains and links, with pan and zoom. Size follows the session count, colour follows recency over three months. |
| Domain panel | The selected domain's name, parents, subdomains and sessions. |
| Panes | Groups of tabs, tiled in rows and columns. Every tab keeps running, in front or not. |
| Side panel | Tabs of files, changes and pages: each pane's own beside the panes, and each folder's in the middle of Folders. |
| Monitor | The machine's processors, memory, graphics, network and disks, the open panes and the processes, or a host's. |

The [Terminal](terminal.md), [Side panel](side-panel.md) and [Monitor](monitor.md) pages tell more of each.

- **Domain tree.** A domain is a folder, empty while it has no session. A session carries its agent's logo, Claude's, OpenAI's or Antigravity's, and its time; a running one shows its [state](sessions.md#state) in the logo's corner. A shell carries a terminal window. A domain with two parents appears under both. A search unfolds everything and keeps what matches, by name or by [what was said](sessions.md#finding-and-naming). Folding is remembered.
- **Sizes.** The list, the panel and the dividers between panes drag by their edges and are remembered.
- **Tooltips.** Resting the pointer on a control shows what it does and its shortcut.
- **Motion.** A view fades in, the panel slides in, a popup or a list settles, and the rows a domain unfolds slide out from under it. Each takes under a quarter of a second, and none moves when the system asks for less motion. A row takes the pointer's colour at once, and an edge that drags lights only once the pointer rests on it.

## Keys

- **Shortcuts.** As in Claude's and Codex's desktop apps, ⌘N starts a session, ⌥⌘N a routine, ⌘W closes the tab, ⌥⌘W runs a shell in the background and ⇧⌘T opens a closed tab again, ⇧⌘] and ⇧⌘[, or ⌃⇥ and ⌃⇧⇥, bring forward the next and previous tab, ⌘1 to ⌘8 a group's tab by its place and ⌘9 its last, ⌥⌘A the next session that needs you, and ⌘/ lists every shortcut. The rest follow the layout. ⌃⌘ and a number choose what fills the window: ⌃⌘1 and ⌃⌘2 the switch's Sessions and Folders, ⌃⌘3 the map and ⌃⌘4 the monitor, each of which goes back when pressed again. ⇧⌘ and a letter show a list of the rail: ⇧⌘S Sessions, ⇧⌘E Files, ⇧⌘G Source Control, ⇧⌘L Links and ⇧⌘R Hosts, while ⌘F opens Search, the one search of sessions, files and text; pressed again, a list's key hides the column, but for Search's. ⌘H shows or hides the column and ⌥⌘B the side panel, where ⇧⌘D shows the changes and ⇧⌘B the browser, as in Claude's desktop app. Hide stays in the app menu without ⌘H.
- **Command center.** As in VS Code, ⇧⌘P runs any shortcut's command by its name, those run from it lately first, the last first and marked recently used, and ⌘P goes to an open tab of the middle by its name: a session in Sessions, a file in Folders. ⌥⌘P does the same for the board beside it, which ⌥⌘B shows and hides: the side panel's files in Sessions, the sessions in Folders. The first tab not in front is chosen, so the key and Return go to it; a `>` typed first asks for commands.
- **Zoom.** ⌘= and ⌘− draw the whole window larger or smaller, from 67% to 200%, in steps of 5% near its actual size, and ⌘0 puts it back, as in Claude's desktop app. The zoom is remembered. In a browser, the browser zooms its own page.

Settings › Shortcuts moves any of them, as [Settings](settings.md) tells.

## Map

- **Editing.** Add, rename, move, link, unlink and delete domains. Shift-drag links a parent to a subdomain. A folder path given as a name, or chosen with the name box's folder button, imports the folder and two levels inside it.
- **Arrange.** Root domains gather at the centre, and each level of subdomains lies on a wider ring, so distance shows depth. Each root keeps its own slice, and linked domains are drawn together. One step undoes it.
- **Assigning.** A session dropped on a domain, on the map or in the list, joins it.

The theme decides how the map is drawn, as [Settings › Themes](settings.md#themes) tells.
