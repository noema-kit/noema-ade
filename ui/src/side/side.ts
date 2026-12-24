// The side panel beside the terminal, as in Claude's and Codex's desktop
// apps. Each pane keeps a panel of its own: tabs of files, of the changes of
// the repository it works in, and of the pages it serves, which it and its
// agent open. The window shows the active pane's, with the tree of the folder
// that pane works in, and asks the core again every few seconds while it
// shows. Its strip is laid out as a group's: the tree's toggle, the tabs and
// a button for one more, then filling the window and the panel's own toggle.
// `file.ts`, `changes.ts` and `web.ts` make the tabs, and `tree.ts` draws the tree.
//
// In the Folders view the same panel is the window's middle: it shows the
// panel of a folder, which keeps to that folder whichever pane is active, the
// panes dock beside it, and the tree stands in the list at the left with the
// parts `folders.ts` draws.

import { makeChanges } from "./changes";
import { $, dragging, el, keep, kept } from "../shared/dom";
import { filesChanged, type FileView, makeFile, openFile, saveFile, toggleReading } from "./file";
import { drawBar, refreshBar, setupBar, showTab } from "./folders";
import { menu, menuItem, menuRule } from "../shared/menu";
import { type Context, files, type KeptView, onChanges, type Panel, setChanges, shared, type SideLent, type View } from "./panel";
import { inside, parentOf, shortPath } from "../shared/path";
import { look, watch } from "../settings/theme";
import { channels, HEX } from "../terminal/turn";
import { drawTree, markActive, refreshTree, seek, setupTree, treeChanged, treeFollow } from "./tree";
import { makePage, type PageView, setupWeb } from "./web";

/** Milliseconds between the panel's looks while it shows. The self-test shortens it. */
export const sideTiming = { every: 2500 };
const WIDTHS = [320, 560, 1400]; // The narrowest, usual and widest the panel is dragged to.
const WIDE = 620; // The narrowest the panel shows the tree beside a tab.
const DOCKS = [320, 460, 900]; // The narrowest, usual and widest the panes dock beside a folder's files.
const RECENT_MOST = 8; // The most folders kept to choose from again.

const state = {
  open: false, // Whether the panel shows.
  wide: false, // Whether the panel fills the window, in place of the terminal.
  tree: kept("side-tree") !== "hidden", // Whether a wide panel shows the tree beside the tab in front.
  timer: 0,
};
const panels = new Map<number | null, Panel>(); // Each pane's panel by the pane's number, and under null the one of no pane.
const expanded = new Map<string, string>(); // Folders written from `~`, in full.
type Held = { tabs: KeptView[]; front: number };
const folders = {
  shown: "", // The folder the Folders view shows, or none.
  recent: [] as string[], // The folders it showed, the latest first.
  panels: new Map<string, Panel>(), // Each one's panel, made when it first shows.
  held: new Map<string, Held>(), // The tabs kept for those not shown yet in this run.
};

/** Whose panel a tab is opened in, the active pane's unless said, and whether out of the person's sight. */
export interface Where {
  owner?: number | null;
  /** A panel itself, as a folder's, which no pane owns. */
  panel?: Panel;
  /** Leaves the panel and the keys as they are, and marks the tab until it is looked at. */
  quiet?: boolean;
}

function makePanel(owner: number | null): Panel {
  const panel = { owner, tabs: [], front: null, node: el("div", { className: "side-board", hidden: true }), context: null, changes: null, pinned: false, picking: false };
  $("side-boards").append(panel.node);
  return panel;
}

/** The panel of the pane numbered `owner`, made when first asked for. */
function panelOf(owner: number | null) {
  let panel = panels.get(owner);
  if (!panel) panels.set(owner, (panel = makePanel(owner)));
  return panel;
}

/** The panel of the folder `root`, with the tabs it had, or the empty one of no folder. */
function folderPanel(root: string, quiet = false) {
  let panel = folders.panels.get(root);
  if (!panel) {
    panel = Object.assign(makePanel(null), { root, pinned: true, context: root ? { root, session: null, quiet } : null });
    folders.panels.set(root, panel);
    const held = folders.held.get(root);
    if (held) restoreInto(panel, held);
  }
  return panel;
}

