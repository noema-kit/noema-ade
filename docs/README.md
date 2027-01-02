# Documentation

Noema ADE is the agent-centric development environment: one window for the sessions of Claude Code, Codex and Antigravity. The [README](../README.md) introduces it and says how to install it. These pages say what it does, why, and how it is built.

| To | Read |
| --- | --- |
| Learn what a part does, and why | [Design](design/README.md) |
| Learn how it is built | [Architecture](architecture/README.md) |
| Know what agents can ask of ADE | [Tools](architecture/tools.md) |
| Build, test or release it | [Development](development.md) |
| Make a theme | [Themes](themes.md) |

## Design

[What ADE does, and why](design/README.md): its principles, its model and what comes later.

- [Window](design/window.md): the rail and its lists, the views, keys and the map
- [Sessions](design/sessions.md): starting, finding, naming, state and quitting
- [Terminal](design/terminal.md): tabs, groups, keys and colours
- [Side panel](design/side-panel.md): each pane's files, changes and pages, the lists about a folder and the Folders view
- [Chat](design/chat.md): a session as a chat
- [Routines](design/routines.md): prompts on a schedule
- [Hosts](design/hosts.md): machines over SSH
- [Phone](design/phone.md): a paired phone's page
- [Monitor](design/monitor.md): the machine and the panes
- [Settings](design/settings.md): Settings, Profile, Usage and themes

## Architecture

[How it is built](architecture/README.md): crates, core modules, interface files, requests and the local server.

- [Agents](architecture/agents.md): the one interface, and each agent's sessions
- [Store](architecture/store.md): the SQLite file
- [Interface](architecture/interface.md): the page and the map's canvas
- [Panes](architecture/panes.md): tabs, keepers and environment
- [Terminal](architecture/terminal.md): xterm.js and what the page adds
- [Chat](architecture/chat.md): reading records and the page
- [Driving](architecture/driving.md): speaking to the agents a chat runs
- [Routines](architecture/routines.md): records, the look each minute and following a run
- [Hosts](architecture/hosts.md): `ssh`, passwords, sessions and readings
- [Phone](architecture/phone.md): the door, pairing, a chat's feed and what the window does
- [Files](architecture/files.md): the `files` route, Git, viewers, Web, the editor and Markdown
- [Usage](architecture/usage.md): tokens and plan limits
- [Search](architecture/search.md): what was said
- [Monitor](architecture/monitor.md): what the machine is doing
- [Tools](architecture/tools.md): `noema-ade` commands and the MCP server agents use

## More

- [Themes](themes.md): how to make a theme
- [Development](development.md): building, testing, the website and releasing
