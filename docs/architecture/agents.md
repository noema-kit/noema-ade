# Agents

How ADE speaks to Claude Code, Codex, Antigravity and the agents named in Settings. [Design › Sessions](../design/sessions.md) says what a person sees.

## One interface

Each agent is a type in `agent`, and `Agent::behaviour` is the one place an agent's name becomes its type. What ADE asks of an agent is one trait, `Behaviour`, made of four parts, each defined beside the code that uses it, which knows no agent:

| Part | Asks |
| --- | --- |
| `agent::Sessions` | Where its records are, how its sessions are listed and renamed, the commands that open or start one, as a chat or in a pane, and which command typed in a shell runs its interface on a session |
| `chat::Chat` | How its record reads as rows, the driver that speaks to it, and how it forks, finds pictures, sub-agents and the files it wrote |
| `usage::Usage` | The tokens a record holds, and how its plan limits are found |
| `search::Search` | What was said in a record |

An agent implements each part in its own folder:

```
agent.rs                 Agent, Behaviour, Sessions
agent/claude.rs          Claude: sessions
agent/claude/chat.rs     Chat
agent/claude/usage.rs    Usage
agent/claude/search.rs   Search
```

and so `codex` and `antigravity`. `acp` has `chat.rs` only, as ADE reads no record of an agent named in Settings. A part's methods default to what an agent without it does, so an agent implements only what it has.

What stays outside `agent` is what only one agent can do: only Claude Code runs on hosts, as ADE follows only sessions whose ID it chose.

## Claude Code

| Action | Interface |
| --- | --- |
| List | Transcript files, `~/.claude/projects/<project>/<session-id>.jsonl` |
| Title | Last `custom-title` record, else `ai-title`, else `last-prompt`, else the first typed prompt or command |
| Rename | Append a `custom-title` record, as `/rename` does, and keep the file's modification time |
| Folder | `cwd` of the first record that has one |
| Last activity | File modification time |
| Open | `claude --resume <id> --permission-mode auto` in the session's folder |
| Start | `claude --session-id <uuid> --permission-mode auto` with an ID ADE chooses, and `--name` when named |
| Theme | In a pane, `--settings` swaps Claude Code's theme for its light or dark counterpart to match the pane, for that run only |

Read from Claude Code 2.1.330 on macOS. The transcript format is undocumented, so ADE reads only these fields, and reads a transcript again only when its time or length has changed.

## Codex

| Action | Interface |
| --- | --- |
| List | Rollout files, `~/.codex/sessions/<year>/<month>/<day>/rollout-<time>-<id>.jsonl`, or `.jsonl.zst` once Codex has compressed them. Only sessions from the terminal, editor and desktop apps, as `codex resume` lists them, not sub-agents or non-interactive runs |
| Title | Last name for the session in `~/.codex/session_index.jsonl`, else the first prompt typed. A session with neither is empty and left out |
| Rename | Append a name to `session_index.jsonl`, where `codex resume` also finds sessions by name |
| Folder | `cwd` of the first record, `session_meta` |
| Last activity | File modification time |
| Open | `codex resume <id> --approve-for-me` in the session's folder |
| Start | `codex --approve-for-me` in the folder. Codex chooses the ID, so ADE holds the session under a stand-in key and takes Codex's ID once Codex lists a new session in that folder, moving its domains and its kept pane along. A name given is written once Codex has stored it |

Read from Codex 0.171.0 on macOS. `CODEX_HOME` moves the folder, as it does for Codex.

## Antigravity

| Action | Interface |
| --- | --- |
| List | Conversation summaries in the SQLite file `~/.gemini/antigravity-cli/conversation_summaries.db`, read only. Only conversations with a step and a file in `conversations/`, as `agy`'s `/resume` lists them, not sub-agents |
| Title | `title` in the conversation's annotations, `annotations/<id>.pbtxt`, else the summary's title, else the first line of the summary's `preview`, its first message. A new conversation has only the preview, so ADE recognises the session it started from its first message |
| Rename | Set `title` in the annotations, where `agy` keeps the names given to conversations and copies them into its summaries |
| Folder | First `file://` URI in the summary's `workspace_uris`, else the folder its last prompt was typed in, from `history.jsonl`. An `agy` started in another folder can write the summary again without one |
| Last activity | The later of the summary's time and the conversation file's modification time |
| Open | `agy --conversation <id> --mode auto` in the conversation's folder |
| Start | `agy --mode auto` in the folder. `agy` chooses the ID, so ADE follows the first new conversation in that folder, as for Codex |
| Theme | In a pane, `--settings` swaps a light or dark `colorScheme` for its counterpart to match the pane, for that run only |

Read from the Antigravity CLI, `agy` 1.5.18, on macOS. `agy` always uses that folder. `NOEMA_ADE_ANTIGRAVITY_HOME` points ADE elsewhere, for tests.

## Agents named in Settings

An agent of kind `acp` is run as a shell runs its command, `/bin/sh -c '<command>'`, in the session's folder, and only as a chat. ADE speaks to it [over ACP](driving.md#over-acp).

Its record is the agent's own and unread, so ADE keeps its sessions as it keeps [those on hosts](hosts.md#sessions): once the agent answers `session/new`, the session is kept with the agent's name, its folder and a title, the one `session_info_update` gives, else the first words sent, until the person names it.

Its chat starts the agent when it shows, takes the replay as its rows, and keeps them when the agent ends; a keeper found again tells them all again.

## MCP servers and skills

Settings manages what each agent has for every project, in the agent's own settings. ADE keeps no list of its own and hands an agent no server but [its own](tools.md#giving-agents-the-server).

`mcp` reads the servers of each agent into one table, a row a name and a column an agent, and changes them only by the agent's own command, run in the login shell's environment:

| Agent | Its servers | Installed and removed by |
| --- | --- | --- |
| Claude Code | `mcpServers` of `.claude.json` | `claude mcp add-json --scope user`, `claude mcp remove --scope user` |
| Codex | `mcp_servers` of `config.toml` | `codex mcp add`, `codex mcp remove` |
| Antigravity | `mcpServers` of `mcp_config.json` | `agy mcp add`, `agy mcp remove` |

A server installed for another agent goes there with its command or address, its variables and its headers; Codex's command takes no headers, so a server that is sent some is refused there. The page is told a server's command or address, without its variables, its headers and an address's query, where a key may be. What else an agent keeps for a server, as the folder it starts in or its tools' approvals, no command writes: the page is told those keys, and asks before a removal that loses them. A server removed is held until ADE quits, so the switch that removed it puts it back, also once no agent has it.

`skills` does the same for skills, each a folder with a `SKILL.md`, whose description is read from its front matter:

| Agent | Its own folders | What comes with it |
| --- | --- | --- |
| Claude Code | `skills` under its configuration folder | The skills of each plugin its settings turn on, and those its account brings to `skills/synced` |
| Codex | `skills` under its home, and `.agents/skills` beside it | `skills/.system` |
| Antigravity | `config/skills` beside its folder | `builtin/skills` of its folder |

A skill is added from the folder it is kept in, by a symbolic link in each agent's own folder, so there is one copy, and installed for one more agent the same way. Removing it from an agent takes the link. Where the agent's folder holds the skill itself, the folder moves to the first agent that links to it, and one no agent links to goes to the Trash. What comes with an agent is listed and left as it is, and no link is made to it: a plugin's folder moves with each version.