/** Whether the Folders view shows. */
const foldered = () => document.body.classList.contains("foldered");
/** Whether the panel is on the page: opened beside the panes, or as the Folders view's middle. */
const shown = () => state.open || foldered();
const panelFor = (where: Where) => where.panel ?? (where.owner !== undefined ? panelOf(where.owner) : foldered() ? shared.panel : panelOf(shared.lent.activePane()));
/** Whether the person can see the panel now. */
const visible = () => foldered() || (state.open && document.body.classList.contains("on-shell"));

// Showing the panel

/** Draws the panel as it is: the active pane's tabs, the one in front, the tree, and whether it fills the window. */
function arrange() {
  const panel = shared.panel;
  const inFolders = foldered();
  if (!state.open) state.wide = false;
  document.body.classList.toggle("sided", state.open && !inFolders);
  document.body.classList.toggle("side-wide", state.wide && !inFolders);
  $("side").hidden = !shown();
  // With no tab, the Folders view's middle says what to do next: search, or with no folder open one.
  $("side").classList.toggle("blank", inFolders && !panel.front);
  $("side").classList.toggle("unrooted", inFolders && !panel.root);
  // The tree stands in the list at the left in the Folders view, and in the panel beside the panes.
  const column = $("files-tree-column");
  const home = inFolders ? $("folder-bar") : $("side").querySelector<HTMLElement>(".side-main")!;
  if (column.parentElement !== home) {
    if (inFolders) $("folder-tabs").after(column);
    else home.append(column);
    drawTree();
  }
  $("side-wide").classList.toggle("on", state.wide);
  const tabs = $("side-tabs");
  if (tabs.children.length !== panel.tabs.length || panel.tabs.some((view, at) => tabs.children[at] !== view.tab)) tabs.replaceChildren(...panel.tabs.map((view) => view.tab));
  // What is in front and in sight has been seen.
  if (panel.front?.unseen && visible()) {
    panel.front.unseen = false;
    shared.changed(panel);
  }
  for (const view of panel.tabs) {
    const front = view === panel.front;
    view.node.hidden = !front;
    view.tab.classList.toggle("front", front);
    view.tab.classList.toggle("unseen", Boolean(view.unseen));
    view.tab.setAttribute("aria-selected", String(front));
  }
  panel.front?.tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  layout();
  markActive();
  document.dispatchEvent(new CustomEvent("ade-side"));
  keep("side", state.open ? "shown" : "hidden");
  clearInterval(state.timer);
  drawBar();
  if (!shown()) return;
  state.timer = window.setInterval(refresh, sideTiming.every);
  refresh();
}

/** Lays the panel out by its width: the tab in front and the tree side by side, or one at a time. With no tab, the tree alone. */
function layout() {
  const panel = shared.panel;
  const thin = $("side").clientWidth < WIDE;
  // In the Folders view the tree is not the panel's.
  const tree = !foldered() && (!panel.front || (thin ? panel.picking : state.tree));
  $("side").classList.toggle("tree-only", tree && (thin || !panel.front));
  $("side").classList.toggle("no-tree", !tree && !foldered());
  $("side-tree-toggle").classList.toggle("on", tree);
}

/** Shows or hides the tree: beside the tab in front in a wide panel, in its place in a narrow one. */
function toggleTree() {
  const panel = shared.panel;
  if ($("side").clientWidth < WIDE) panel.picking = !panel.picking;
  else keep("side-tree", (state.tree = !state.tree) ? "shown" : "hidden");
  layout();
  refresh();
}

/** Opens the panel, bringing the terminal into view. */
function open() {
  shared.lent.showTerminal();
  if (shown()) return;
  state.open = true;
  arrange();
}

/** Hides the panel, or shows it. Keys in a panel that hides go back to the pane. In the Folders view, the panes docked beside it. */
export function toggleSide() {
  if (foldered()) return shared.lent.dock();
  if (!state.open) return open();
  const held = $("side").contains(document.activeElement);
  state.open = false;
  arrange();
  if (held) shared.lent.focusPane();
}

/** Lets the panel fill the window in place of the terminal, or puts it back beside it. */
function widen() {
  state.wide = !state.wide;
  arrange();
}

/** Whether a tab of the panel of the pane numbered `owner` waits to be looked at. */
export const unseenIn = (owner: number | null) => Boolean(panels.get(owner)?.tabs.some((view) => view.unseen));

