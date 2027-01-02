# Files

The `files` route lists folders, reads, stats and writes files, asks Git about a repository and does what Source Control asks there, and finds a note's links. The side panel asks it every few seconds while it shows; nothing is watched, kept or indexed. [Design › Side panel](../design/side-panel.md) says what a person sees.

## Requests

| Request | Answer |
| --- | --- |
| `list` | Each folder's entries, folders first, up to 2,000, without `.git` and `.DS_Store`, and which of them their repository ignores, from one `git check-ignore` for each repository asked about |
| `read` | Text up to 4 MB; for a picture, a PDF, sound or film, by its name's ending, what it is and the [address](#files-by-address) the page loads it by, with the text too of an SVG; a CSV or TSV up to 64 MB, which past 4 MB cannot be saved; or none of these for what is larger or not text: a zero byte in the first 8,000, as Git judges. Text that does not read back as the same bytes cannot be saved |
| `stat` | Each file's modification time, to the millisecond, and length |
| `write` | Saves over the file in place, keeping its permissions and links, unless its time or length differs from when it was read; then it answers `conflict` and writes nothing, unless told to `force` |
| `changes` | Against a base, a branch's since any branch named, or a commit's against the commit before, one `git diff --raw --numstat -M`, with the files Git does not track yet where the work tree counts: the repository's name, its branch, and each change, its kind and lines added and removed, up to 1,000. With a session, the files its agent wrote |
| `diff` | The file before, against the base and under its old name if it was renamed, and after: in the work tree, in the index when what is staged is compared, or in the commit when one is |
| `log` | One `git log`: the folder's last 200 commits, each with its ID, subject, author, time and the branches and tags on it, and whether there are more |
| `repos` | The repository holding a folder, those a session worked in, the latest first, and each one's linked worktrees |
| `status` | One `git status --porcelain=v2 --branch`: the branch, its upstream and how far apart they are, and what is staged, unstaged, untracked or unmerged, up to 1,000 |
| `branches` | One `git for-each-ref`: local and remote branches, the latest first, each with the worktree it is checked out in |
| `git` | One action: stage, unstage, discard, commit, switch or add a worktree, below |
| `links` | A note's links both ways, below |
| `names` | Every file under a folder that Git tracks or would, or every file outside hidden folders outside a repository, up to 50,000 |
| `grep` | Where text occurs, in either case, through `git grep`, the first 500 places |
| `create` | Makes an empty file or a folder, and the folders above it |
| `move` | Moves a file or folder, which also renames it |
| `copy` | Copies a file or folder into a folder, under its name or the first free `name copy`, and answers where; a link is copied as a link |
| `trash` | Moves a file or folder to the Trash through `NSFileManager`, or `gio trash` elsewhere than macOS, and answers where it lies there, from where `move` puts it back; `NOEMA_ADE_TRASH` names a folder that stands in for it in tests |
| `outside` | Opens a file or folder in its own app, as a link does, or with `reveal` shows it in its folder |
| `choose` | Shows the system's panel to choose a folder or a file, starting in the nearest folder there of the one given: the desktop window's own, a sheet on the window, or for a browser one `osascript` shows, which takes a moment to start; `NOEMA_ADE_CHOOSE` stands in for both in tests. A folder answers as it is typed, from `~`; a file by its whole path; a cancel answers nothing |

Folders may start with `~`, as a session's folder is listed. `create`, `move`, `copy` and `trash` take whole paths, never write over what is there, and refuse a folder put into itself.

## Git

- **Git** is the person's own, run in the login shell's environment once that is known, with `GIT_OPTIONAL_LOCKS=0`, so a look never holds a lock an agent's own command needs, and without a repository's file monitor or a wish to reach into submodules. A look at the changes starts three processes: `rev-parse` for the top folder, branch and first commit, the diff, and `ls-files` for new files; a repository's name is asked once. A folder in no repository answers no changes; a Git that fails says why.
- **Folders opened from elsewhere** run no Git until the person asks, as a repository's own settings can name commands that `git diff` runs, such as a clean filter, and a page can ask ADE to open a folder it unpacked.
- **Bases.** Uncommitted compares the work tree with `HEAD`, unstaged with the index, staged the index with `HEAD`, and a branch the work tree with its merge base with the remote's default branch, else `main` or `master`, or with `HEAD` when there is none. A commit, named by its hexadecimal ID alone, compares with its first parent, and the first commit, as a repository with none, with an empty tree. A repository is named by its `origin` remote, else its folder.

