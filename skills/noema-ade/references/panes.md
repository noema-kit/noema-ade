# Panes: shells and terminals

`pane_list` gives each pane's name, what it runs, its folder and how it
stands; yours is marked `you`. Use those names for the other pane tools. A
title may change, so keep the name.

```text
noema-ade pane list
noema-ade pane read PANE [--lines N]
noema-ade pane send PANE TEXT [--no-return]
noema-ade pane wait PANE [--text TEXT] [--timeout SECONDS]
noema-ade pane open [--folder DIR] [--name NAME]
```

- `pane_read PANE` gives the last lines of a terminal. A chat pane has no
  terminal: its answer names the session to read instead.
- `pane_send PANE TEXT` types a line into a shell and presses Return. Only an
  idle shell takes typing: not your own pane, not an agent's, not one that
  has ended.
- `pane_wait PANE` waits until the shell is back at its prompt; `text` waits
  until that text shows instead. It answers with the last lines, so you
  rarely need a `pane_read` after it. A wait lasts at most 240 seconds. If it
  answers "Still waiting", wait again rather than sleeping. As a command, an
  unmet wait exits 1, so `noema-ade pane wait PANE && …` stops there.
- `pane_open` opens a shell in a new tab behind the pane the person looks
  at, in your folder unless `folder` names another, and answers its name.
  ADE does not approve it by itself, so the person may be asked. Open one
  when no idle shell fits; give it a `name` that says what it is for.

A typical run in a shell the person opened: `pane_list` → `pane_send` →
`pane_wait` → report what the last lines say.

## Rules

- Read before you send: a shell that still runs something, or waits at a
  question, is not idle.
- The person watches that shell. Send what they asked for, one command at a
  time, and never something destructive they didn't ask for.
- An agent's pane takes no typing: tell its session something with
  `session_send`. Never answer its question or its request for permission;
  tell the person that it waits.
- A line that was typed has not yet run to its end: wait for the prompt
  before you report, and don't send it again because nothing showed.
- Use your own shell for short commands whose output you need now. Use a
  pane for what the person should see and can stop: a long build, a test
  watcher, a log.