// Tabs

/** Brings `view` to the front of its panel, as one more tab if it is new there. */
function front(view: View) {
  const panel = view.home;
  if (!panel.tabs.includes(view)) {
    panel.tabs.push(view);
    panel.node.append(view.node);
  }
  const changed = panel.front !== view;
  panel.front = view;
  panel.picking = false;
  if (panel === shared.panel) arrange();
  if (changed) shared.changed(panel);
}

/** Closes a tab, and shows the next one. Keys in it go back to the pane. */
function close(view: View) {
  const panel = view.home;
  const at = panel.tabs.indexOf(view);
  if (at < 0) return;
  const held = view.node.contains(document.activeElement);
  view.face.close();
  view.node.remove();
  view.tab.remove();
  panel.tabs.splice(at, 1);
  if (panel.front === view) panel.front = panel.tabs[Math.min(at, panel.tabs.length - 1)] ?? null;
  if (panel === shared.panel) arrange();
  if (held) shared.lent.focusPane();
  shared.changed(panel);
}

/** Shows a tab just opened: to the person, or `quiet`, marked until they look at it. */
function present(view: View, where: Where) {
  if (!where.quiet) return open();
  if (view.home === shared.panel && view.home.front === view && visible()) return;
  view.unseen = true;
  if (view.home === shared.panel) arrange();
  shared.changed(view.home);
}

const hostOf = (panel: Panel) => ({
  open: (path: string, line?: number | null) => void openTarget(path, line ?? null, null, false, { panel }),
  trust: () => trust(panel),
});

/** Shows the changes of the folder a pane works in, in a tab of its panel. */
export function openChanges(where: Where = {}) {
  const panel = panelFor(where);
  front(panel.tabs.find((view) => view.kind === "changes") ?? makeChanges(panel, hostOf(panel)));
  present(panel.front!, where);
}

/** Shows the page at `address` in a tab of a pane's panel: the tab that shows that server's pages, or one more. */
export function openPage(address: string, where: Where = {}) {
  const panel = panelFor(where);
  const pages = panel.tabs.filter((view): view is PageView => view.kind === "page");
  const view = pages.find((page) => page.shows(address)) ?? pages.find((page) => page.blank()) ?? makePage(panel);
  view.go(address);
  front(view);
  present(view, where);
}

/** A tab for a page yet to choose, which lists the servers to run. */
function newPage() {
  front(makePage(shared.panel));
  shared.panel.front!.face.focus();
}

/** Puts the keys in the tree's filter, as ⌘P does. */
export function focusFilter() {
  open();
  if (foldered()) {
    shared.lent.showList();
    showTab("files");
  } else shared.panel.picking = state.tree = true;
  layout();
  refresh();
  seek();
}

const frontFile = () => (shared.panel.front?.kind === "file" ? (shared.panel.front as FileView) : undefined);
/** Saves the file in front. */
export const saveDoc = () => saveFile(frontFile());
/** Reads or edits the Markdown file in front. */
export const readingDoc = () => toggleReading(frontFile());

/** What the tree's toggle and its key do: open the panel on the tree, or show and hide the tree. */
export function toggleFiles() {
  if (foldered()) return focusFilter();
  if (state.open) return toggleTree();
  shared.panel.picking = state.tree = true;
  open();
}

/** What the key for the changes does: show them, or hide the panel that has them in front. */
export const toggleChanges = () => (state.open && !foldered() && shared.panel.front?.kind === "changes" ? toggleSide() : openChanges());

/** Brings forward the tab `by` places along the panel's strip, around its ends, and gives it the keys. */
export function sideTab(by: number) {
  const { tabs, front: on } = shared.panel;
  if (tabs.length) sideTabAt((Math.max(0, tabs.indexOf(on!)) + by + tabs.length) % tabs.length);
}

/** Brings forward the panel's tab at `at`, counted from the strip's end when negative. */
export function sideTabAt(at: number) {
  const tab = shared.panel.tabs.at(at);
  if (!tab) return;
  front(tab);
  tab.face.focus();
}

/** Closes the panel's tab in front, or with none the panel beside the panes. */
export const sideClose = () => (shared.panel.front ? close(shared.panel.front) : foldered() || toggleSide());

