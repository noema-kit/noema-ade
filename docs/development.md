# Development

## Run

Requires Rust 1.95, which `rust-toolchain.toml` selects, Node.js 22.17 or later for the interface, and Claude Code, Codex or Antigravity sessions on this machine.

```sh
cargo run -p noema-ade         # the desktop window
cargo run -- serve              # the same map at http://127.0.0.1:4270
cargo run -- sessions           # any command, without the window
cargo run -- monitor            # what the machine is doing, once
cargo run -- monitor --host lab # the same for a host, over SSH
```

Plain `cargo` commands leave the window out, because it pulls in a web view. Name it with `-p noema-ade`, or use `--workspace`. The first build takes a few minutes, because development builds optimise the core and every dependency.

The interface in `ui/` is TypeScript, which `scripts/ui.sh` checks and builds into `ui/dist`, fetching its packages on first use. Building the window runs it whenever the interface changed, since the app holds `ui/dist` inside itself. `serve` reads `ui/dist` as it runs, so run `scripts/ui.sh` after a change, or leave `npx vite build --watch` running in `ui/`, which rebuilds without checking types. Run `scripts/ui.sh` after deleting `ui/dist` too: nothing else tells the window's build that it is gone.

| Variable | Effect |
| --- | --- |
| `NOEMA_ADE_STORE` | The store file, in place of the per-user one. `--store` does the same. |
| `NOEMA_ADE_CLAUDE` | The Claude Code executable, when it is not `claude` on the `PATH`. |
| `CLAUDE_CONFIG_DIR` | Where Claude Code keeps its sessions, as Claude Code itself reads it. |
| `NOEMA_ADE_CODEX` | The Codex executable, when it is not `codex` on the `PATH`. |
| `CODEX_HOME` | Where Codex keeps its sessions, as Codex itself reads it. |
| `NOEMA_ADE_ANTIGRAVITY` | The Antigravity CLI executable, when it is not `agy` on the `PATH`. |
| `NOEMA_ADE_ANTIGRAVITY_HOME` | Where ADE reads Antigravity's conversations, in place of `~/.gemini/antigravity-cli`. `agy` itself does not read it. |
| `NOEMA_ADE_SSH` | The program ADE reaches hosts with, when it is not `ssh` on the `PATH`. |
| `NOEMA_ADE_SSH_CONFIG` | The file ADE reads hosts from, in place of `~/.ssh/config`. `ssh` itself does not read it. |
| `NOEMA_ADE_SECURITY` | The program ADE keeps hosts' passwords with, in place of the macOS Keychain's `/usr/bin/security`. |

