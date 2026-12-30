<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="crates/noema-ade/icons/icon-dark.png">
    <img src="crates/noema-ade/icons/icon.png" width="112" alt="">
  </picture>
</p>

<h1 align="center">Noema ADE</h1>

<p align="center">
  <b>The agent-centric development environment for the age of agents.</b><br>
  Claude Code, Codex and Antigravity in one window: sorted by topic, run as chat or terminal, here or over SSH.
</p>

<p align="center">
  <a href="https://github.com/noema-kit/noema-ade/releases/latest"><img src="https://img.shields.io/github/v/release/noema-kit/noema-ade?label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/platform-macOS-lightgrey" alt="macOS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT licence"></a>
</p>

<p align="center">
  <a href="https://github.com/noema-kit/noema-ade/releases/latest">Download</a> ·
  <a href="docs/design/README.md">Design</a> ·
  <a href="docs/architecture/README.md">Architecture</a> ·
  <a href="docs/themes.md">Themes</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.jpg">
  <img src="docs/images/chat-light.jpg" alt="A Claude Code session as a chat, between the sessions sorted by domain and the change its agent made">
</picture>

## Why an ADE

An IDE is built around files: you write the code and tools assist. Now agents write and run the code, and the work lives in their sessions, which each agent keeps as a flat history of its own.

Noema ADE puts the session at the centre. It adds one idea, **domains**, to sort every agent's sessions by topic, and runs each session in one window beside the files, changes and machine it works on.

| | |
| --- | --- |
| **Sorted by topic** | Sessions of every agent in nested domains, as a tree and as a map. |
| **Agent-native** | Your agents' own CLIs and records, with your own sign-in. No copies, no wrappers. |
| **Chat or terminal** | One session, two faces, one key (⇧⌘J). Read any past session as a chat at once. |
| **Keeps working** | An agent finishes its turn after ADE quits, and tabs come back as you left them. |
| **One window** | Files, Source Control, links, search, hosts, monitor and usage beside the agent. |
| **Local** | One SQLite file. Passwords in the Keychain only. Nothing installed on hosts. |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.jpg">
  <img src="docs/images/map-light.jpg" alt="The domain tree in the list, the map of domains in the middle and the Kernel domain's sessions on the right">
</picture>

## Features