## Source Control

Each action is the Git command a person would type, run in the person's environment with their hooks: `add --all` to stage, `restore --staged` to unstage, or `rm --cached` before the first commit, `restore --worktree` to discard, deleting files Git does not track itself, `commit -F -` with the message on its input, `add --all` first with nothing staged, `switch` and `switch -c`, and `worktree add`, with `-b` for a new branch, into `<repository>.worktrees/<branch>`. Paths go on Git's input with `--pathspec-from-file` and `--literal-pathspecs`, so no name reads as an option or a pattern. What Git says when it refuses shows as a notice. Nothing pushes, pulls or removes.

## Links

A note's links are found in the core, so the Links tab and the Markdown view agree. A link is a wiki link, `[[name#heading|words]]`, or a Markdown one, `[words](path)`, outside fenced code and code spans; a web address or other scheme is none. A wiki link resolves by name: beside the note, at the top folder, then the shortest path that ends in it; a Markdown link by its path from the note's folder, decoded, without a line after it. The notes that link to it are looked for only among those `git grep -l` finds holding its name or file name. Only a link that resolves to the note counts, never its name alone. The list holds up to 200.

## What a session wrote

What a session wrote comes from its agent's records:

- Claude Code's `Edit`, `MultiEdit`, `Write` and `NotebookEdit` tool calls, with its sub-agents';
- Codex's `FileChange` items and the `*** Update File:` headers of patches its tools applied, which older rollouts hold instead;
- Antigravity's `write_file` and `edit_file` steps.

Each session's records are kept apart, and each read again only when it changes, past the lines that name no such tool. A path given from where the agent worked is taken from the session's folder.

An agent that works through its shell writes nothing its records name, so `repos` also asks which folders its commands ran in: the folder Claude Code and Codex record each command as run in, and for all three, those a command goes to with `cd` or names with `-C`. A folder since removed counts as the nearest one left above it. Only `repos` asks, as a menu opens, not the look every few seconds.

## Files by address

The page loads pictures, PDFs, sound and film itself, in parts where it can, so a book of 200 MB opens at once and a player asks only for what it plays. `read` gives an address, `KEY/MODIFIED-SIZE/path`, and `files::shown` answers a request for it as HTTP does: whole up to 256 MB, or the part a `Range` names, up to 4 MB at a time, from where the page asks on. The window asks through a scheme of its own, `ade-file`, answered off the window's thread, and a browser with `GET /file/…` from the [local server](README.md#local-server).

- **The key** is made anew each run and told to ADE's own page alone, as any page in a browser can ask this machine for a picture. Without it nothing is answered, nor is a file of any other kind with it.
- **The time and length** are those the file was read at, so the parts of one address are never of two versions. Once the file is another, its address answers 404.
- **Each answer** is marked `sandbox` and `nosniff`, so an SVG opened by itself runs nothing. The window's content security policy lets its page load pictures, sound, film and requests from the scheme, and nothing else.

## Viewers

`side/file.ts` shows what is neither an editor's nor a note through a viewer of `viewers/`, each made for one version of a file: what draws it, its own controls and choices, how to find in it and how to go to a place in it. Once the file changes, the next viewer is laid out unseen over the one that shows until it has drawn, and one that cannot be read, as a PDF half written, is let go of. The panel's look waits for no file to load.

- **PDFs** are drawn by PDF.js (`pdf.ts`), in its build for older browsers, as a macOS behind the latest has an older WebKit. Each PDF has a worker of its own, so one that takes long holds up no other, and closing it frees all it took. `pdf-file.ts` reads 256 KB at a time, and the rest of a PDF of up to 32 MB once it shows. ADE's own style rules stand in for PDF.js's. The letters' maps, typefaces, colour profiles and decoders PDF.js asks for come with the page, in `pdfjs/`, but for the engine that would run a PDF's scripts, and forms cannot be filled in.
- **A page in a note** (`pdf-page.ts`) is a canvas at the width it shows, drawn one at a time as each comes near the view and let go of far from it, as each takes megabytes.
- **Where a PDF was left**, its page, the point at the view's corner and its size, is kept in local storage by its path, for the last 200, and follows a file renamed or moved in the tree.
- **Tables** (`table.ts`) stay the text they came as, with where each value begins, by the rules of RFC 4180. Only the rows and columns in view are drawn. WebKit draws nothing past about 33 million pixels, so rows taller than 15 million together move by more than the scroll does.
- **A picture** (`picture.ts`) is the web view's own to draw, in a box that a chat's enlarged pictures (`chat/gallery.ts`) share.
- **Sound and film** (`media.ts`) are the web view's own to play.
- **Sizing** (`stretch.ts`) is one for pictures and PDFs. While a pinch goes on, or the tab's own width changes, what shows is stretched as it was last drawn, by a transform on a layer of its own, which lays out and draws nothing again. 150 ms after the last change, or as the fingers lift, it is laid out and drawn at its new size where it was stretched to. PDF.js draws a page on the graphics processor (`enableHWA`): kept in memory, a page was copied to the screen again at each size.

