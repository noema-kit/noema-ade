// The side panel beside the terminal, as in Claude's and Codex's desktop
// apps. Each pane keeps a panel of its own: tabs of files, of the changes of
// the repository it works in, and of the pages it serves, which it and its
// agent open. The window shows the active pane's, or, as the strip's first
// button asks, the tabs of the folder that pane works in. Its strip is laid
// out as a group's: that button, the tabs and a button for one more, then
// filling the window and the panel's own toggle. `file.ts`, `changes.ts` and
// `web.ts` make the tabs.
//
// In the Folders view the same panel is the window's middle: it shows the
// panel of a folder, which keeps to that folder whichever pane is active, and
// the panes dock beside it.
//
// The lists about a folder, which `folders.ts` draws beside the rail, are
// drawn for the panel on screen in either view, and open their files in it.
// The core is asked again every few seconds for what shows.

import type { Choice } from "../app/commands";
import { type ChangesView, makeChanges } from "./changes";
import { makeContext } from "./context";
import { $, dragging, el, keep, kept } from "../shared/dom";
import { display, keyOf } from "../shared/keys";
import { filesChanged, type FileView, makeFile, openFile, saveFile, toggleReading } from "./file";
import { drawBar, listing, refreshBar, setupBar } from "./folders";
import { menu, menuItem, menuRule } from "../shared/menu";
import { viewMenu } from "./menus";
import { type Context, files, type KeptView, onChanges, type Panel, reposOf, rootOf, setChanges, shared, type SideLent, signOf, type View } from "./panel";
import { inside, nameOf, parentOf, relative, shortPath } from "../shared/path";
import { look, watch } from "../settings/theme";
import { timing } from "../shared/timing";
import { channels, HEX } from "../terminal/turn";
import { drawTree, markActive, refreshTree, setupTree, treeChanged, treeFollow } from "./tree";
import { makePage, type PageView, setupWeb } from "./web";

/**
 * The board beside the middle: the panel beside the panes, and in the Folders
 * view the panes beside a folder's files. Each has the narrowest, usual and
 * widest it is dragged to, the least it leaves the middle, and its width,
 * kept under `name`.
 */
const BESIDES = {
  panel: { sizes: [320, 560, 1400], middle: 240, name: "side-width", width: 0 },
  panes: { sizes: [320, 460, 900], middle: 420, name: "dock-width", width: 0 },
};
for (const beside of Object.values(BESIDES)) beside.width = Number(kept(beside.name)) || beside.sizes[1];
const RECENT_MOST = 8; // The most folders kept to choose from again.
const COUNT_EVERY = 4; // The looks between two readings of a folder's repository while no list of it shows, for the count on the rail.

