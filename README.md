<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="crates/noema-ade/icons/icon-dark.png">
    <img src="crates/noema-ade/icons/icon.png" width="112" alt="">
  </picture>
</p>

<h1 align="center">Noema ADE</h1>

<p align="center">
  <b>The agent-centric development environment for the age of agents.</b><br>
  One window for Claude Code, Codex and Antigravity: sessions sorted by topic, run as a chat or a terminal, on your Mac, over SSH and from your phone.
</p>

<p align="center">
  <a href="https://github.com/noema-kit/noema-ade/releases/latest"><img src="https://img.shields.io/github/v/release/noema-kit/noema-ade?label=release" alt="Latest release"></a>
  <a href="https://github.com/noema-kit/noema-ade/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/noema-kit/noema-ade/ci.yml?branch=main&label=CI" alt="CI"></a>
  <img src="https://img.shields.io/badge/platform-macOS-lightgrey" alt="macOS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT licence"></a>
</p>

<p align="center">
  <a href="https://github.com/noema-kit/noema-ade/releases/latest"><b>Download</b></a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#features">Features</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/chat-dark.jpg">
  <img src="docs/assets/screenshots/chat-light.jpg" alt="A Claude Code session as a chat, between the sessions sorted by domain and the change its agent made">
</picture>

## Why an ADE

An IDE is built around files: you write the code, and tools help. Now agents write and run much of it, and the work lives in their sessions. Yet each agent keeps its sessions in a flat history of its own, apart from the other agents and from the files the work changed.

Noema ADE is built around the session. It adds one idea, **domains**, to sort every agent's sessions by topic, and it runs each session in one window, beside the files, the changes and the machine it works on.

- **Sorted by topic.** Domains nest like folders, and a session of any agent goes in each domain it is about. Browse them as a tree or as a map.
- **Your agents, as they are.** ADE runs the Claude Code, Codex and Antigravity you already have, with your sign-in and your plan. It keeps no copy of a session: the terminal is the agent's own interface, and the chat is drawn from the agent's own record.
- **Chat or terminal.** One session has both faces, a key apart. Any past session reads as a chat at once, even one ADE never ran.
- **The work beside the agent.** What it changed, the files, the pages it serves, Git and search share its window. A note on a changed line goes back to the agent.
- **It goes on without you.** An agent finishes its turn after ADE quits, a routine gives one a prompt on a schedule, and your phone reads a session and answers what it asks.
- **Agents use it too.** Every agent gets the same tools to show you a file or a page, draw a diagram in the chat, keep a task list, and start or read other sessions.
- **Local.** No account, no relay and no server of ours. One SQLite file on your Mac, passwords in the Keychain only, and nothing installed on a host.

## Features

### Domains

A domain is a topic, such as `Kernel` under `Operating system`. A domain may have several parents, and a session may sit in several domains, whichever agent ran it. The list shows domains as folders and the map as a graph, where a domain's size says how many sessions it holds and its colour how recent the work is. Drop a session on a domain to file it, and search finds one by its title or by what was said in it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/map-dark.jpg">
  <img src="docs/assets/screenshots/map-light.jpg" alt="The domain tree in the list, the map of domains in the middle and the Kernel domain's sessions on the right">
</picture>

### Chat or terminal

Every session has two faces, and ⇧⌘J turns between them.

- **Chat** is for reading and steering. Replies stream in smoothly, the agent's work folds to one line you can open, and its questions and requests for permission are answered in place. The composer offers the agent's own `/` commands and skills, `@` files and pictures, and shows the model, the mode, how much of your plan is used and what fills the context.
- **Terminal** is the agent's own interface, as it is. Tabs tile in rows and columns, a drag splits them, and a shell can run on in the background.

Open tabs come back at the next start. A session that waits for you is marked wherever it is listed, and macOS tells you while ADE is in the background.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/terminal-dark.jpg">
  <img src="docs/assets/screenshots/terminal-light.jpg" alt="Three tiled terminal panes: an editor, a commit history and a file count">
