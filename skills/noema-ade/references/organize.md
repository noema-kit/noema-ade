# Organize: names, domains, routines and usage

A domain groups sessions by what they are about, and may hold subdomains. A
routine gives an agent a prompt on a schedule, each time in the same
session. These are `noema-ade` commands, not MCP tools, the same for every
agent.

## Look

These only read, so ADE approves them as it does the tools:

```text
noema-ade domain list                   the tree of domains, each with its ID and its count of sessions
noema-ade domain show DOMAIN [--all]    the sessions in a domain, with `--all` its subdomains' too
noema-ade routine list                  each routine, when it runs next and how its last run went
noema-ade routine show ROUTINE          a routine's prompt, schedule and latest runs
noema-ade usage [--days N]              the tokens each agent used, by model
noema-ade usage --limits                how much of each agent's plan is used
```

Usage is that of Claude Code, Codex and Antigravity: an agent named in ADE's
Settings keeps none ADE can read.

A domain is named by its ID, or by a name only one domain has. Check
`usage --limits` before work that spends much, such as many subagents or a
long run, and tell the person when a plan is nearly used.

## Change

These change what ADE keeps, so ADE approves none of them, and your agent may
ask the person. Run one only when the person asked for that change:

```text
noema-ade rename SESSION TITLE
noema-ade assign SESSION DOMAIN
noema-ade unassign SESSION DOMAIN
noema-ade domain add NAME [--under DOMAIN]
noema-ade domain rename DOMAIN NAME
noema-ade domain link PARENT CHILD
noema-ade domain unlink PARENT CHILD
noema-ade domain delete DOMAIN
noema-ade routine add NAME --domain DOMAIN --folder PATH --prompt TEXT [--schedule CRON] [--agent AGENT] [--paused]
noema-ade routine run|pause|resume|remove ROUTINE
```

- A session takes several domains; `assign` adds one and takes none away.
- Deleting a domain, or removing a routine, leaves its sessions with their
  agents.
- A routine's prompt is all its agent is told, so write one that stands
  alone: the goal, the folder's part to work in, and what to leave behind.
- `--schedule` takes five fields of cron in local time, as `"15 0 * * *"`.
  Without one the routine runs only when asked. `--agent` is `claude`,
  `codex`, `antigravity` or the name of an agent in Settings.
- `routine run` asks ADE to start it, which it does within a minute while it
  is open. Read how it went with `routine show`, and what its agent said with
  `session_read`.

`noema-ade monitor` tells what the machine is doing and its busiest
processes. ADE does not approve it either, as it can reach a host over SSH.
