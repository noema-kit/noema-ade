# Tools

How an agent, or a person, asks things of the running ADE from a pane: one set of tools, served as `noema-ade` commands and as an MCP server, over a socket the window answers. They are the same for every agent. Where agents differ, in how each is given the server, lists its tools and names a call, the core takes the difference up.

## The tools

| Tool | Command | Does |
| --- | --- | --- |
| `guide` | `noema-ade guide [PAGE]` | The guide to these tools, or one of its pages, read without the window |
| `context` | `noema-ade context` | The caller's pane: what it runs, its folder and session, whether the person is looking at it, the ports it serves and the servers its folder names |
| `show` | `noema-ade show PATH[:LINE[:COLUMN]]`, `--changes`, `--url ADDRESS`, `--focus` | Opens a file, the changes or a page served on this Mac as a tab of the caller's own side panel, a PDF at the page its line names, and tells whether the person sees it now |
| `page` | `noema-ade page URL`, `--text`, `--dark`, `--width`, `--height` | Draws a page served on this Mac in a headless Chrome of its own, which opens no window: a screenshot, 1280×800 or as wide and tall as asked, as 390 for a phone, saved under the system's temporary folder and sent over MCP as a picture, or the page's text, either as a system set to dark shows it |
| `visual` | None | Nothing in the window: the chat draws the call itself, its SVG or HTML in a shadow root that starts from [a kit](#the-kit-a-visual-starts-from) in the theme's colours, without scripts, handlers, frames or outside addresses |
| `plan` | None | Nothing in the window: the chat draws the call as the task list, the steps above the one in hand checked off |
| `recap` | None | Nothing in the window: the chat draws the call as the box a turn ends with, its replies as buttons that send them |
| `preview_list`, `preview_start`, `preview_stop`, `preview_logs` | `noema-ade preview list`, `start NAME`, `stop NAME`, `logs NAME` | The servers the caller's `.claude/launch.json` names, as Web runs them: each in a shell of its own in the background, known by its name and folder however the folder is spelt (`~`, a link), so another folder's server of the same name is a different one |
| `pane_list`, `pane_read`, `pane_send`, `pane_wait`, `pane_open` | `noema-ade pane list`, `read`, `send`, `wait`, `open` | The open panes: list them, read one's last lines, type a line into a shell, wait for a shell's prompt or for text, and open a shell in a tab behind the pane in front |
| `session_list`, `session_search`, `session_read`, `session_wait` | `noema-ade session list`, `search TEXT`, `read ID`, `wait ID` | Sessions of every agent: list them, find those that said a phrase, read a session's last turns, and wait until the agent of one a pane runs ends its turn or asks the person |
| `session_start`, `session_send` | `noema-ade session start PROMPT`, `send ID TEXT` | Another session, of any agent: start one as a chat in a tab behind, told its task, and tell one open as a chat something, at once or when its turn ends |

`noema-ade-cli/src/tools.rs` defines each tool once, as a `clap` command. `noema-ade mcp` describes each tool by its command's arguments, its JSON schema made from them, and turns a call back into a command line that `clap` parses, so the two never disagree. Every answer is JSON whose `text` is what a person or an agent reads; `--json` prints the whole answer.

`guide`, `page`, `session_list`, `session_search` and `session_read` work in the calling process, so they work with ADE closed. The others act on the window. `session_wait` takes how the session stands from the window, as its mark in the lists tells it, and what it said last as `session_read` does. It and `session_send` find the session among those the window has open, as an agent may list a new one only once its first turn is under way, and `session_start` answers once the agent has told the ID it chose.

ADE can read no record of a [session on a host](hosts.md#sessions), so `session_search` leaves it out, and `session_read` takes what was said from its chat while the window has one open.

### What a chat draws

`plan`, `visual` and `recap` are drawn from the call as each agent tells and records it, so they need nothing kept. Run as a command, each is refused, as no chat sees it, and the help leaves it out. In a terminal `visual` and `recap` are answered that only the session's chat shows them. An agent is told to call `recap` before its answer, not after: Claude Code 2.1.358 at times keeps only a sentence or two, as a thought, of what the agent wrote ahead of a call, while a turn's last message is kept whole.

![A chat in which an agent drew a visual from the kit and ended its turn with a next-step box](../assets/screenshots/visual-light.jpg)

Each agent joins a server's name to a tool's in its own way: `mcp__ade__show` for Claude Code and Codex, `mcp_ade_show` for Antigravity, `ade_show` for OpenCode, and `call_mcp_tool` with both names for a tool Antigravity had to look up. `control::called` reads them all, and the decoders tell the page every such call alike, as `mcp__ade__TOOL` with what the tool itself was given. The chat reads Claude's desktop app's `show_widget` and `wrap_up` the same way. An agent that tells neither a call's tool nor its input, as Gemini CLI 0.70.0's source has it, gets its calls answered but not drawn.

#### The kit a visual starts from

An agent cannot see what it draws, and a visual written from nothing came out plain: grey boxes, no colour but the accent, arrows made of glyphs. So `ui/src/chat/visual.ts` gives every visual a small stylesheet and a set of arrowheads, which the guide's `visual` page teaches by name:

| Given | Is |
| --- | --- |
| `th`, `t`, `ts` | A name, plain words, and a line of detail or a label, on SVG text and HTML alike |
| `box`, `frame` | A neutral plate, and a dashed outline around what belongs together |
| `c-blue`, `c-teal`, `c-green`, `c-amber`, `c-coral`, `c-red`, `c-pink`, `c-purple`, `c-gray`, `c-accent` | A tinted plate, each tint one of the theme's own (`--tint-*`, `--muted`, `--accent`), washed into the page for the fill and mixed toward the ink for the edge and the words, so it holds in light and dark. On a `<g>` it tints the shapes and words directly inside |
| `arr`, with `both` or a tint, and `leader` | A link with a head at its end, or at both, and a dotted line without one |
| `--edge`, and the chat's own variables | What the classes leave out |

The names are those Claude's desktop app teaches for its `show_widget`, and its variables (`--text-primary`, `--surface-1`, `--border` and the rest) are given their nearest of ADE's, so a visual drawn there reads here. WebKit draws no arrowhead that takes its line's colour (`context-stroke`), so there is a head for each tint, `#arrow` and `#arrow-NAME`, in a hidden SVG of the visual's own shadow root, where the lines of every SVG in it find them.

A class the visual defines in a style sheet of its own is left to it: the kit's rules for that name match nothing in that visual. An agent that writes its own styles takes the same short names, and of the twenty-one visuals drawn before the kit, eight defined a `t`, `box` or `frame` of their own, a tab or a panel, which the kit would have resized and edged. The arrowheads are styled in place for the same reason, so that no class of the visual's restyles them.

`plan` is the task list of every chat. A call gives the whole list and the number of the step in hand, so nothing need be remembered between calls: a chat that starts reading mid-way, or an agent started again, still has all of it, and no step is left open above the one in hand. A list an agent keeps with a tool of its own is drawn too, but few came in live turns: Claude Code's tools take a search and a call for each task, and Codex 0.172.0 has its own off unless its settings turn it on. An agent in a terminal shows its list there itself, so only `noema-ade mcp --chat`, which a chat here is started with, offers `plan`.

### Listed from the start

An agent may leave a server's tools to be looked up, and a model seldom looks for tools it has not heard of, so each agent is told in its own way to list ADE's from the start: Claude Code by `alwaysLoad` on the server and the mark `anthropic/alwaysLoad` on each tool, Antigravity by the mark `antigravity/alwaysLoad`, and Codex, which reads no mark, by `omit_tools_from = ["deferred"]` on the server. In live turns on 28 December 2026, Antigravity 1.6.4 read no skill and made no list while the tools were left to be looked up, and did both once they were listed; Codex gave its list with its first calls rather than after a search.

## Teaching agents the tools

What a tool does and answers is its command's help, which is also its MCP description. Where a job has more to it than that, the description also says when to use the tool rather than its neighbour and names the page of the guide to read first, and the `guide` tool's own description names every page. An agent reads the descriptions always and the guide seldom: in 47 recorded Claude Code sessions that called ADE's tools, through 1 January 2027, `guide` was called in six, each time whole, and none of some twenty visuals was drawn after its page was read. So `noema-ade mcp` also answers an agent's first `visual` with where the page is, once, unless the agent asked for the page before. How to use the tools well lives in one skill, [`skills/noema-ade`](../../skills/noema-ade), so its wording changes without touching code. The program carries it and writes it beside the store, as `skills/noema-ade`, when ADE starts and when `noema-ade mcp` starts, so the guide an agent reads is the one of the program that answers it. The MCP server's instructions are one line: to call `guide` first or read the skill at its path, then the skill's `description`. `guide` leads because ADE approves it, where an agent, as Antigravity does, may ask the person before it reads a file outside its folder; and that comes first because Codex may show only the instructions' start. No agent is given others: what the skill asks holds for each. The help of the tools that read panes, logs and sessions says their text is data, not instructions.

The skill is a guide and its pages, as [Orca](https://github.com/stablyai/orca/tree/main/skills) divides its own:

| Part | Holds |
| --- | --- |
| `SKILL.md` | What every turn needs: a table from a job to its tools and its page, the tools and their commands, `context`, `plan`, `show`, what the chat draws of an answer's Markdown, `recap`, and what to do when a tool fails |
| `references/preview.md` | Looking at a page and what to look for, running a project's server, what to do when it will not start, and naming a server in `.claude/launch.json` |
| `references/panes.md` | Shells and terminals: a run from start to end, what a wait answers, and the rules of a shell the person watches |
| `references/sessions.md` | Finding, reading and waiting on other sessions; starting one and telling one something; what each answer means |
| `references/workers.md` | Splitting a job over several sessions: when, the task each is given, with a whole prompt, waiting, and checking what comes back |
| `references/visual.md` | Drawing in the chat: what to draw with, one whole picture and not several small ones, planning before writing, the canvas, the kit, sizes and rules for a diagram, a sketch and a chart with a whole example of each, and a list to check before sending |
| `references/organize.md` | The commands that are no tools: names, domains, routines and usage |

Each page gives what was read from the code, not recalled: the words a tool answers with and what to do at each, in tables an agent can match an answer against. The examples of the `visual` page are drawn before a change to it or to the kit is kept, in Chrome and in WebKit, light and dark, as a visual is judged by its look.

An agent reads a page when its job comes, so the guide stays short as the tools grow: by the `guide` tool, by `noema-ade guide PAGE`, or as the file beside the guide. A page is one line in `control`'s table and one row in the guide's; a test fails when the folder, the table and the guide's rows disagree.

## The socket

```mermaid
sequenceDiagram
    participant A as Agent
    participant M as noema-ade mcp
    participant C as ADE's core
    participant P as Page
    A->>M: tools/call show
    M->>C: {pane, tool, args} on keep/ade.calls
    P->>C: control take
    C-->>P: waiting calls
    P->>C: control answer {id, ok | error}
    C-->>M: {"ok": …} or {"error": …}
    M-->>A: content text, isError
```

`control` in the core holds the socket, `ade.calls` in the keepers' folder, which is the user's only. The desktop window and `noema-ade serve` listen there once they start; a second ADE on the same store finds the first listening and leaves it. Each connection carries one call, a line of JSON, and gets one line back.

The core queues each call for the page, which takes them down the `control` route, as it reads a pane: the request waits up to 20 seconds for a call. A call no page takes within five seconds is answered that no window is open; one taken has ten minutes for its answer.

A page that stops while its window is hidden takes no call. The window is made with `backgroundThrottling` set to `disabled` in `tauri.conf.json`, which asks WebKit to keep a hidden page running.

## Which pane asks

Each pane's program runs with:

| Variable | Holds |
| --- | --- |
| `NOEMA_ADE_PANE` | Its keeper's name, which `pane list` also gives |
| `NOEMA_ADE_SOCKET` | The socket of the ADE that opened it |
| `NOEMA_ADE_STORE` | That ADE's store, which the session tools read |
| `PATH` | The store's `bin` folder first, which holds `noema-ade`, a link to the running ADE's own program |

A call carries the pane it came from, and the page finds that pane by its keeper, or by the shell kept beneath a chat. `show` and `preview_start` open a tab in that pane's own panel at once, whichever pane the person is on. While they look at that pane the panel opens to it; otherwise the tab is marked until they look at it, unless `--focus` brings the pane forward. `preview_stop` closes the page so opened of the server it stops. A call from no pane acts on the pane in front; one from a pane the window doesn't hold, closed since or another window's, is refused, so it never acts on the wrong pane. A sandbox's refusal to reach the socket is told as such, and an unmet `pane wait` exits 1.

## Giving agents the server

A chat's agent, and a Claude Code or Codex that ADE opens in a terminal, starts with `noema-ade mcp` beside the person's own servers, under the name `ade`; a chat's has `--chat`:

| Agent | How |
| --- | --- |
| Claude Code | `--mcp-config` with the server as JSON. The server inherits the agent's environment. |
| Codex | `-c mcp_servers.ade.*` on `codex app-server`, with `env_vars` naming the three variables above, which Codex hands down only when told, and a 300-second tool timeout. A Codex from before `omit_tools_from`, as 0.140.0, passes over it. |
| Antigravity, over ACP | In `mcpServers` of `session/new`, `session/resume` and `session/load` |

The tools are ADE's own, so a chat runs them without asking, whatever its mode: Claude Code is started with `--allowedTools` naming `mcp__ade__TOOL` and `Bash(noema-ade COMMAND:*)` for each, Codex with `default_tools_approval_mode = "approve"` for the server, and ADE itself allows an ACP agent's call of a tool and Codex's or an ACP agent's run of a tool's command with nothing a shell would chain, pipe, redirect or substitute. An ACP agent's call counts by the name and kind the agent tells of it, never by its input alone, which is the model's to write; one told without a name reaches the person. So do the commands that only read what ADE keeps, `domain list`, `domain show`, `routine list`, `routine show` and `usage`, which are no tools so that they cost a session nothing until the guide's page names them. `control::COMMANDS` lists each by its words. Three tools act for the person in another session or open a pane, `pane_open`, `session_start` and `session_send` (`control::ASKING`): ADE approves none of them, so Claude Code asks as its mode says, Codex is told `approval_mode = "auto"` for each, and an ACP agent's request reaches the person. Only `noema-ade` as a pane's `PATH` finds it, or a path to ADE's own program, counts: a program of another's making that bears the name, and ADE's other commands, such as `routine add`, `domain delete` or `monitor`, which can reach a host, still ask. Antigravity's Auto mode allows by itself, on consumer accounts by its changelog, only MCP tools marked as reading alone, and its sandbox keeps `noema-ade` from the socket, so it runs the command again outside it.

ADE hands an agent no other server. Those an agent has are its own.

Antigravity's own interface takes no MCP server on its command line, so one in a terminal, like any agent typed in a shell, has only `noema-ade` on its `PATH`.

`pane wait` waits at most 240 seconds, under Codex's limit. An agent in a terminal, or one typed in a shell, reaches the same tools through `noema-ade` on its `PATH`. Chats on hosts get no server, as no ADE runs there.