</picture>

### Review

Agents write files, and the side panel shows them without leaving the session. Each pane has a panel of its own:

- **Changes** against any base, or only what this session's agent wrote. Click a line's number to leave a note, and the notes go to the agent as one message.
- **Files** in an editor, with Vim keys if you like. Markdown reads as Obsidian shows it, with links, Mermaid and TeX, and PDFs, tables, pictures, sound and film open in place.
- **A browser** for the pages the pane serves, and for the dev servers named in `.claude/launch.json`.

**Folders** turns the window around a folder instead, as an editor is laid out, with its sessions beside. **Source Control** stages and commits, switches branch, adds a worktree and draws the history as a graph.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/folders-dark.jpg">
        <img src="docs/assets/screenshots/folders-light.jpg" alt="The Folders view: a folder's tree, a file in the middle and its session beside">
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/source-dark.jpg">
        <img src="docs/assets/screenshots/source-light.jpg" alt="Source Control: the changed file, the history as a graph, and the change compared in the middle">
      </picture>
    </td>
  </tr>
  <tr>
    <td align="center"><b>Folders</b><br>A folder's files in the middle, its sessions beside.</td>
    <td align="center"><b>Source Control</b><br>Stage and commit, with the history as a graph.</td>
  </tr>
</table>

### Phone

Turn on phone access, scan a code, and your phone opens a page that the app on your Mac serves. There is no app to install, no relay and no account. The phone lists the sessions by domain, reads one as a chat, sends it a message, answers what it asks, stops its turn, and starts a new session. It reaches your Mac on the same Wi-Fi or over a private network of yours, and a Mac on power stays awake while phone access is on.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/phone-dark.jpg">
    <img src="docs/assets/screenshots/phone-light.jpg" width="640" alt="A paired phone's page, twice: the sessions by domain, and one session as a chat that ends with a question and replies to tap">
  </picture>
</p>

### Hosts

A host is any machine your `ssh` reaches. ADE runs your own `ssh`, so your keys, jump hosts and `~/.ssh/config` apply. Everything that goes to a host shares one connection, and nothing is installed there. Open a shell on a host, run a Claude Code session there as a terminal or a chat, and watch its load in the monitor.

### Routines

A routine gives an agent a prompt on a schedule: every few hours, daily, monthly, or as `cron`. It keeps one session in its domain and goes on in it at each run, so its work sits with the rest. Routines run while ADE is open, and a time missed while it was closed runs once it is back.

### Tools for agents

Agents can use the window, not only run in it. An MCP server and the `noema-ade` command give every agent the same tools: show you a file, the changes or a running page; look at a page it changed, as a screenshot; draw an architecture, a flow or a chart in the chat; keep the task list you follow; end a turn with replies to choose from; and read, start or message other sessions of any agent. A guide that ships with the app teaches each agent to use them well.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/visual-dark.jpg">
  <img src="docs/assets/screenshots/visual-light.jpg" alt="A chat where the agent drew how memory survives a restart, and ended its turn with a question and three replies to choose from">
</picture>

### Usage and monitor

See each agent's plan limits as the agent reports them, and the tokens used by day, agent, model and session, read from the agents' own records on your Mac. The monitor shows processors, memory, disks and network for this Mac or a host, and what each pane's processes use.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/usage-dark.jpg">
        <img src="docs/assets/screenshots/usage-light.jpg" alt="Settings, Usage, Analytics: tokens by day stacked by agent, and the sessions that used the most">
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/profile-dark.jpg">
        <img src="docs/assets/screenshots/profile-light.jpg" alt="Settings, Profile: a name, lifetime figures and a year of token activity">
      </picture>
    </td>
  </tr>
  <tr>
    <td align="center"><b>Usage</b><br>Tokens by day, agent, model and session.</td>
    <td align="center"><b>Profile</b><br>A year of activity, on this machine.</td>
  </tr>
</table>

### Themes