## Check

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
scripts/test.mjs         # the interface's suites, in about half a minute
scripts/test.mjs perf    # its measures, in about 40 s
```

`scripts/test.mjs` builds the interface first, and that build fails on a type error. `npm run check` in `ui/` checks the types alone. Name suites to run only those, as `scripts/test.mjs chat hosts`.

A suite is a file of `ui/src/test/suites`, for one part of the window: the map, the sessions, panes, tiling, the terminal, files, viewers, tools, chats, turns, agents, hosts, the phone's page, routines and settings. Its cases drive the interface from inside the page, as a person would, and build on one another in the order written. Each suite runs alone in a made-up world of its own (`scripts/test/worlds.mjs`): a store, sessions with a reply's tokens each, a small Git repository, a file of each kind that has a viewer, made byte by byte (`scripts/test/shelf.mjs`), an `ssh` config that names one host, and stand-ins for Claude Code, Codex, Antigravity, `ssh`, which runs what it is given on this machine, the Keychain, and the program that opens links. So suites run side by side, nothing of yours is read or changed but what this machine is doing, for the monitor, and a suite that fails can be run again by itself.

Each case is told of as it ends. The first that fails ends its suite and says what the page showed then: an error nobody caught, its message to the person, each tab's last line, and the requests the core refused or had not answered. `--waits` lists under each case what it waited for longest, as a case that failed always does.

On a Mac the page is WebKit's, which ADE's window draws with, in a window off every screen that never takes the keys (`scripts/test/webkit.swift`, compiled on first use, which needs Xcode's command line tools). `--chrome` gives it to a headless Chrome, as happens elsewhere; `CHROME` names another Chromium browser. Neither is the desktop window: `--window` runs the suites there, one after another, which also proves what only the window does, its commands, its version and zooming. Run that before a release, with the window in front and your hands off it.

To add a case, write `test(name, run)` in the suite it belongs to, or a new file for a new part. `harness.ts` gives `before`, for what readies the map, `until`, which waits for something and says what it waited for, and `expect`; `page.ts` reads the page and acts on it. `until` looks again by the clock, which a slow page falls behind: a check that also acts, as by scrolling, waits for the frame (`painted`) before the next look. The suites shorten ADE's waits (`ui/src/shared/timing.ts`), and a case that tests one waits it out.

`scripts/stand-ins/chat/` keeps one short real turn of each agent in its structured mode, with the same turn's record beside it: Claude Code 2.1.333 (`claude -p` on `stream-json`), Codex 0.172.0 (`codex app-server`) and Antigravity 1.5.21 (`agy acp`). In each the agent reads a file, changes it and runs a command, asking leave on the way; Claude Code asks a question first. The core's chat tests read them. Before they were kept, the folder became `/work/demo` and the home `/Users/me`, the lists of tools, commands and models were cut to a few, and what told of the account, the machine, its MCP servers and its hooks was taken out; of Codex's rollout only its events are kept. Record them again when an agent changes what it sends.

The scripts beside them stand in for each agent in the suites, playing the kept turn for each message under IDs of their own:

- `claude` answers the greeting as the agent did, says what it runs with and changes it when asked, waits where the agent was given an answer, and ends the turn when told to stop. Told of a plan, it first makes a task list, starts background work and offers a shell block to run; it tells how full its context is, stops background work and puts files back. On a host it keeps the session's record there.
- `codex` starts, resumes or forks a thread, lists two models and no skills, and tells how full the context is.
- `agy` speaks ACP: it opens a session that `agy` lists and adds the kept transcript to the conversation's.

The task list, background work, sub-agents, context use, file rewind and forks were seen on Claude Code 2.1.333 and Codex 0.172.0 and are tested from their shapes, not from kept turns.

On GitHub the CI workflow runs these on Linux for each push to `main` and each pull request, with the measures allowed five times their budget, as GitHub is often short of Macs. ADE is made for macOS, so a page under test there is told it is on a Mac, and a pane's shell is Bash, as a Mac's `sh` is. CI cannot tell what only a Mac shows: the core's and the window's own code for it, and the interface in WebKit. Run all of these on a Mac before a release.

## Performance

`scripts/test.mjs perf` runs the measures of `ui/src/test/perf` the same way, one suite at a time: what the core answers (`core`), panes and tabs (`panes`), a long chat (`chat`), and the map and lists (`list`). Their world holds about 500 Claude Code and 250 Codex sessions over 30 folders, chats of 400, 120 and 60 turns and a Codex one of 150, with prose, lists, code, tables, math, thinking and tool calls, and one whose last turn is two thousand steps long. `SCALE=2` doubles the counts.

`measure(name, operation, { repeat, budget, frame })` times an operation from inside the page to the frame painted after it, and notes its median and the longest gap between frames while it ran. `note(name, value, allowed)` notes any other figure: the elements a closed tab leaves behind, how far what is read moved by itself while a long chat is read up, what a frame of a turn's marks costs. A figure over what it is allowed fails the case, and `BUDGET=3` allows each three times as much, for a slower machine. The figures are printed with each case and written to `target/perf.json`, to compare runs. A suite with a measure over its budget is measured once more and fails when one is over again: a shared machine stalls for a frame now and then, which a slow page does every time.

The measures run in WebKit for a reason: what costs it differs from what costs Chrome. A mark that turned as a layer cost Chrome 40 µs a frame and WebKit 1.5 ms, with four long chats kept behind the one in front, because WebKit then works out the page's every layer again.

## Screenshots

`scripts/screenshots.sh` retakes the images in `docs/images`. It builds a made-up world, with domains, sessions of every agent, a year of tokens, a profile, one session's turn for the chat beside its changes and another's that draws a visual and ends with a next-step box, and photographs it in a headless Chrome, light and dark, so nothing of yours shows. The phone's picture is the phone's own page, twice, in frames of the window's page. It needs macOS, for `sips`, Chrome, `python3` and `node`.

## Website

`docs/site` is the product page: one HTML file, a stylesheet and a script, with no build step. It wears the app's Noema theme, follows the system's light and dark, and asks nothing of another site.

```sh
python3 -m http.server 4390 --directory docs/site   # the page at http://127.0.0.1:4390
```

The page draws the app rather than showing pictures of it: the window in its head, the plates under it and the phones are HTML in the theme's colours. Only its last row of pictures comes from `docs/images`, through a link. Three things are kept in step with the app by hand:

- **The sample world.** `site.js` draws the list and the map from the world of the screenshots, with one session at work: change its lists when `scripts/screenshots/world.py` changes its domains or sessions.
- **The icons.** `scripts/site-icons.py` copies the app's icons and the agents' logos into the page again.
- **The night sky.** `site.js` paints it as the Galaxy theme's `map.ts` does.

To look at one state, `?show=chat` or `?show=terminal` opens the window on that view, and `?domain=Agents` the map on a domain. Without scripts the window and the night sky are pictures.

The Site workflow publishes `docs/site` to GitHub Pages at each push to `main` that changes the page, the pictures or the icons.

## Release

Set the version in `Cargo.toml` and `crates/noema-ade/tauri.conf.json`, commit, then push a tag that names it, with the release notes as its message:

```sh
git tag -a v0.1.1 -F notes.md
git push origin v0.1.1
```

The message's first line is its title, such as `Noema ADE 0.1.1`, and the rest becomes the notes. Git drops lines that start with `#`, so use bold words, not headings. The Release workflow builds one app for Apple silicon and Intel, packs it in a disk image and publishes it as the tag's release, with those notes and a link to the commits. The app is signed ad hoc, not with a Developer ID, and is not notarised. To build the same disk image here for this Mac alone:

```sh
cd crates/noema-ade && npx @tauri-apps/cli@2.12.6 build --bundles app,dmg
```

## Conventions

- **Rules live in the core.** A new behaviour starts as a core function with a test. The interface only draws.
- **Errors** are `anyhow` results whose message can be shown to a person as it stands.
- **Comments** say why. A doc comment says what a caller needs to know.
- **Commits** take an imperative subject of at most 72 characters and hold one logical change.

## Vendored and generated files

| Files | Note |
| --- | --- |
| `ui/dist`, `ui/node_modules` | The built interface and its packages. Neither is committed. |
| `ui/package.json` | Pins CodeMirror's and Lezer's packages to exact versions, for the side panel's editor and Markdown, KaTeX's and Mermaid's, for its math and diagrams, and PDF.js's. `ui/public/style.css` holds the rules PDF.js's pages need, so look at a PDF after changing its version. It also pins xterm.js and its fit, WebGL, search and grapheme add-ons to exact versions of the 6.1 line, which is published only as pre-releases so far. ADE needs it: it is the first to tell a program of keys in full, which every agent asks for, and to keep a character an input method types with ⇧, and the grapheme add-on of the 6.0 line gives some emoji one cell. Move to 6.1.0 once it is released. `ui/src/terminal/xterm.ts` names the parts ADE reaches that xterm.js does not publish, so run the suites after changing a version. The app carries the licences of xterm.js, MIT, and PDF.js, Apache 2.0, in `licenses/`, and those of what PDF.js reads beside a PDF next to each in `pdfjs/`. |
| `ui/file-icons` | The signs files are drawn with: [Catppuccin's icons for VS Code](https://github.com/catppuccin/vscode-icons), under their MIT licence, each with the names and endings that take it. Written by `scripts/file-icons.mjs` from a checkout of a release, which `icons.json` names. A name upstream leaves to VS Code's table of languages, such as `.zshrc`, is added in the script's own table, not in the data. |
| `crates/noema-ade/icons/*.png`, `icon.icns`, `ui/public/icon*.svg` | Written by `scripts/icons.sh`, which needs `rsvg-convert`, from the mark's two masters, `icon.svg` in light and `icon-dark.svg` in dark. The app's icon is the light one. The page's two leave out a macOS icon's margin. |
