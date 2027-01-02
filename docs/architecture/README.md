# Architecture

How ADE is built. [Design](../design/README.md) says what it does.

| Page | Covers |
| --- | --- |
| [Agents](agents.md) | The one interface every agent implements, and how ADE lists, opens and starts each agent's sessions |
| [Store](store.md) | The SQLite file, its tables and upgrades |
| [Interface](interface.md) | What the page keeps, how it draws the window, and the map's canvas |
| [Panes](panes.md) | Tabs, keepers, and the environment a pane's program runs in |
| [Terminal](terminal.md) | How a pane's terminal fits, scrolls, takes keys and colours what agents draw |
| [Chat](chat.md) | A record read as a chat, and the page that draws it |
| [Driving](driving.md) | Speaking to each agent a chat runs: Claude Code, Codex and ACP |
| [Routines](routines.md) | Prompts on a schedule: their records, the look each minute, and how a run is followed |
| [Hosts](hosts.md) | Machines reached over SSH: connections, passwords, sessions and readings |
| [Phone](phone.md) | The door paired phones come in by, pairing, a chat's feed, and what the window does for a phone |
| [Files](files.md) | Folders, files and Git for the side panel, files loaded by address and their viewers, served pages, the editor and Markdown |
| [Usage](usage.md) | Tokens from the agents' records, and plan limits |
| [Search](search.md) | What was said in each session |
| [Monitor](monitor.md) | What the machine is doing |
| [Tools](tools.md) | What agents ask of the running ADE, as `noema-ade` commands and an MCP server |

## Crates

```mermaid
flowchart LR
    UI["ui/: map, lists, terminals, side panel, monitor and settings"] -->|map, pane, chat, files, usage, limits, search, monitor, hosts, fonts| APP["noema-ade: desktop window"]
    UI -->|/map, /pane, /chat, /files, /usage, /limits, /search, /monitor, /hosts, /fonts| CLI["noema-ade-cli: commands and local server"]
    APP --> CLI
    APP --> CORE["noema-ade-core"]
    CLI --> CORE
    CORE --> S["SQLite store"]
    CORE --> A["Claude Code, Codex and Antigravity: session files and CLIs"]
    CORE --> K["Keepers: one process per pane, on a pseudoterminal"]
    CORE --> G["Files and git"]
    CORE --> H["Hosts: the person's own ssh"]
```

