# Testing

```sh
scripts/test.mjs         # the interface's suites, in about half a minute
scripts/test.mjs perf    # its measures, in about a minute
```

`scripts/test.mjs` builds the interface first, and that build fails on a type error. `npm run check` in `ui/` checks the types alone. Name suites to run only those, as `scripts/test.mjs chat hosts`. The core's own tests run with `cargo test`.

## Suites

A suite is a file of `ui/src/test/suites`, for one part of the window. Its cases drive the interface from inside the page, as a person would, and build on one another in the order written. Each suite runs alone in a made-up world of its own, so suites run side by side, one that fails can be run again by itself, and nothing of yours is read or changed but what this machine is doing, for the monitor. `scripts/test/worlds.mjs` makes a world:

- a store, sessions with a reply's tokens each, and a small Git repository;
- a file of each kind that has a viewer, made byte by byte by `scripts/test/shelf.mjs`;
- an `ssh` config that names one host;
- [stand-ins](#stand-ins) for the agents, for `ssh`, which runs what it is given on this machine, for the Keychain, and for the program that opens links.

Each case is told of as it ends. The first that fails ends its suite and says what the page showed then: an error nobody caught, its message to the person, each tab's last line, and the requests the core refused or had not answered. `--waits` lists under each case what it waited for longest, as a case that failed always does.

To add a case, write `test(name, run)` in the suite it belongs to, or a new file for a new part. `harness.ts` gives `before`, for what readies the map, `until`, which waits for something and says what it waited for, and `expect`; `page.ts` reads the page and acts on it. `until` looks again by the clock, which a slow page falls behind: a check that also acts, as by scrolling, waits for the frame (`painted`) before the next look. The suites shorten ADE's waits (`ui/src/shared/timing.ts`), and a case that tests one waits it out.

## Where the page shows

- **WebKit**, on a Mac, which ADE's window draws with: a window off every screen that never takes the keys (`scripts/test/webkit.swift`, compiled on first use, which needs Xcode's command line tools).
- **A headless Chrome** elsewhere, or with `--chrome`; `CHROME` names another Chromium browser.
- **The desktop window**, with `--window`, one suite after another. This alone proves what only the window does: its commands, its version and zooming. Run it before a release, with the window in front and your hands off it.

On GitHub the CI workflow runs the suites and the measures on Linux for each push to `main` and each pull request, with the measures allowed five times their budget. A page under test there is told it is on a Mac, and a pane's shell is Bash, as a Mac's `sh` is. CI cannot tell what only a Mac shows: the core's and the window's own code for it, and the interface in WebKit. Run everything on a Mac before a release.

## Measures

`scripts/test.mjs perf` runs the files of `ui/src/test/perf` the same way, one at a time: what the core answers (`core`), panes and tabs (`panes`), a long chat (`chat`), the map and lists (`list`), and a large picture, drawing and PDF sized and moved about in (`viewers`). Their world holds about 500 Claude Code and 250 Codex sessions over 30 folders, with chats of up to 400 turns and one whose last turn is two thousand steps long. `SCALE=2` doubles the counts.

- `measure(name, operation, { repeat, budget, frame })` times an operation from inside the page to the frame painted after it, and notes its median and the longest gap between frames while it ran.
- `note(name, value, allowed)` notes any other figure: the elements a closed tab leaves behind, how far what is read moved by itself while a long chat is read up, what a frame of a turn's marks costs.

A figure over what it is allowed fails the case, and `BUDGET=3` allows each three times as much, for a slower machine. The figures are printed with each case and written to `target/perf.json`, to compare runs. A suite over its budget is measured once more and fails when it is over again: a shared machine stalls for a frame now and then, which a slow page does every time.

Measure in WebKit, as what costs it differs from what costs Chrome. A mark that turned as a layer cost Chrome 40 µs a frame and WebKit 1.5 ms, with four long chats kept behind the one in front, because WebKit then works out the page's every layer again.

## Stand-ins

`scripts/stand-ins/chat/` keeps one short real turn of each agent in its structured mode, with the same turn's record beside it: Claude Code 2.1.333 (`claude -p` on `stream-json`), Codex 0.172.0 (`codex app-server`) and Antigravity 1.5.21 (`agy acp`). In each the agent reads a file, changes it and runs a command, asking leave on the way; Claude Code asks a question first. The core's chat tests read them. Record them again when an agent changes what it sends, and make each fit to keep:

- the folder becomes `/work/demo` and the home `/Users/me`;
- the lists of tools, commands and models are cut to a few;
- what tells of the account, the machine, its MCP servers and its hooks is taken out;
- of Codex's rollout only its events stay.

The scripts beside them stand in for each agent in the suites, playing the kept turn for each message under IDs of their own:

- `claude` answers the greeting as the agent did, says what it runs with and changes it when asked, waits where the agent was given an answer, and ends the turn when told to stop. Told of a plan, it first makes a task list, starts background work and offers a shell block to run; it tells how full its context is, stops background work and puts files back. On a host it keeps the session's record there.
- `codex` starts, resumes or forks a thread, lists two models and no skills, and tells how full the context is.
- `agy` speaks ACP: it opens a session that `agy` lists and adds the kept transcript to the conversation's.

The task list, background work, sub-agents, context use, file rewind and forks are tested from the shapes those versions gave them, not from kept turns.
