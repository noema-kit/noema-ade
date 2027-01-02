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
scripts/test.mjs perf    # its measures, in about a minute
```

[Testing](testing.md) tells how the last two work.

## Pictures

`docs/assets` holds every picture the README, these pages and the website show.

| Folder | Holds |
| --- | --- |
| `screenshots/` | The app, light and dark, as `scripts/screenshots.sh` takes it. |
| `icons/` | Links to the app's own icons. |

`scripts/screenshots.sh` builds a made-up world and photographs it in a headless Chrome, so nothing of yours shows: domains, sessions of every agent, a year of tokens, a profile, one session's turn for the chat beside its changes and another's that draws a visual and ends with a next-step box. The phone's picture is the phone's own page, twice, in frames of the window's page. It needs macOS, for `sips`, Chrome, `python3` and `node`.

## Website

`docs/site` is the product page: one HTML file, a stylesheet and a script, with no build step. It wears the app's Noema theme, follows the system's light and dark, and asks nothing of another site.

```sh
python3 -m http.server 4390 --directory docs/site   # the page at http://127.0.0.1:4390
```

The page draws the app rather than showing pictures of it: the window in its head, the plates under it and the phones are HTML in the theme's colours. Only its last row of pictures comes from `docs/assets`, through the link `assets`. Three things are kept in step with the app by hand:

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