| | |
| --- | --- |
| **Domains** | Nested, with several parents · on the map, size shows how many sessions and colour how recent · drag to assign |
| **Chat** | Smooth streaming · work folded per reply · tasks, sub-agents and questions answered in place · `/` commands, `@` files and pictures · fork from any turn · plan limits and what fills the context |
| **Terminal** | The agent's own CLI in tabs and tiles · drag to split · shells that run on in the background · reopened on start |
| **Side panel** | For each pane: changes against any base, with line notes for the agent · files with Markdown preview and Vim keys, PDFs, tables, pictures and film · served pages |
| **Folders** | A folder's files in the middle, its sessions beside · on the rail: Files, Source Control, Links and Search |
| **Source Control** | Stage, discard and commit · switch branch or add a worktree · the history as a graph |
| **Scheduled** | Prompts on a schedule, said in words or as `cron` · each run a new chat in its domain · a missed time runs once ADE is back |
| **Hosts** | Your `ssh` config · one shared connection · Keychain passwords · Claude Code chats and the monitor on a host |
| **Phone** | A page the app serves to a paired phone: the sessions by domain, one as a chat to tell, answer or stop, and a new one · paired by a code to scan |
| **Search** | Session titles and everything said, files and text, in one list |
| **Monitor and usage** | Processors, memory, disks and network, per pane · plan limits · tokens by day, model and session |
| **Agent tools** | An MCP server and `noema-ade` commands in every chat: show a file, the changes or a page, run dev servers, read, start and message other panes and sessions |
| **Look** | Light, dark and Galaxy · any installed font · zoom · rebindable keys |

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/folders-dark.jpg">
        <img src="docs/images/folders-light.jpg" alt="The Folders view: a folder's tree, a file in the middle and its session beside">
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/source-dark.jpg">
        <img src="docs/images/source-light.jpg" alt="Source Control: the changed file, the history as a graph, and the change compared in the middle">
      </picture>
    </td>
  </tr>
  <tr>
    <td align="center"><b>Folders</b><br>A folder's files in the middle, its sessions beside.</td>
    <td align="center"><b>Source Control</b><br>Stage and commit, with the history as a graph.</td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/terminal-dark.jpg">
        <img src="docs/images/terminal-light.jpg" alt="Three tiled terminal panes: an editor, a commit history and a file count">
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/usage-dark.jpg">
        <img src="docs/images/usage-light.jpg" alt="Settings, Usage, Analytics: tokens by day stacked by agent, and the sessions that used the most">
      </picture>
    </td>
  </tr>
  <tr>
    <td align="center"><b>Tiles</b><br>Sessions and shells in rows and columns.</td>
    <td align="center"><b>Usage</b><br>Tokens by day, agent, model and session.</td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/profile-dark.jpg">
        <img src="docs/images/profile-light.jpg" alt="Settings, Profile: a name, lifetime figures and a year of token activity">
      </picture>
    </td>
    <td width="50%">
      <img src="docs/images/galaxy.jpg" alt="ADE in the Galaxy theme, with domains drawn as stars">
    </td>
  </tr>
  <tr>
    <td align="center"><b>Profile</b><br>A year of activity, on this machine.</td>
    <td align="center"><b>Galaxy</b><br>Domains as stars. <a href="docs/themes.md">Make a theme.</a></td>
  </tr>
</table>

## Install

Download the disk image from [Releases](https://github.com/noema-kit/noema-ade/releases/latest) and move ADE to Applications. It is not notarised: open it once, then choose **Open Anyway** in System Settings › Privacy & Security, or run `xattr -dr com.apple.quarantine "/Applications/Noema ADE.app"`.

Needs one of [Claude Code](https://github.com/anthropics/claude-code), [Codex](https://github.com/openai/codex) or the Antigravity CLI (`agy`).

Build with Rust 1.95 and Node.js 22.17 or later:

```sh
cargo run -p noema-ade     # the desktop app
scripts/ui.sh               # build the interface for serve
cargo run -- serve          # the interface at http://127.0.0.1:4270
cargo run -- --help         # the command-line tool
```

## Get started

1. **Add a domain.** The **+** on Domains, or double-click the map. A folder path imports its tree.
2. **Add sessions.** **New session** (⌘N) with any agent, a strip's **+**, or **Add existing**.
3. **Work.** Click a session to open it. ⇧⌘J turns chat and terminal, ⌃⌘V splits, ⇧⌘E lists its folder's files, ⇧⌘P runs a command, ⌘/ lists every shortcut.

## How it works

- **Agents own the sessions.** Terminals run `claude --resume`, `codex resume` or `agy --conversation`; chats drive Claude Code's stream-json, `codex app-server` or ACP. ADE stores only domains, links and assignments.
- **The core owns the rules.** A Rust core answers every request with a snapshot. The window and a local web server pass requests through; the interface only draws. [Architecture](docs/architecture/README.md) maps the crates, the core's modules and the page's folders.
- **Nothing extra.** HTML and TypeScript without a framework, your login shell, your installed fonts.

## Documentation

| | |
| --- | --- |
| [Design](docs/design/README.md) | What ADE does, and why |
| [Architecture](docs/architecture/README.md) | How it is built |
| [Themes](docs/themes.md) | How to make a theme |
| [Development](docs/development.md) | Building, testing and releasing |
| [Index](docs/README.md) | Every page in one list |

ADE is the first tool of [Noema Kit](https://github.com/noema-kit), a set of tools for an AI-native personal knowledge system.

## Licence

[MIT](LICENSE)