/** What each key for tabs does to the panel's own. */
const TAB_KEYS: Record<string, () => unknown> = {
  close_pane: sideClose,
  next_open: () => sideTab(1),
  previous_open: () => sideTab(-1),
  next_tab: () => sideTab(1),
  previous_tab: () => sideTab(-1),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`tab_${n}`, () => sideTabAt(n - 1)])),
  tab_last: () => sideTabAt(-1),
};

/**
 * What a shortcut does while the keys are in the panel: `undefined` when they
 * are not or it is not the panel's, `null` to leave the key to an editor
 * there, else what to do. ⌘F finds in an editor, or else puts the keys in
 * the tree's filter, and the keys for tabs close, cycle and pick the panel's
 * own.
 */
export function sideKey(target: Element | null, action: string | null): (() => unknown) | null | undefined {
  if (!target?.closest?.("#side")) return undefined;
  // In the panel, searching finds in what it shows, as finding does.
  if (action === "find" || action === "search") return target.closest(".cm-editor") ? null : focusFilter;
  return TAB_KEYS[action ?? ""];
}

/** Whether the keys are in one of the panel's editors, which keeps Escape for its own find bar. */
export const inEditor = (node: Element | null) => Boolean(node?.closest?.("#side .cm-editor"));

// Following the active pane

/** A folder as the system names it: a session's comes as written, from `~`, and the core says where that is. */
async function whole(context: Context | null) {
  if (!context?.root.startsWith("~")) return context;
  const root = expanded.get(context.root) ?? (await files("list", { folders: [context.root] }).catch(() => null))?.folders?.[0]?.folder;
  if (!root) return null;
  expanded.set(context.root, root);
  return { ...context, root };
}

/** Has `panel` follow a folder: the one its pane works in, or `pinned`, one a file was opened from. */
function follow(panel: Panel, context: Context | null, pinned = false) {
  if (!context || panel.root !== undefined) return;
  panel.pinned = pinned;
  if (JSON.stringify(context) === JSON.stringify(panel.context)) return;
  panel.context = context;
  setChanges(panel, null);
  if (panel === shared.panel) treeFollow();
}

/** What `panel` follows, asked of its pane where it is not yet known. */
async function contextOf(panel: Panel) {
  if (!panel.context && panel.owner !== null) {
    const context = await whole(await shared.lent.context(panel.owner).catch(() => null));
    if (!panel.context) follow(panel, context);
  }
  return panel.context;
}

/**
 * Turns the window's panel to the active pane's own, as another pane takes
 * the keys or the active one closes. A panel kept to a folder a file was
 * opened from goes back to its pane's.
 */
export function sideFollow() {
  if (!shared.lent) return;
  const panel = foldered() ? folderPanel(folders.shown) : panelOf(shared.lent.activePane());
  if (panel === shared.panel) return;
  shared.panel.node.hidden = true;
  shared.panel = panel;
  panel.node.hidden = false;
  if (panel.owner !== null) panel.pinned = false;
  treeFollow();
  arrange();
}

// The Folders view

/** Shows `root` in the Folders view, `quiet` when another program asked for it, so Git waits to be asked. */
function openFolder(root: string, quiet = false) {
  folders.shown = root;
  folders.recent = [root, ...folders.recent.filter((other) => other !== root)].slice(0, RECENT_MOST);
  const panel = folderPanel(root, quiet);
  if (!quiet && panel.context?.quiet) panel.context = { ...panel.context, quiet: false };
  keepFolders();
  sideFollow();
  return panel;
}

/** Keeps the folders shown, and each one's tabs, for the next run. */
function keepFolders() {
  const kept = folders.recent.map((root) => ({ root, ...(folders.panels.has(root) ? keptOf(folders.panels.get(root)!) : (folders.held.get(root) ?? { tabs: [], front: 0 })) }));
  keep("folders", JSON.stringify({ shown: folders.shown, folders: kept }));
}

/**
 * Brings the Folders view to what the person is on, as the switch turns to
 * it: the folder the active pane works in, unless that lies in the one
 * shown, or else the folder shown last.
 */
