// What the side panel's parts share: the page's helpers lent to them, the
// panel each pane keeps, with the folder it follows and that folder's
// changes, the tabs a panel holds, and the rows and file menu its lists
// draw. The panel is `side.ts`; its tabs are made in `file.ts`, `changes.ts`
// and `web.ts`, and its tree is `tree.ts`.

import type { Sheet } from "../app/state";
import { button, el } from "../shared/dom";
import { menu, menuItem } from "../shared/menu";
import { nameOf, parentOf, relative } from "../shared/path";
import type { Change, ChangeKind, Changes, Commit, FilesReply, Repo, SessionKey } from "../shared/types";

/** What the page lends the panel. A pane is named by its own number, and null names none. */
export interface SideLent {
  files(command: string, args: object): Promise<FilesReply>;
  toast(message: string, action?: { label: string; act: () => unknown }): void;
  /** The sessions' search: `begin` as one starts, and `found` for the rows of those `query` finds, `draw` running once what was said in them is read. */
  sessions: { begin(): void; found(query: string, draw: () => void): HTMLElement[] };
  icon(name: string): SVGElement;
  /** Brings the terminal into view, where the panel lives. */
  showTerminal(): void;
  /** Gives the keys back to the active pane. */
  focusPane(): void;
  /** Opens a file, folder or web address in its own app, as the Finder would. */
  outside(path: string): Promise<unknown>;
  /** What a pane works in now: a shell's folder moves as it changes folder. */
  context(pane: number | null): Promise<Context | null>;
  /** The active pane's own number, or null with none, or with one on a host, whose files are not this Mac's. */
  activePane(): number | null;
  /** Sends `text` to the chat of a pane's session. False where it runs none as one. */
  say(pane: number | null, text: string): boolean;
  /** The ports a pane serves, lowest first. */
  served(pane: number | null): Promise<number[]>;
  /** Runs `command` in `folder` in a shell in the background, unless the one named `name` runs still, and answers that shell's pane, by the core's number. */
  start(name: string, folder: string, command: string): Promise<number | null>;
  /** The ports the pane the core numbers `pane` serves. */
  servedBy(pane: number): Promise<number[]>;
  /** Whether the server `name` of `folder` runs in its shell. */
  running(name: string, folder: string): Promise<boolean>;
  /** Stops the server `name` of `folder`, closing its shell. */
  stop(name: string, folder: string): Promise<void>;
  /** Brings the shell the server `name` of `folder` runs or ran in into view. */
  logs(name: string, folder: string): Promise<void>;
  /** Tells that a pane's panel holds other tabs now, to keep for the next run and to mark its tab by. */
  changed(pane: number | null): void;
  /** Shows the Folders view, a folder's files in the window's middle. */
  showFolders(): void;
  /** Shows a list about the folder in front, in the column beside the rail. */
  showList(name: "files" | "changes" | "links" | "search"): void;
  /** Shows the panes docked beside a folder's files, or hides them. */
  dock(): void;
  /** Whether the panes show beside a folder's files. */
  docked(): boolean;
  /** How long ago a time was, as the session list says it. */
  ago(seconds: number): string;
  /** Asks the person for a folder, starting from `start`. */
  choose(start: string): Promise<string | undefined>;
  /** The folders the open panes on this Mac work in. */
  paneFolders(): string[];
  /** The latest sessions on this Mac that worked in `root`, in a folder of it or in one that holds it. */
  sessionsAt(root: string): Promise<(SessionKey & { title: string })[]>;
  /** Opens a shell in a pane: in `folder`, or else where a new one opens. */
  shell(folder?: string): void;
  /** Opens a session in a pane. */
  openSession(session: SessionKey): void;
}

/** What a panel follows: the folder a pane works in, and for an agent's pane, its session. */
export interface Context {
  root: string;
  session: SessionKey | null;
  /** Whether another program opened it, so Git runs there only once the person asks. */
  quiet?: boolean;
}

/** How a file's tab shows it: as itself, drawn as Markdown reads, drawn so and editable, or against its last commit. */
export type Mode = "file" | "preview" | "live" | "diff";

/** A tab as the store keeps it for the next run. */
export type KeptView = { kind: "file"; path: string; mode: Mode } | { kind: "changes" } | { kind: "page"; url: string | null };

/** A tab of a panel: a file, the changes of a repository, or a page. */
export interface View extends Sheet {
  kind: KeptView["kind"];
  home: Panel;
  /** Whether it was opened or changed out of the person's sight, and not looked at since. */
  unseen?: boolean;
  /** Asks again for what it shows. */
  refresh(): unknown;
  /** Whether it is where `place` names: a file's path, or a page's address. */
  shows(place: string): boolean;
  kept(): KeptView;
}