## Web

The `pane` route's `served` answers the ports that a pane's process, and everything started under it, listen on: `ps -A -o pid=,ppid=` gives the processes under it, and `lsof -nP -iTCP -sTCP:LISTEN -Fpn` what each listens on, in about a tenth of a second, asked while Web shows. The workspace forbids `unsafe`, which reading a socket's TCP state through `libproc` would take. The window's content security policy lets a frame show `localhost` and `127.0.0.1` on any port, over HTTP or HTTPS, and nothing else.

## Editor

The editor is CodeMirror 6 with `@codemirror/language-data`, which loads each language as a file of that kind first opens, and `@codemirror/merge`, whose unified view shows the text before inline. A comparison wraps its lines, so a narrow panel shows each change whole. Changes makes a file's comparison only as it scrolls near the view, and again only when the file's stamp, kind or counts change, but not for the file a Revert just wrote; a Revert writes the whole file with the stamp it was read at, one after another.

Live preview is the same editor with `@codemirror/lang-markdown` and ADE's Markdown extensions. `live.ts` draws each element of the parse in place from a state field, which may stand a formula or a picture in for whole lines, and leaves an element's marks shown where the selection touches it; a move of the cursor alone draws again only the blocks it left and entered. Front matter at the head stays as written. What the note embeds is made once while it is open, as the editor lets go of all that is out of view, and tells the editor how tall it last was, by which the editor finds its way past what it has not drawn.

## Markdown

Markdown is parsed with `@lezer/markdown`, the grammar CodeMirror's Markdown support already brings, with GitHub's extensions and ADE's own for Obsidian's links, embeds, highlights, comments and tags, TeX math and footnotes, and the page is made element by element from the parse. Callouts are quotations whose first line names a kind.

TeX is drawn by KaTeX with `trust` off, and diagrams by Mermaid in strict mode, which cleans every label; both load only with the first formula or diagram, so the window starts as before, though they make up most of the app's interface by size.

HTML in a file is read with `DOMParser`, which runs and loads nothing, and only plain elements and a few attributes are copied from it. Links never navigate the page: a web address goes to the browser, a path opens in ADE. Pictures come [by address](#files-by-address); one elsewhere shows as its words. Code blocks are coloured by their language's grammar.

What else a note embeds (`embeds.ts`) is a link until it comes within 600 px of the view, and stays one where only a tab can show it. Notes within notes end four deep, or at one already shown on the way there, which would go on without end. The panel's look asks about the files embedded as it does about the note's own, and draws again only what changed.

**The reader's place** (`place.ts`). What loads above the view moves all that is under it, and WebKit does not make up for that. So the note keeps the block the view starts in where it is, lifted as [the chat](chat.md#the-page) lifts its column, by the same `shared/lift.ts`. What a link or the outline went to is held at the top until nothing has changed for 1.5 s or the person scrolls. Each block is known by where in the text it was drawn from, so preview and Live preview start at the same place.

## Opened from elsewhere

The app declares itself an editor of `public.text` at the Alternate rank, so the Finder lists it under Open With without taking any kind from another app, and claims the `noema-ade` scheme in `crates/noema-ade/Info.plist`, which the bundler merges into its own. macOS hands both to the running app, or starts it, as an `Opened` event.

The window keeps the files and folders asked for, as `file://` addresses or `noema-ade://open?path=…&line=…&column=…`, and tells the page, which takes them when it starts and whenever told. Any other address is ignored. `noema-ade open` makes such an address of a path, from where it is run, and hands it to `/usr/bin/open`, or to `NOEMA_ADE_OPEN` in tests. Such a file opens without its repository's Git, as [Git](#git) says.