const state = {
  open: false, // Whether the panel shows.
  wide: false, // Whether the panel fills the window, in place of the terminal.
  folder: kept("side-scope") === "folder", // Whether the panel beside the panes shows the tabs of the folder the active pane works in, not the pane's own.
  timer: 0,
  looks: 0, // Counts the looks taken while nothing shows.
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
  const panel = { owner, tabs: [], front: null, node: el("div", { className: "side-board", hidden: true }), context: null, changes: null, pinned: false };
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
/** Where a tab opens: where told, or else in a folder's panel while one is on screen, as the person opens it there, or in the active pane's. */
const panelFor = (where: Where) => where.panel ?? (where.owner !== undefined ? panelOf(where.owner) : shared.panel.root !== undefined ? shared.panel : panelOf(shared.lent.activePane()));
/** Whether the person can see the panel now. */
const visible = () => foldered() || (state.open && document.body.classList.contains("on-shell"));

// Showing the panel

/** Gives the board beside the middle the width `value`, or shows it at its own, within what it and the middle allow. */
function besideAt(value?: number) {
  const beside = BESIDES[foldered() ? "panes" : "panel"];
  const [least, , most] = beside.sizes;
  const width = Math.round(Math.min(most, Math.max(least, Math.min(innerWidth - beside.middle, value ?? beside.width))));
  if (value !== undefined) beside.width = width;
  document.body.style.setProperty("--beside", `${width}px`);
  return beside;
}

/** Places the two boards as the view has them: which stands beside the other and how wide, and whether the panel fills the window. */
export function sidePlace() {
  if (!shared.lent) return;
  const inFolders = foldered();
  if (!state.open) state.wide = false;
  document.body.classList.toggle("beside", inFolders ? shared.lent.docked() : state.open);
  document.body.classList.toggle("side-wide", state.wide && !inFolders);
  besideAt();
  $("side").hidden = !shown();
}

/** Draws the panel as it is: the tabs on screen, the one in front, whose they are, and whether it fills the window. */
function arrange() {
  const panel = shared.panel;
  sidePlace();
  // With no tab, the panel says what to do next: find a file, or with no folder open one.
  $("side").classList.toggle("blank", !panel.front);
  $("side").classList.toggle("unrooted", !rootOf(panel));
  $("side-wide").classList.toggle("on", state.wide);
  // Beside the panes, the strip's first button says whose tabs show, and is marked while a tab of the session's waits unseen behind the folder's.
  $("side-scope").classList.toggle("on", state.folder);
  $("side-scope").setAttribute("aria-pressed", String(state.folder));
  markScope();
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
  markActive();
  document.dispatchEvent(new CustomEvent("ade-side"));
  keep("side", state.open ? "shown" : "hidden");
  drawBar();
  clearInterval(state.timer);
  state.timer = window.setInterval(refresh, timing.side);
  if (seen()) refresh();
}

/** Marks the strip's first button while a tab of the active session waits unseen behind its folder's. */
const markScope = () => $("side-scope").classList.toggle("unseen", state.folder && !foldered() && unseenIn(shared.lent.activePane()));

/** Whether the panel or a list about its folder is on screen, to read the folder for. */
const seen = () => shown() || listing();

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
  // A tab of the active session's own, while its folder's show in their place.
  const behind = view.home !== shared.panel && view.home === panelOf(shared.lent.activePane());
  // What a session shows the person comes before its folder's tabs.
  if (!where.quiet && behind) scopeTo(false);
  if (!where.quiet) return open();
  if (view.home === shared.panel && view.home.front === view && visible()) return;
  view.unseen = true;
  if (view.home === shared.panel) arrange();
  else if (behind) markScope();
  shared.changed(view.home);
}

const hostOf = (panel: Panel) => ({
  open: (path: string, line?: number | null) => void openTarget(path, line ?? null, null, false, { panel }),
  trust: () => trust(panel),
});

/** Shows the changes of the folder a pane works in, in a tab of its panel. */
export function openChanges(where: Where = {}) {
  const panel = panelFor(where);
  const view = (panel.tabs.find((tab) => tab.kind === "changes") as ChangesView) ?? makeChanges(panel, hostOf(panel));
  front(view);
  present(view, where);
  return view;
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

/** Shows what fills the context of a pane's session, in a tab of its panel. */
export function openContext(where: Where = {}) {
  const panel = panelFor(where);
  const view = panel.tabs.find((tab) => tab.kind === "context") ?? makeContext(panel, hostOf(panel).open);
  front(view);
  present(view, where);
}

/** Draws what fills the context of a pane's session at once, as its agent told it anew, and not at the panel's next look. */
export const sideFilled = (owner: number) => panels.get(owner)?.tabs.find((tab) => tab.kind === "context")?.refresh();

/** Brings the browser forward, a new tab when `fresh` or the panel has none, as Claude's desktop app does, and gives it the keys. */
export function openBrowser(fresh = false) {
  bring((!fresh && shared.panel.tabs.find((tab) => tab.kind === "page")) || makePage(shared.panel));
}

/** Brings a tab forward where the person sees it, and gives it the keys. */
function bring(view: View) {
  front(view);
  present(view, {});
  view.face.focus();
}

/** The tabs of the folder the Folders view shows, or of the panel beside the panes, for the command center to offer. */
export function sideChoices(inFolders: boolean): Choice[] {
  const panel = inFolders ? folderPanel(folders.shown) : shared.panel;
  return panel.tabs.map((view) => {
    const folder = view.kind === "file" ? parentOf((view as FileView).path) : null;
    const title = view.title.textContent ?? "";
    return {
      title,
      // Where a file lies, in the folder, by its name for the folder itself, or from `~`, and a page's address.
      meta: folder === null ? (view.tab.title === title ? "" : view.tab.title) : (relative(folder, rootOf(panel)) ?? (folder === rootOf(panel) ? nameOf(folder) : shortPath(folder))),
      front: view === panel.front && visible(),
      mark: signOf(view),
      run: () => bring(view),
    };
  });
}

/** Opens a shell in the folder shown, in the panes docked beside its files. */
const openTerminal = () => shared.lent.shell(folderShown() ?? undefined);

/** Puts the keys in the Search list, which finds a file by its name. */
export const focusFilter = () => shared.lent.showList("search");

const frontFile = () => (shared.panel.front?.kind === "file" ? (shared.panel.front as FileView) : undefined);
/** Saves the file in front. */
export const saveDoc = () => saveFile(frontFile());
/** Reads or edits the Markdown file in front. */
export const readingDoc = () => toggleReading(frontFile());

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
 * there, else what to do. ⌘F finds in an editor, or else opens the Search
 * list, and the keys for tabs close, cycle and pick the panel's own.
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
  const own = panelOf(shared.lent.activePane());
  // With no pane, the lists are about the folder the Folders view shows.
  if (own.owner === null && folders.shown) follow(own, { root: folders.shown, session: null }, true);
  const panel = foldered() ? folderPanel(folders.shown) : state.folder && beside(own) ? folderPanel(beside(own)) : own;
  if (panel === shared.panel) return markScope();
  shared.panel.node.hidden = true;
  shared.panel = panel;
  panel.node.hidden = false;
  if (panel.owner !== null) panel.pinned = false;
  treeFollow();
  arrange();
}