**Noema**, the default, is quiet in light and in dark and draws the map as an ink graph. **Galaxy** draws your domains as stars on a night sky. Both take any font you have installed, the window zooms, and every shortcut can be rebound. [Themes](docs/themes.md) says how to make one.

<img src="docs/assets/screenshots/galaxy.jpg" alt="ADE in the Galaxy theme, with domains drawn as stars">

## Agents

ADE runs three agents and treats them alike wherever each allows it.

| | Claude Code | Codex | Antigravity |
| --- | :-: | :-: | :-: |
| Terminal, the agent's own interface | ✓ | ✓ | ✓ |
| Chat | ✓ | ✓ | ✓ |
| ADE's tools, task list and drawings | ✓ | ✓ | ✓ |
| Plan limits and token usage | ✓ | ✓ | ✓ |
| Fork a chat from any turn | ✓ | ✓ | |
| Put back the files a turn changed | ✓ | | |
| Sessions and chats on an SSH host | ✓ | | |

## Install

Download the disk image from [Releases](https://github.com/noema-kit/noema-ade/releases/latest) and move Noema ADE to Applications. It runs on Apple silicon and Intel Macs.

The app is not notarised, so macOS asks once. Open it, then choose **Open Anyway** in System Settings › Privacy & Security, or run:

```sh
xattr -dr com.apple.quarantine "/Applications/Noema ADE.app"
```

ADE needs at least one of [Claude Code](https://github.com/anthropics/claude-code), [Codex](https://github.com/openai/codex) or the Antigravity CLI (`agy`), installed and signed in as you use it in a terminal.

## Get started

1. **Make a domain.** Click **+** on Domains, or double-click the map. A folder's path as the name imports its tree.
2. **Add sessions.** **New session** (⌘N) starts one with any agent, and **Add existing** brings in sessions from every agent's history.
3. **Work.** Click a session to open it. ⇧⌘J turns between chat and terminal, ⌃⌘V splits, ⇧⌘E lists the folder's files, ⇧⌘P runs any command by name, and ⌘/ lists every shortcut.
4. **Take it along.** Settings › Phone turns phone access on and shows the code to scan.

ADE lists a session once it is in a domain, so the map holds only the work you mean to keep.

## How it works

- **Agents own their sessions.** A terminal runs `claude --resume`, `codex resume` or `agy --conversation`. A chat speaks to the same agent without a terminal: Claude Code's stream-json, `codex app-server`, or ACP for Antigravity. ADE stores only where each session belongs, your routines and your settings.
- **One core decides.** A Rust core holds every rule and answers each request with a snapshot. The window, the command-line tool and a local web server pass requests to it, and the interface only draws what comes back.
- **Nothing extra.** The interface is HTML and TypeScript without a framework. Panes run your login shell with your environment, and the look uses your installed fonts.

## Documentation

- [Design](docs/design/README.md): what ADE does, and why
- [Architecture](docs/architecture/README.md): how it is built
- [Tools](docs/architecture/tools.md): what agents can ask of ADE
- [Themes](docs/themes.md): how to make a theme
- [Development](docs/development.md): building and releasing
- [Testing](docs/testing.md): the suites and the measures

## Build from source

With Rust 1.95 and Node.js 22.17 or later:

```sh
cargo run -p noema-ade     # the desktop app
scripts/ui.sh               # build the interface for serve
cargo run -- serve          # the interface at http://127.0.0.1:4270
cargo run -- --help         # the command-line tool
```

[Development](docs/development.md) covers the checks and a release, and [Testing](docs/testing.md) the tests.

## Status

Noema ADE is young and changes quickly. The app is for macOS. `main` may hold features the latest release does not have yet: the [release notes](https://github.com/noema-kit/noema-ade/releases) say what each release brings, and [Later](docs/design/README.md#later) lists what is to come.

ADE is the first tool of [Noema Kit](https://github.com/noema-kit), a set of tools for an AI-native personal knowledge system.

## Licence

[MIT](LICENSE)