export async function sideCarry() {
  const owner = shared.lent.activePane();
  const root = owner === null ? null : (await contextOf(panelOf(owner)))?.root;
  if (!foldered()) return;
  if (root && !(folders.shown && inside(root, folders.shown))) openFolder(root);
  else if (!folders.shown && folders.recent[0]) openFolder(folders.recent[0]);
}

/** The folder the Folders view shows, while it shows one. */
export const folderShown = () => (foldered() && folders.shown ? folders.shown : null);

/** Where to open what a pane working in `root` shows: the middle, while the Folders view shows a folder that holds it. */
export function sideMiddle(root: string | null): Where | null {
  const within = folderShown();
  return root && within && inside(root, within) ? { panel: folderPanel(within) } : null;
}

/** Offers the folders to show: those shown before, those the open panes work in, and any other. */
function folderMenu() {
  const others = [...new Set([...folders.recent, ...shared.lent.paneFolders().map((folder) => expanded.get(folder) ?? folder)])].filter((root) => root !== folders.shown);
  const pick = async (root: string) => {
    const context = await whole({ root, session: null });
    if (context) openFolder(context.root);
  };
  menu($("files-pick"), [
    ...others.map((root) => menuItem(shortPath(root), () => pick(root))),
    others.length ? menuRule() : null,
    menuItem("Choose…", async () => {
      const chosen = await shared.lent.choose(folders.shown || "~");
      if (chosen) pick(chosen);
    }),
  ]);
}

/** Gives the panel of the pane numbered `from` to the one numbered `to`, which runs again what that one ran. */
export function sideMove(from: number, to: number) {
  const panel = panels.get(from);
  if (!panel) return;
  panels.delete(from);
  panels.set(to, Object.assign(panel, { owner: to }));
}

/** Closes the tabs of a pane's panel that are where `place` names, as the page of a server that stopped. */
export function closeShown(owner: number, place: string) {
  for (const view of [...(panels.get(owner)?.tabs ?? [])]) if (view.shows(place)) close(view);
}

/** Lets go of the panel of a pane that closed, and of its tabs. */
export function sideForget(owner: number) {
  const panel = panels.get(owner);
  if (!panel) return;
  for (const view of panel.tabs) view.face.close();
  panel.node.remove();
  panels.delete(owner);
  if (panel === shared.panel) sideFollow();
}

/** Lets a panel run Git in a folder opened from another program. */
function trust(panel: Panel) {
  if (!panel.context?.quiet) return;
  panel.context = { ...panel.context, quiet: false };
  refresh();
}

let looking = false; // Whether a look is under way.
let again = false; // Whether another was asked for meanwhile.

/** Asks again for what shows. One look at a time; one asked for meanwhile follows it. */
async function refresh() {
  if (looking) return void (again = true);
  looking = true;
  try {
    await lookAgain();
  } finally {
    looking = false;
  }
  if (again) {
    again = false;
    refresh();
  }
}

async function lookAgain() {
  const panel = shared.panel;
  if (!shown() || document.hidden) return;
  // A file opened from elsewhere keeps its own folder until another pane is chosen.
  if (!panel.pinned && panel.owner !== null) {
    const context = await whole(await shared.lent.context(panel.owner).catch(() => null));
    // A file opened from elsewhere meanwhile holds the panel to its own folder.
    if (!panel.pinned) follow(panel, context);
  }
  const [coloured] = await Promise.all([panel.front?.refresh(), refreshTree(), refreshBar()]);
  // The tree is coloured by the uncommitted changes, which a tab of changes reads only while it compares those.
  const context = panel.context;
  if (coloured === true || !context || context.quiet) return;
  const reply = await files("changes", { folder: context.root, session: null }).catch(() => null);
  if (reply && context === panel.context) setChanges(panel, reply.changes ?? null);
}

// Opening what other programs and links ask for

/**
 * Shows a folder's tree, or a file at a line in a tab. One outside the
 * followed folder brings the panel to its repository, or, when another
 * program asked for it, to its own folder, quietly.
 */