/** The folder whose tabs stand beside the pane `own` is the panel of: the one the Folders view shows while it holds the pane's, or else the pane's own. */
function beside(own: Panel) {
  const root = rootOf(own);
  return folders.shown && (!root || inside(root, folders.shown)) ? folders.shown : root;
}

/** Shows the folder's tabs beside the panes, or the active session's own, and keeps the choice. */
async function scopeTo(folder: boolean) {
  keep("side-scope", (state.folder = folder) ? "folder" : "session");
  // The folder is the one the pane works in, which a pane just opened has yet to tell.
  if (folder) await contextOf(panelOf(shared.lent.activePane()));
  if (folder && beside(panelOf(shared.lent.activePane()))) remember(beside(panelOf(shared.lent.activePane())), false);
  sideFollow();
  arrange();
}

// The Folders view

/** Shows `root` in the Folders view, `quiet` when another program asked for it, so Git waits to be asked. */
function openFolder(root: string, quiet = false) {
  remember(root, true);
  const panel = folderPanel(root, quiet);
  if (!quiet && panel.context?.quiet) panel.context = { ...panel.context, quiet: false };
  keepFolders();
  sideFollow();
  return panel;
}

/** Counts `root` the latest of the folders whose tabs are kept, and with `shown` the one the Folders view shows. */
function remember(root: string, shown: boolean) {
  if (shown) folders.shown = root;
  folders.recent = [root, ...folders.recent.filter((other) => other !== root)].slice(0, RECENT_MOST);
  // The one shown is kept whatever else was opened since.
  if (folders.shown && !folders.recent.includes(folders.shown)) folders.recent[RECENT_MOST - 1] = folders.shown;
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

/**
 * Offers the folders to show, under `anchor`: those shown before, the
 * repositories the pane's session works in, the folders the open panes work
 * in, and any other. A folder chosen is the person's own choice, not a
 * session's, so it shows in the Folders view.
 */
async function folderMenu(anchor: HTMLElement) {
  const on = rootOf(shared.panel);
  const repos = shared.panel.context?.session ? await reposOf(shared.panel.context) : [];
  const others = [...new Set([...folders.recent, ...repos.map((repo) => repo.root), ...shared.lent.paneFolders().map((folder) => expanded.get(folder) ?? folder)])].filter((root) => root !== on);
  const pick = async (root: string) => {
    const context = await whole({ root, session: null });
    if (!context) return;
    shared.lent.showFolders();
    openFolder(context.root);
  };
  menu(anchor, [
    ...others.map((root) => menuItem(shortPath(root), () => pick(root))),
    others.length ? menuRule() : null,
    menuItem("Choose…", async () => {
      const chosen = await shared.lent.choose(on || "~");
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
  if (document.hidden) return;
  // With no list of the folder on screen its repository is read only now and then, for the count on the rail, and with nothing of it on screen, nothing else is.
  const showing = seen();
  const counting = state.looks++ % COUNT_EVERY === 0;
  if (!showing && !counting) return;
  // A file opened from elsewhere keeps its own folder until another pane is chosen.
  const own = foldered() ? panel : panelOf(shared.lent.activePane());
  if (!own.pinned && own.owner !== null) {
    const context = await whole(await shared.lent.context(own.owner).catch(() => null));
    // A file opened from elsewhere meanwhile holds the panel to its own folder.
    if (!own.pinned) follow(own, context);
  }
  // Beside the panes, a folder's tabs are those of the folder the pane works in now.
  sideFollow();
  if (panel !== shared.panel) return;
  const [coloured] = await Promise.all([shown() ? panel.front?.refresh() : null, refreshTree(), refreshBar(counting)]);
  // The tree is coloured by the uncommitted changes, which a tab of changes reads only while it compares those.
  const context = panel.context;
  if (coloured === true || !showing || !context || context.quiet) return;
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
  let panel = panelFor(where);
  // Beside a pane, a folder's tabs are of what lies in that folder; anything else is the pane's own to show.
  if (panel.root !== undefined && !where.panel && (!inside(path, panel.root) || (listed && !listed.missing))) panel = panelOf(shared.lent.activePane());
  // A folder shows as the tree of the Files list.
  if (listed && !listed.missing) {
    follow(panel, { root: listed.folder, session: null, quiet: outside }, true);
    if (where.quiet || panel !== panelOf(shared.lent.activePane())) return;
    if (panel !== shared.panel) scopeTo(false);
    shared.lent.showList("files");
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
    const view = tab.kind === "file" ? makeFile(panel, tab.path, tab.mode) : tab.kind === "changes" ? makeChanges(panel, hostOf(panel)) : tab.kind === "context" ? makeContext(panel, hostOf(panel).open) : makePage(panel, tab.url);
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
  shared.menu = viewMenu;
  shared.refresh = refresh;
  shared.reveal = open;
  shared.compare = (commit) => openChanges().compare(commit);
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
  $("files-pick").addEventListener("click", () => folderMenu($("files-pick")));
  $("blank-search").addEventListener("click", focusFilter);
  $("blank-changes").addEventListener("click", () => openChanges());
  $("blank-browser").addEventListener("click", () => openBrowser());
  $("blank-terminal").addEventListener("click", openTerminal);
  for (const row of document.querySelectorAll<HTMLElement>(".folder-blank [data-sign]")) row.prepend(shared.lent.icon(row.dataset.sign!));
  $("blank-choose").addEventListener("click", () => folderMenu($("blank-choose")));

  // The board beside the middle drags wider from its left edge. That moves only the layout; the choice is kept on letting go.
  const keepBeside = (value?: number) => {
    const beside = besideAt(value);
    keep(beside.name, beside.width);
  };
  dragging($("board-edge"), (event) => besideAt(innerWidth - event.clientX), () => keepBeside());
  $("board-edge").addEventListener("dblclick", () => keepBeside(besideAt().sizes[1]));
  $("side-scope").addEventListener("click", () => scopeTo(!state.folder));
  $("side-add").addEventListener("click", () => {
    const offer = (label: string, sign: string, action: string, act: () => unknown) => menuItem(label, act, { mark: shared.lent.icon(sign), hint: display(keyOf(action)) });
    menu($("side-add"), [
      offer("Changes", "changes", "changes", () => openChanges()),
      offer("File…", "file", "search", focusFilter),
      offer("Browser", "web", "browser", () => openBrowser(true)),
      // A session's own, which a folder has none of.
      foldered() ? null : menuItem("Context", () => openContext({ owner: shared.lent.activePane() }), { mark: shared.lent.icon("context") }),
      // Beside the panes, their own + starts one.
      foldered() ? offer("Terminal", "shell", "new_shell", openTerminal) : null,
    ]);
  });
  $("side-wide").addEventListener("click", widen);
  document.addEventListener("visibilitychange", () => refresh());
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
  sideFollow();
  arrange();
}
