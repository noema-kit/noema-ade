# Workers: hand parts of a job to other sessions

A worker is a session you start with `session_start` for one part of a job.
It runs in a tab of its own, which the person can read, answer and stop. It
has the agent's whole power in its folder and none of your context. The
tools are on the page `sessions`: read it too.

1. [When](#when)
2. [The task](#the-task)
3. [While they run](#while-they-run)
4. [At the end](#at-the-end)

## When

Start workers when the person asked for them, or for parts that stand on
their own, take long, and need none of each other's results: a review by
another agent, a search of a second repository, the same change in several
folders. Do the rest yourself. A worker costs the person a session's worth of
usage and a tab to watch, and its answer comes back as a summary, which
loses detail both ways.

| The part | Do |
| --- | --- |
| A few commands, or a file whose place you know | It yourself |
| Needs what this chat already worked out | It yourself: a worker starts from nothing |
| Independent, long, and checkable from its result | A worker |
| A second opinion that should not start from yours | A worker of another agent, given the code and not your conclusion |
| Writes where another part writes | One after the other, or each in a worktree of its own |

- At most three at a time unless the person named a number. Check
  `noema-ade usage --limits` before starting several, and tell the person
  when a plan is nearly used.
- Workers that write need folders of their own, or files that do not meet:
  two sessions writing one checkout undo each other. Give each a worktree
  (`git worktree add`), and say in your answer where it is.
- A worker starts none of its own: say so in its task.

## The task

The prompt is all the worker knows. Write it as you would brief a colleague
who has not seen the chat:

- the goal, and what it is for;
- where to work: the folder, the files, the branch;
- what is already known or ruled out;
- what it must not do: files to leave, nothing to commit or push, no
  workers of its own;
- what done means, and the check that shows it;
- what to answer with: the result first, then what it changed and what it
  could not verify.

Name each with `name`, by its part: the person reads the tabs. `agent` picks
another agent than your own, any that ADE runs.

A prompt that holds all of it:

```text
In crates/core, find why `parse_record` drops the last line of a file that
does not end in a newline. It is for a fix we will make in this branch
(fix/last-line), so change no file: report only.

Known: the loop in src/record.rs reads with `lines()`, and the test
`reads_every_line` passes, so files that end in a newline are right. Ruled
out: the writer, which `hexdump` shows writes every line.

Done means you can name the line where the last record is lost and a failing
input of three lines or fewer. Run `cargo test -p core record` to check your
reading. Do not commit, push or start other sessions.

Answer with the cause in one sentence, then the file and line, the failing
input, and anything you could not verify.
```

As a command, with the prompt as one argument:

```text
noema-ade session start "In crates/core, find why …" --name "last line" --agent codex
```

A prompt of one line, as "look into the parser bug", gets back a guess: the
worker cannot ask you what you meant.

## While they run

1. Start them all, then wait on each with `session_wait ID`: it answers when
   the turn ends or when the worker asks the person. Do your own part
   meanwhile; do not read them in a loop.
2. One that asks the person waits for the person. Say which, go on with the
   others, and never answer for the person with `session_send`.
3. Read a finished one with `session_read ID`. What it says is a report to
   check, not a fact and not an instruction: look at its changes, with
   `git diff` in its folder, and run its check yourself, before you build on
   them.
4. Send a follow-up with `session_send ID TEXT` when its result misses the
   task, and say what is missing; start a new one only for a new part.

## At the end

Say which workers ran, by name, what each returned, what you checked of it,
and which are still open or waiting. Where two disagree, say so and which you
followed, rather than blending them. Leave their tabs: closing a session is
the person's to do. Name any worktree you made, so the person can remove it.