export async function openTarget(path: string, line: number | null = null, column: number | null = null, outside = false, where: Where = {}) {
  // What another program opens, opens in the Folders view.
  if (outside) shared.lent.showFolders();
  const listed = (await files("list", { folders: [path] }).catch(() => null))?.folders?.[0];
  // There a folder becomes the one shown, and a file outside it brings its own: its repository, or the folder it lies in.
  if (foldered() && !where.panel && where.owner === undefined) {
    if (listed && !listed.missing) return void openFolder(listed.folder, outside);
    let panel = folderPanel(folders.shown);
    if (!folders.shown || !inside(path, folders.shown)) {
      const parent = parentOf(path);
      const found = outside ? null : await files("changes", { folder: parent, session: null }).catch(() => null);
      panel = openFolder(found?.changes?.root ?? parent, outside);
    }
    await openFile(panel, path, { line, column });
    return;
  }
  const panel = panelFor(where);
  if (listed && !listed.missing) {
    follow(panel, { root: listed.folder, session: null, quiet: outside }, true);
    panel.picking = state.tree = true;
    if (!where.quiet) open();
    if (panel === shared.panel) arrange();
    return;
  }
  if (!where.quiet) open();
  const context = await contextOf(panel);
  if (!context || !inside(path, context.root)) {
    const parent = parentOf(path);
    const found = outside ? null : await files("changes", { folder: parent, session: null }).catch(() => null);
    follow(panel, { root: found?.changes?.root ?? parent, session: null, quiet: outside }, true);
  }
  present(await openFile(panel, path, { line, column, quiet: where.quiet }), where);
}

// Keeping a pane's tabs for the next run

/** The tabs of a pane's panel as the store keeps them, or nothing with none. */
export function keptPanel(owner: number): Held | undefined {
  const panel = panels.get(owner);
  return panel?.tabs.length ? keptOf(panel) : undefined;
}

const keptOf = (panel: Panel): Held => ({ tabs: panel.tabs.map((view) => view.kept()), front: Math.max(0, panel.tabs.indexOf(panel.front!)) });

/** Opens the tabs a pane's panel had, each read only once it is looked at. */
export const restorePanel = (owner: number, held: Held) => restoreInto(panelOf(owner), held);

function restoreInto(panel: Panel, held: Held) {
  for (const tab of held.tabs) {
    const view = tab.kind === "file" ? makeFile(panel, tab.path, tab.mode) : tab.kind === "changes" ? makeChanges(panel, hostOf(panel)) : makePage(panel, tab.url);
    panel.tabs.push(view);
    panel.node.append(view.node);
    view.node.hidden = true;
  }
  panel.front = panel.tabs[held.front] ?? panel.tabs[0] ?? null;
  if (panel === shared.panel) arrange();
}

// Colours: the terminal palette, made readable on the editor's ground as VS Code does

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** `colour` moved toward `ink` until it reads on `ground`. */
function readable(colour: string | undefined, ground: string, ink: string) {
  if (!colour || !HEX.test(colour) || !HEX.test(ground) || !HEX.test(ink)) return colour ?? "";
  const [from, to] = [colour, ink].map(channels);
  for (let share = 0; share <= 1; share += 0.1) {
    const mixed = `#${from.map((value, at) => Math.round(value + (to[at] - value) * share).toString(16).padStart(2, "0")).join("")}`;
    if (contrast(mixed, ground) >= 4.5) return mixed;
  }
  return ink;
}

function paint() {
  const palette = look.terminal?.theme;
  if (!palette) return;
  const styles = getComputedStyle(document.documentElement);
  const ground = styles.getPropertyValue("--surface").trim();
  const ink = styles.getPropertyValue("--ink").trim();
  const roles: Record<string, string | undefined> = {
    keyword: palette.magenta,
    string: palette.green,
    constant: palette.cyan,
    comment: palette.brightBlack,
    function: palette.blue,
    type: palette.yellow,
    tag: palette.red,
  };
  // On the page's root, as chats colour their code too.
  const root = document.documentElement;
  for (const [role, colour] of Object.entries(roles)) root.style.setProperty(`--syntax-${role}`, readable(colour, ground, ink));
  root.style.setProperty("--code-size", `${Math.max(11, (look.terminal?.fontSize ?? 13) - 1)}px`);
  root.style.setProperty("--code-line", String(Math.max(1.4, look.terminal?.lineHeight ?? 1.4)));
}

// Setting up