/**
 * A panel: its tabs, and the folder it follows. Each pane has its own, which
 * shows beside the panes; one more, of no pane, holds what is opened while
 * none is active; and each folder opened in the Folders view has one, which
 * fills the window's middle.
 */
export interface Panel {
  owner: number | null;
  root?: string; // The folder it is for and keeps to, for a folder's panel.
  tabs: View[];
  front: View | null;
  node: HTMLElement; // Where its tabs' bodies stand, the one in front showing.
  context: Context | null;
  /** The uncommitted changes of the followed folder's repository, which colour the tree. */
  changes: Changes | null;
  pinned: boolean; // Whether it keeps to a folder a file was opened from, until another pane is chosen.
}

/** The folder `panel` is about: its own, or the one its pane works in. The lists beside the rail are drawn for it. */
export const rootOf = (panel: Panel) => panel.root ?? panel.context?.root ?? "";

/** What the parts share while the page runs. */
export const shared = {
  lent: null as unknown as SideLent,
  /** The panel on screen: the active pane's. */
  panel: null as unknown as Panel,
  /** Brings a tab to the front of its panel, and closes one: the panel's to do, as `side.ts` does. */
  front: (_view: View) => {},
  close: (_view: View) => {},
  /** Tells that a panel holds other tabs now, or that one shows something else. */
  changed: (_panel: Panel) => {},
  /** Opens a pane's file in the Folders view, or a folder as the one it shows. */
  inFolders: (_path: string) => {},
  /** Has the panel look again at once, as after Git changed the repository. */
  refresh: () => {},
  /** Brings the panel on screen into sight, as a list is about to open a tab there. */
  reveal: () => {},
  /** Shows what a commit changed, in the tab of changes of the panel on screen, brought into sight. */
  compare: (_commit: Commit) => {},
  /** Lets Git run in a folder another program opened, as the person asks. */
  trust: (_panel: Panel) => {},
};

const heard: ((panel: Panel) => void)[] = [];

/** Calls `listener` whenever a followed folder's uncommitted changes change. */
export const onChanges = (listener: (panel: Panel) => void) => heard.push(listener);

/** Takes the uncommitted changes of the folder `panel` follows, and tells whoever draws by them. */
export function setChanges(panel: Panel, changes: Changes | null) {
  if (same(changes, panel.changes)) return;
  panel.changes = changes;
  for (const listener of heard) listener(panel);
}

let serials = 0; // Each tab's own number, below zero, as the panes count up from one.

/**
 * A tab for `home` and its empty body: a name and a button to close
 * it, as a pane's tab has. Its maker fills the body and gives the rest.
 */
export function makeView(home: Panel, kind: View["kind"], name: string, tip = name) {
  const title = el("span", { className: "title", textContent: name });
  const tab = el("div", { className: "tab", title: tip }, title, el("i", { className: "unsaved-dot", hidden: true }));
  const view = { serial: --serials, kind, home, tab, title, node: el("div", { className: `view ${kind}-view` }), tools: el("span", { className: "tools" }) } as unknown as View;
  tab.setAttribute("role", "tab");
  tab.append(button("close", icon("close"), "Close", () => shared.close(view)));
  tab.addEventListener("pointerdown", (event) => event.button === 0 && !(event.target as Element).closest("button") && shared.front(view));
  tab.addEventListener("auxclick", (event) => event.button === 1 && shared.close(view));
  // A file of a pane's panel can move to the Folders view, where it stays whichever pane is active.
  tab.addEventListener("contextmenu", (event) => {
    const path = (view as View & { path?: string }).path;
    if (kind !== "file" || !path || home.root !== undefined) return;
    event.preventDefault();
    menu(tab, [menuItem("Open in Folders", () => shared.inFolders(path)), menuItem("Close", () => shared.close(view))], { x: event.clientX, y: event.clientY });
  });
  return view;
}

export const files = (command: string, args: object) => shared.lent.files(command, args);
export const icon = (name: string) => shared.lent.icon(name);

/**
 * The repositories and worktrees to offer beside `context`: its folder's, and
 * those its session worked in, the latest first. A folder that runs no Git
 * until asked has none.
 */
export async function reposOf(context: Context | null): Promise<Repo[]> {
  if (!context || context.quiet) return [];
  return (await files("repos", { folder: context.root, session: context.session }).catch(() => null))?.repos ?? [];
}

// What a file holds, told by its name, which its sign draws and the theme tints.
const HOLDS: [string, RegExp][] = [
  ["Text", /\.(md|markdown|mdx|txt|rst|org|adoc|tex|pdf)$/i],
  ["Code", /\.(rs|ts|tsx|js|jsx|mjs|cjs|py|go|c|h|cc|cpp|hpp|java|kt|swift|rb|sh|zsh|bash|fish|lua|zig|css|scss|html|vue|svelte|sql|s|asm)$/i],
  ["Data", /\.(json|jsonl|ya?ml|toml|lock|csv|tsv|xml|ini|conf|cfg|env|plist)$/i],
  ["Image", /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif|heic)$/i],
];