| Part | Role |
| --- | --- |
| `noema-ade-core` | Everything ADE knows and does. No window, no arguments, no printing. |
| `noema-ade-cli` | The commands, what they print, and a local server that gives the interface to a browser. The commands are in `src/commands/`: `sessions`, `domains`, `routines`, `usage`, `monitor`, `serve`, the local server, `door`, the server [a phone](phone.md) comes in by, and `mcp`, the tools' MCP server. At the crate's root, `cli.rs` holds the arguments, `tools.rs` the [tools](tools.md) agents use, `find.rs` finds the domain or session a person named, and `print.rs` what the commands print. |
| `noema-ade` | The Tauri window. Given a command, it hands it to the CLI library, so one program is both the app and the command-line tool. It opens the door for paired phones where Settings says. Run outside an app, as when built from source, it gives its own file the logo for an icon, which macOS then shows for it in Mission Control and the app switcher. Its `notify` tells macOS, under ADE's own name, of an agent that waits or finished while the window was away; a page in a browser uses the web's notifications instead. |
| `ui/` | HTML, CSS and TypeScript with no framework, which Vite builds into `ui/dist`. [Interface files](#interface-files) lists them. |

## Core modules

| Module | Holds |
| --- | --- |
| `agent`, `agent::claude`, `agent::codex`, `agent::antigravity`, `agent::acp` | The agents, each a type with one interface, as [Agents](agents.md) tells. `agent::acp` speaks ACP, for Antigravity. |
| `agent::records` | The agents' files, each read once and again only when it changes, on every core. `usage` and `search` both read through it. A folder is listed in the order of its names, with what each entry is, so the listing looks at no file alone and comes sorted. |
| `model`, `model::session`, `model::domain`, `model::folder` | The things ADE works with. `model::session` and `model::domain` hold the records ADE works with, and `model::folder` folders as the interface shows them, with the home directory as `~`, and as a person types them. |
| `store` | The SQLite file: tables and upgrades, domains, assignments, routines and their runs, settings. |
| `routine`, `routine::schedule` | Routines and their runs, and when one is due. `routine::schedule` reads a schedule's `cron` fields in local time. |
| `map`, `map::import` | Domains, links and assignments joined with the agents' sessions. One `Request` goes in and one `Snapshot` comes out. `map::arrange` lays the domains out by depth around one centre. `map::import` turns a folder tree into domains laid out on rings. |
| `pane`, `pane::keep`, `pane::served` | Panes, each running a program that a keeper process holds: on a pseudoterminal, or a chat's agent on pipes; and the ports a pane's processes listen on. |
| `chat`, `chat::event`, `chat::record`, `chat::decode` | A session as a chat, and the driver that speaks to an agent. `chat::event` holds the few events an agent's record, and what it says when it runs without a terminal, are read into. `chat::record` reads a record a stretch at a time, here or on a host, through `Stretches`, and finds its pictures and fork points. `chat::decode` holds what the agents' decoders and drivers share. |
| `usage`, `usage::limits` | The tokens each agent's records hold, added up by day, model and session. `usage::limits` asks each agent how much of its plan is used. |
| `search` | What was said in each session, and the sessions that hold a phrase. |
| `files`, `files::git`, `files::written`, `files::shown`, `files::target` | Folders, files to read and save, every file's name and where text occurs, a repository's changes against a base, its worktrees, the files a session's agent wrote, those the page loads by address, and what other programs ask the window to show. |
| `system`, `system::monitor`, `system::processes`, `system::fonts`, `system::awake` | This machine. `system::monitor` and `system::processes` hold what the machine is doing: processors, memory, graphics, disks and network, every process, and what each pane's processes add up to. `system::fonts` holds the installed typefaces, read once: which share one width, and which draw prompt icons. `system::awake` keeps a Mac on power from sleeping while [a phone](phone.md#awake) may reach it. |
| `host`, `host::ssh`, `host::config`, `host::record`, `host::monitor`, `host::secret` | The machines reached over SSH: the hosts of the person's `ssh` config and those added in ADE, the commands that open a shell or run an agent there, scripts asked of a host in the background, and a host's readings for the Monitor. `host::ssh` runs `ssh`, `host::config` reads the person's `ssh` config, `host::record` reads a Claude Code record on a host, `host::monitor` takes a host's readings, and `host::secret` keeps its password. |
| `control` | The socket a pane's `noema-ade` reaches the running ADE through, and the calls it holds for the page, as [Tools](tools.md) tells. |
| `phone`, `door` | What a paired phone asks of a running ADE, and the door it comes in by: where it listens, which phones pass, and pairing one, as [Phone](phone.md) tells. `chat::feed` keeps a chat's turn under way for it. |
| `ade`, `ade::routines` | One running ADE: the map behind a lock, the panes, the usage as last read, and the machine's readings. `ade::routines` runs the routines that are due and follows each run, `ade::phone` answers a phone, and `ade::door` keeps its door. |

## Interface files

`ui/src` holds one folder per part of the window. `main.ts` starts the page, and only `app/` knows the whole of it: each other folder is handed what it needs when it is set up, and imports nothing but `shared/`.

| Folder | Holds |
| --- | --- |
| `main.ts` | The entry: sets every part up, reopens the last run, and lends the tests and the screenshot script what they drive |
| `app/` | The window as a whole. `state.ts` holds what several modules change, `requests.ts` the calls to the core and `snapshot.ts` draws each answer. `list.ts`, `rows.ts`, `search.ts`, `sessions.ts` and `moods.ts` make the session list, `panel.ts` the domain panel, `starter.ts` and `picker.ts` start and add sessions, `routines.ts` draws the routines and their sheet, and `domains.ts`, `views.ts` and `carry.ts` the map's gestures, the views and dragging. `panes.ts`, `tiling.ts` and `restore.ts` open, lay out and keep panes, `terminal.ts`, `redraw.ts`, `dress.ts`, `find.ts` and `links.ts` run their terminals, `chats.ts` their chats, `control.ts` answers what agents ask of the window, `phone.ts` what a paired phone asks, and `shortcuts.ts` and `commands.ts` the keys and the command center. `icons.ts` and `toast.ts` draw icons and notices |
| `map/` | `map.ts` runs the map and hands its drawing to the theme's painter |
| `chat/` | `chat.ts` and `compose.ts`: a session's chat and its composer, with `context.ts` for what fills the context, in the usage menu, `gallery.ts` for its pictures over the window, and `visual.ts` for a visual an agent drew, with [the kit it starts from](tools.md#the-kit-a-visual-starts-from) |
| `side/` | `side.ts` runs the side panel, one for each pane and one for each folder of the Folders view, which draws the same panel in the window's middle, with `file.ts`, `changes.ts` and `web.ts` for its tabs, `folders.ts` for the lists about a folder, which are `tree.ts`, `source.ts`, `links.ts`, `search.ts` and `history.ts`, `editor.ts` its editor, `live.ts` its Markdown live preview, `menus.ts` for what a right click offers and does to files, and `panel.ts` for what they share |
| `viewers/` | What shows a file in neither an editor nor a preview: `pdf.ts` a PDF, with `pdf-file.ts` to read one, `pdf-page.ts` for a page of one in a note and `places.ts` for where each was left; `table.ts` a CSV; `picture.ts` a picture, in a chat too; and `media.ts` what a file's tab adds to one, and sound and film. `stretch.ts` sizes pictures and PDFs, and `viewer.ts` holds what they all share |
| `markdown/` | `markdown.ts` draws Markdown, with `extend.ts` for what Obsidian and Pandoc add, `embeds.ts` for the files a note shows within it, `place.ts` for the place of its reader, `math.ts` for TeX and `diagram.ts` for Mermaid, the last two loaded when first needed |
| `monitor/` | `monitor.ts` draws the Monitor view |
| `settings/` | `settings.ts` and `theme.ts` put on and change the look, `usage.ts` draws the Usage and Profile pages, `profile.ts` keeps the name and picture, `hosts.ts` draws the hosts in the list, the palette that connects to one and their page, and `phone.ts` the page that pairs phones |
| `phone/` | The page a paired phone is given, a second entry beside `main.ts`, as [Phone](phone.md#the-page) tells |
| `terminal/` | `status.ts` reads what the programs in panes say they are doing, `turn.ts` turns a program's colours over for the other mode and softens them to a theme's tone, and `xterm.ts` names the parts of xterm.js that it does not publish |
| `shared/` | `types.ts` mirrors what the core answers, `dom.ts` finds the page's elements, makes new ones and fills a list while keeping the rows that show the same, `path.ts` reads and matches paths, `file-icons.ts` draws a file's sign by its name, `menu.ts` opens small menus, `find.ts` makes the bar that finds text, `lift.ts` keeps what is read in place while what is above it grows, `domains.ts` nests the domains for a list, `ago.ts` says how long ago, `keys.ts` holds the shortcuts and `tip.ts` shows tooltips |
| `test/` | What `scripts/test.mjs` runs inside the page: `harness.ts` runs a suite and reports each case, `page.ts` reads the page and acts on it as a person would, `suites/` holds the cases for each part of the window, and `perf/` the measures |

`ui/public` holds what is served as written. Each theme is a folder in `ui/themes/`, as [Themes](../themes.md) tells.

## One request, one snapshot

The interface keeps no state of its own about domains or sessions. It sends a request and draws the snapshot that comes back. Requests go one after another, so they reach the core, and their snapshots come back, in the order sent.

```mermaid
sequenceDiagram
    participant UI as Interface
    participant D as ADE
    participant M as Map
    UI->>D: map { command: "link", args }
    D->>M: handle(request)
    M->>M: change the store
    M-->>UI: Snapshot: domains, links, sessions, missing
```

Every rule lives in the core: a refused link, a domain's count, which sessions are missing. The window and the server pass the same routes through unchanged, `map`, `pane`, `chat`, `files`, `usage`, `limits`, `search`, `monitor`, `hosts`, `fonts`, `schedule`, `control` and `door`, so the interface behaves the same in both. A snapshot equal to the one on screen is not drawn again. An agent whose records cannot be read, say mid-update, keeps the sessions last read, so the others stay listed and ADE still starts.

## Local server

`noema-ade serve` gives the same interface to a browser. It listens on this machine only. Because a pane can type into an agent, it answers only its own page and only JSON requests, which a page from another site cannot send. A file the page loads by itself comes only by [an address](files.md#files-by-address) that page was told. With `NOEMA_ADE_TEST` naming a suite, the page runs it, and the server prints each case as it ends and exits with the outcome.
