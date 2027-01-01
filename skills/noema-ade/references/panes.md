# Panes: shells and terminals

A pane is a tab of ADE's window that runs a shell, an agent or a server. The
pane tools read any pane's terminal and type into a shell, where the person
watches it happen and can stop it.

Use your own shell for a short command whose output you need now. Use a pane
for what the person should see and can stop: a long build, a test watcher, a
log, a server of files. A command typed into a pane is not tied to your turn,
so it goes on when your turn ends.

```text
noema-ade pane list
noema-ade pane read PANE [--lines N]
noema-ade pane send PANE TEXT [--no-return]
noema-ade pane wait PANE [--text TEXT] [--timeout SECONDS]
noema-ade pane open [--folder DIR] [--name NAME]
```

## The tools

- `pane_list` gives a line for each pane: its name, what it runs (`shell`, or
  an agent's `chat` or `terminal`), its title, its folder and how it stands
  (`in front`, `background`, `ended`). Yours is marked `you`. Use the names
  for the other pane tools. A title may change, so keep the name.
- `pane_read PANE` gives the last 80 lines of a terminal, or as many as
  `lines` says. A chat pane has no terminal: its answer names the session to
  read instead, with `session_read`.
- `pane_send PANE TEXT` types a line into a shell and presses Return. Only an
  idle shell takes typing: not your own pane, not an agent's, not one that
  has ended. A text of several lines is typed line by line, each with its
  Return. `no_return` leaves the line typed and not run, for the person to
  look at first.
- `pane_wait PANE` waits until the shell is back at its prompt; `text` waits
  until that text shows in the pane instead, which also works for a pane that
  is no shell. It answers with the last lines, so you rarely need a
  `pane_read` after it. A wait lasts at most 240 seconds, 120 unless
  `timeout` says.
- `pane_open` opens a shell in a new tab behind the pane the person looks
  at, in your folder unless `folder` names another, and answers its name.
  ADE does not approve it by itself, so the person may be asked. Open one
  only when no idle shell fits, and give it a `name` that says what it is
  for.

## A run, from start to end

A command in a shell the person opened:

1. `pane_list`, to find the shell by its folder and title.
2. `pane_read` it, to see that it waits at its prompt and what it last ran.
3. `pane_send` the command.
4. `pane_wait` for its prompt.
5. Report what the last lines say: that it passed, or the lines that say why
   it failed. Say which pane it ran in.

A server or a watcher, which never comes back to its prompt, is waited on by
what it prints when it is ready:

```text
noema-ade pane open --name "docs server" --folder docs
noema-ade pane send PANE "python3 -m http.server 8000"
noema-ade pane wait PANE --text "Serving HTTP"
```

Then `page` draws `localhost:8000`. Tell the person the pane runs on and what
it is called, and that Ctrl-C in it stops it.

## What a wait answers

| It answers | Means | Do |
| --- | --- | --- |
| At its prompt, with its last lines | The command ended | Read the lines: the prompt says it ended, not that it passed |
| The text shows, with its last lines | What you waited for was printed | Go on |
| Still waiting after the seconds you gave | It runs on | Wait again, rather than sleeping. After a few waits of a command that should be quick, read the pane: it may be asking something |
| It ended | The pane's program is gone | Read what it left with `pane_read` |

As a command, an unmet wait exits 1, so `noema-ade pane wait PANE && …` stops
there.

## Rules

- Read before you send: a shell that still runs something, or waits at a
  question, is not idle, and what you type goes to that program.
- The person watches that shell. Send what they asked for, one command at a
  time, and never something destructive they didn't ask for.
- A shell that asks a question, as for a password or a yes, waits for the
  person. Tell them which pane waits and for what; never answer it.
- An agent's pane takes no typing: tell its session something with
  `session_send`. Never answer its question or its request for permission;
  tell the person that it waits.
- A line that was typed has not yet run to its end: wait for the prompt
  before you report, and don't send it again because nothing showed.
- Leave the person's panes open. You close nothing: a shell you opened stays
  for the person to close.

## When it fails

| The answer says | Do |
| --- | --- |
| No open pane is called that | `pane_list`, and take a name it gives |
| More than one pane is called that | Give the name `pane_list` gives, not the title |
| That is your own pane | Run it in your own shell instead |
| It is not a shell at work in its terminal | It runs an agent or a chat: use `session_send` to tell it something, or `pane_open` for a shell |
| It has ended | Open another with `pane_open` |
| Only a shell on this Mac is waited on for its prompt | Give `text` to wait for instead |