/** A file's sign, by what its name says it holds. */
export function fileIcon(path: string) {
  const holds = HOLDS.find(([, names]) => names.test(path))?.[0];
  const drawn = icon(holds ? `file${holds}` : "file");
  if (holds) drawn.dataset.file = holds.toLowerCase();
  return drawn;
}

/** A tab's sign: its file's, or its kind's. */
export const signOf = (view: View) => (view.kind === "file" ? fileIcon(view.title.textContent ?? "") : icon(view.kind === "page" ? "web" : "changes"));

/** Whether two values hold the same data. */
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Changes

const LETTERS: Record<ChangeKind, string> = { modified: "M", added: "A", deleted: "D", renamed: "R", untracked: "U", conflicted: "!" };

/** A change's letter, as Git's short status writes its kind. */
export const letter = (kind: ChangeKind) => el("span", { className: "letter", textContent: LETTERS[kind] });

/** The lines a change added and removed, as `+3 −1`. */
export function counts(added: number | null, removed: number | null) {
  const made = el("span", { className: "counts" });
  if (added) made.append(el("span", { className: "plus", textContent: `+${added}` }));
  if (removed) made.append(el("span", { className: "minus", textContent: `−${removed}` }));
  return made;
}

/** A changed file's letter, name, folder and counts, as a row shows them. */
export function describe(change: Change) {
  const folder = change.path.includes("/") ? parentOf(change.path) : "";
  return [letter(change.kind), el("span", { className: "name", textContent: nameOf(change.path) }), el("span", { className: "folder", textContent: folder }), counts(change.added, change.removed)];
}

// Rows and menus

/** A line of muted text in a list. */
export function note(text: string, depth = 0) {
  const row = el("li", { className: "side-note", textContent: text });
  row.style.setProperty("--depth", String(depth));
  return row;
}

/** A quiet notice that fills an empty list. */
export const empty = (title: string, said = "") => el("li", { className: "side-empty" }, el("p", { className: "lead", textContent: title }), said && el("p", { textContent: said }));

/**
 * Lets the keys reach `list`'s rows, which `rows` selects: Tab stops at the
 * list, the arrows move between its rows, and Return or Space opens one, as
 * a click does. Each row is made with a `tabIndex` of -1.
 */
export function rowKeys(list: HTMLElement, rows = ".side-row") {
  list.tabIndex = 0;
  list.addEventListener("keydown", (event) => {
    const all = [...list.querySelectorAll<HTMLElement>(rows)];
    const at = all.indexOf(event.target as HTMLElement);
    if (event.target !== list && at < 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") all[Math.max(0, Math.min(all.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
    else if ((event.key === "Enter" || event.key === " ") && at >= 0) all[at].click();
    else return;
    event.preventDefault();
  });
}

/** Copies `text`, and says so. */
export const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => shared.lent.toast(`Copied ${text}`));

/** What a right click on a file, or on the folder `path` given as `folder`, offers: opening it, a terminal there, finding it, and copying where it is. */
export function fileMenu(row: HTMLElement, path: string, event: MouseEvent, root: string | undefined, open?: () => unknown, folder = open && parentOf(path)) {
  event.preventDefault();
  const within = relative(path, root);
  menu(row, [
    open ? menuItem("Open", open) : null,
    folder ? menuItem("Open in Terminal", () => shared.lent.shell(folder)) : null,
    menuItem("Open in its app", () => shared.lent.outside(path)),
    menuItem("Show in Finder", () => shared.lent.outside(parentOf(path))),
    menuItem("Copy path", () => copy(path)),
    within ? menuItem("Copy relative path", () => copy(within)) : null,
  ], { x: event.clientX, y: event.clientY });
}

/**
 * A group's heading in a tab of the Folders list, as VS Code's Staged
 * Changes: its title, which folds it, its actions while the pointer is on
 * it, and its count, if it has one.
 */
export function groupHead(title: string, count: number | null, shut: boolean, toggle: () => unknown, ...tools: HTMLElement[]) {
  const fold = el("button", { type: "button", className: "group-fold", ariaExpanded: String(!shut) }, el("span", { textContent: title }));
  fold.addEventListener("click", () => toggle());
  return el("div", { className: `group-head${shut ? " folded" : ""}` }, fold, el("span", { className: "row-tools" }, ...tools), count === null ? "" : el("span", { className: "count", textContent: String(count) }));
}

/** A small button of a row or a group, which acts without opening the row. */
export function rowTool(name: string, title: string, act: (anchor: HTMLElement) => unknown) {
  const made = el("button", { type: "button", className: "tool", title, ariaLabel: title }, icon(name));
  made.addEventListener("click", (event) => {
    event.stopPropagation();
    act(made);
  });
  return made;
}