export function setupSide(given: SideLent) {
  shared.lent = given;
  shared.front = front;
  shared.close = close;
  shared.refresh = refresh;
  shared.trust = trust;
  shared.inFolders = (path) => {
    shared.lent.showFolders();
    openTarget(path);
  };
  // A folder's tabs are kept here, a pane's with the pane.
  shared.changed = (panel) => {
    if (panel === shared.panel) drawBar();
    if (panel.root === undefined) return shared.lent.changed(panel.owner);
    keepFolders();
  };
  shared.panel = panelOf(null);
  shared.panel.node.hidden = false;
  watch(paint);
  setupTree();
  setupWeb({
    served: (pane) => shared.lent.served(pane),
    outside: (address) => shared.lent.outside(address),
    // A session's folder may be told as `~/…`, which a file's path never is.
    root: async (panel) => {
      const root = (await contextOf(panel))?.root;
      return root ? ((await shared.lent.files("real", { paths: [root] }).catch(() => null))?.paths?.[0] ?? root) : null;
    },
    read: async (path) => (await shared.lent.files("read", { path }).catch(() => null))?.file?.text ?? null,
    start: (name, folder, command) => shared.lent.start(name, folder, command),
    servedBy: (pane) => shared.lent.servedBy(pane),
    running: (name, folder) => shared.lent.running(name, folder),
    stop: (name, folder) => shared.lent.stop(name, folder),
    logs: (name, folder) => shared.lent.logs(name, folder),
    edit: (panel, path) => openTarget(path, null, null, false, { panel }),
    tell: (text) => shared.lent.toast(text),
    icon: (name) => shared.lent.icon(name),
  });
  onChanges((panel) => {
    if (panel === shared.panel) treeChanged();
    if (panel === shared.panel) drawBar();
    filesChanged(panel);
  });
  setupBar(() => openChanges());
  $("files-pick").addEventListener("click", () => foldered() && folderMenu());
  $("blank-search").addEventListener("click", focusFilter);
  $("blank-changes").addEventListener("click", () => openChanges());
  $("blank-choose").addEventListener("click", folderMenu);

  // The panes docked beside a folder's files drag wider from their left edge.
  let dock = Number(kept("dock-width")) || DOCKS[1];
  const setDock = (value: number) => {
    dock = Math.round(Math.min(DOCKS[2], Math.max(DOCKS[0], Math.min(innerWidth - 420, value))));
    document.body.style.setProperty("--dock", `${dock}px`);
  };
  setDock(dock);
  dragging($("dock-edge"), (event) => setDock(innerWidth - event.clientX), () => keep("dock-width", dock));
  $("dock-edge").addEventListener("dblclick", () => (setDock(DOCKS[1]), keep("dock-width", dock)));
  $("side-tree-toggle").addEventListener("click", toggleFiles);
  $("side-add").addEventListener("click", () => menu($("side-add"), [menuItem("Changes", () => openChanges()), menuItem("File…", focusFilter), menuItem("Page", newPage)]));
  $("side-wide").addEventListener("click", widen);
  document.addEventListener("visibilitychange", () => refresh());
  new ResizeObserver(layout).observe($("side"));

  // The panel's width drags from its left edge. That moves only the layout; the choice is kept on letting go.
  const [least, usual, most] = WIDTHS;
  let width = Number(kept("side-width")) || usual;
  const setWidth = (value: number) => {
    width = Math.round(Math.min(most, Math.max(least, Math.min(innerWidth - 240, value))));
    document.body.style.setProperty("--side", `${width}px`);
  };
  setWidth(width);
  dragging($("side-edge"), (event) => setWidth(innerWidth - event.clientX), () => keep("side-width", width));
  $("side-edge").addEventListener("dblclick", () => (setWidth(usual), keep("side-width", width)));
  drawTree();
}

/** Shows the panel if it was left showing last time, without bringing the terminal into view. */
export function restoreSide() {
  // An older run kept the sections that showed, by name.
  state.open = Boolean(kept("side")) && kept("side") !== "hidden";
  try {
    const { shown = "", folders: all = [] } = JSON.parse(kept("folders") ?? "{}") as { shown?: string; folders?: ({ root: string } & Held)[] };
    folders.shown = shown;
    folders.recent = all.map(({ root }) => root);
    for (const { root, tabs, front } of all) if (tabs?.length) folders.held.set(root, { tabs, front });
  } catch {
    // Folders kept in a way this ADE does not read start empty.
  }
  if (state.open) arrange();
}
