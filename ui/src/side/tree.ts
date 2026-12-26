// The Files list: the tabs open in the panel on screen, as VS Code's Open
// Editors, and the tree of the folder that panel follows. What the tree
// opens becomes a tab of the panel.

import { $, dragging, el, fillRows, hold, indent, keep, kept, type Row, type Wanted } from "../shared/dom";
import { inside, nameOf, parentOf, score, shortPath, slash } from "../shared/path";
import type { ChangeKind, Listing } from "../shared/types";
import { type FileView, showFile, unsaved } from "./file";
import { fileIcon, fileMenu, files, groupHead, icon, letter, note, rowKeys, rowTool, same, shared } from "./panel";

/** A row a search found: a file's name and folder. */
export function foundRow(name: string, className: string) {
  return el("li", { className: `side-row ${className}`, title: name, tabIndex: -1 }, fileIcon(name), el("span", { className: "name", textContent: nameOf(name) }), el("span", { className: "folder", textContent: parentOf(`/${name}`).slice(1) }));
}

const NAMES_FOR = 10_000; // How long the names of every file are trusted, in milliseconds.
const OPEN_LEAST = 36; // The least height the Open part can be dragged to, in pixels: a row.
const TREE_LEAST = 120; // The height dragging it leaves the tree.

const state = {
  open: new Map<string, Set<string>>(), // The folders unfolded under each root.
  listings: new Map<string, Listing>(),
  names: null as { root: string; at: number; names: Promise<string[]> } | null,
  entering: null as string | null, // A folder just unfolded, whose rows settle in.
  stale: false, // Whether the tree's colours changed while it was hidden.
};

const home = () => shared.panel.context?.root ?? "";
/** The file in front of the panel on screen, which the tree marks. */
const active = () => (shared.panel.front?.kind === "file" ? (shared.panel.front as FileView).path : null);
const open = (path: string) => showFile(shared.panel, path);
export const rowOf = (path: string) => $("files-tree").querySelector<HTMLElement>(`.side-row[data-path="${CSS.escape(path)}"]`);
/** Whether the tree is on screen. */
const showing = () => $("files-tree-column").offsetParent !== null;

/** Marks the row of the file in front, and no other, and lists the tabs that are open. */
export function markActive() {
  const path = active();
  for (const row of $("files-tree").querySelectorAll(".side-row.on")) row.classList.remove("on");
  if (path) rowOf(path)?.classList.add("on");
  drawOpen();
}

/** Folds the part kept as `name` away, or unfolds it. */
const folded = (name: string) => kept(name) === "folded";
const fold = (name: string) => (keep(name, folded(name) ? "shown" : "folded"), drawOpen());

/**
 * The Open part: a row for each tab of the panel on screen, the one in front
 * marked. It shows once a tab is open, and the tree below is then headed too.
 * Each part keeps its heading in place and scrolls its own rows, and either
 * folds away.
 */
function drawOpen() {
  const { tabs, front } = shared.panel;
  const rows = tabs.map((view) => {
    const name = view.title.textContent ?? "";
    const path = view.kind === "file" ? (view as FileView).path : "";
    const sign = path ? fileIcon(name) : icon(view.kind === "page" ? "web" : "changes");
    // Its folder tells two files of one name apart.
    const folder = el("span", { className: "folder", textContent: path ? nameOf(parentOf(path)) : "" });
    const row = el("li", { className: `side-row${view === front ? " on" : ""}`, title: view.tab.title, tabIndex: -1 }, sign, el("span", { className: "name", textContent: name }), folder, el("span", { className: "row-tools" }, rowTool("close", "Close", () => shared.close(view))));
    row.addEventListener("click", () => (shared.reveal(), shared.front(view)));
    return row;
  });
  const some = tabs.length > 0;
  $("files-open-head").replaceChildren(...(some ? [groupHead("Open", null, folded("files-open"), () => fold("files-open"))] : []));
  $("files-tree-head").replaceChildren(...(some ? [groupHead("Files", null, folded("files-tree"), () => fold("files-tree"))] : []));
  $("files-open").replaceChildren(...rows);
  $("files-open").hidden = !some || folded("files-open");
  $("files-split").hidden = !some || folded("files-open") || folded("files-tree");
  $("files-tree").hidden = some && folded("files-tree");
}

/** Lists `folders`, and draws the tree again when one of them changed, unless told not to. */
async function listFolders(folders: string[], redraw = true) {
  const reply = await files("list", { folders }).catch(() => null);
  let changed = false;
  for (const listing of reply?.folders ?? []) {
    if (!same(state.listings.get(listing.folder), listing)) changed = true;
    state.listings.set(listing.folder, listing);
  }
  if (changed && redraw) drawTree();
}

const isNew = (kind: ChangeKind) => kind === "added" || kind === "untracked";
/** The kind a folder shows that held `before` and holds a change of `kind` too. */
function held(before: ChangeKind | undefined, kind: ChangeKind): ChangeKind {
  if (before === "conflicted" || kind === "conflicted") return "conflicted";
  return isNew(kind) && (!before || isNew(before)) ? kind : "modified";
}

/**
 * Each changed file by its full path, and the folders that hold one: by the
 * kind they hold while everything in them is new, else as modified. A folder
 * the tree lists is there, whatever was deleted from it.
 */
function marks() {
  const kinds = new Map<string, ChangeKind>();
  const holding = new Map<string, ChangeKind>();
  const { changes } = shared.panel;
  if (!changes?.root) return { kinds, holding };
  for (const change of changes.files) {
    const path = `${changes.root}/${change.path}`;
    kinds.set(path, change.kind);
    for (let folder = parentOf(path); inside(folder, changes.root); folder = parentOf(folder)) {
      holding.set(folder, held(holding.get(folder), change.kind));
      if (folder === changes.root) break;
    }
  }
  return { kinds, holding };
}

export function drawTree() {
  state.stale = false;
  const root = home();
  const list = $("files-tree");
  // The folder is named, and its tip tells where it is.
  const named = root ? nameOf(root) : "Open a folder";
  if ($("files-root").textContent !== named) $("files-root").textContent = named;
  $("files-pick").title = root ? shortPath(root) : "Open a folder";
  if (!root) return fillRows(list, [["No folder open", () => note("No folder open")]]);
  if (!state.listings.has(root)) return void listFolders([root]);
  const open = state.open.get(root) ?? new Set();
  const found = marks();
  // Each row as what it shows and how to make it, so a row that shows the same stays.
  const rows: Wanted[] = [];
  const noted = (folder: string, text: string, depth: number) => rows.push([JSON.stringify([folder, text]), () => note(text, depth)]);
  const add = (folder: string, depth: number) => {
    const listed = state.listings.get(folder);
    if (!listed) return;
    if (listed.missing) noted(folder, "Folder gone", depth);
    const enters = folder === state.entering;
    for (const entry of listed.entries) {
      const path = `${slash(folder)}/${entry.name}`;
      const unfolded = entry.dir && open.has(path);
      const kind = entry.dir ? found.holding.get(path) : found.kinds.get(path);
      rows.push([JSON.stringify([path, entry.dir, unfolded, depth, entry.ignored, kind]), () => treeRow(path, entry.name, entry.dir, unfolded, depth, entry.ignored, kind, enters)]);
      if (unfolded) add(path, depth + 1);
    }
    if (listed.more) noted(folder, `${listed.more} more not shown`, depth);
  };
  add(root, 0);
  // A row kept from the last drawing has settled in already.
  fillRows(list, rows);
}

function treeRow(path: string, name: string, dir: boolean, unfolded: boolean, depth: number, ignored: boolean, kind: ChangeKind | undefined, enters: boolean) {
  const row: Row = el("li", { className: `side-row${dir ? " dir" : ""}`, title: shortPath(path), tabIndex: -1 });
  row.dataset.path = path;
  row.classList.toggle("ignored", ignored);
  row.classList.toggle("enter", enters);
  // What changes while the file stays as it is: whether it is in front, and whether it has unsaved changes.
  row.mark = () => {
    row.classList.toggle("on", active() === path);
    row.classList.toggle("unsaved", !dir && unsaved(path));
  };
  if (kind) row.dataset.kind = kind;
  hold(
    row,
    dir ? icon(unfolded ? "folderOpen" : "folder") : fileIcon(name),
    el("span", { className: "name", textContent: name }),
    kind && (dir ? el("i", { className: "dot" }) : letter(kind)),
  );
  indent(row, depth);
  row.addEventListener("click", () => (dir ? toggleFolder(path) : open(path)));
  row.addEventListener("contextmenu", (event) => fileMenu(row, path, event, home(), dir ? undefined : () => open(path), dir ? path : undefined));
  return row;
}

/** The folders unfolded under the followed folder, kept for it. */
function unfolded() {
  const root = home();
  const open = state.open.get(root) ?? new Set<string>();
  state.open.set(root, open);
  return open;
}

async function toggleFolder(path: string) {
  const open = unfolded();
  if (open.delete(path)) return drawTree();
  open.add(path);
  if (!state.listings.has(path)) await listFolders([path], false);
  state.entering = path;
  drawTree();
  state.entering = null;
}

/** Unfolds the folders down to `path`, so the tree shows it. */
export function reveal(path: string) {
  const root = home();
  if (!root || !inside(path, root)) return;
  const open = unfolded();
  const folders: string[] = [];
  for (let folder = parentOf(path); folder.length > root.length; folder = parentOf(folder)) folders.push(folder);
  if (folders.every((folder) => open.has(folder) && state.listings.has(folder))) return;
  for (const folder of folders) open.add(folder);
  listFolders([root, ...folders.filter((folder) => !state.listings.has(folder))], false).then(drawTree);
}

// Finding files by name

/** The names of every file under `root`, asked for again once they are older than a few seconds. */
export function names(root = home()) {
  if (state.names?.root !== root || Date.now() - state.names.at > NAMES_FOR) {
    const asked = files("names", { folder: root }).then((reply) => reply.names ?? [], () => []);
    state.names = { root, at: Date.now(), names: asked };
  }
  return state.names.names;
}

/** The files under the folder in front whose names `query` finds, the likeliest first. */
export async function namesFound(query: string) {
  const lower = query.toLowerCase();
  const ranked = (await names()).map((name) => [name, score(name, lower)] as const).filter(([, points]) => points >= 0);
  return ranked.sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Asks again for the unfolded folders, and draws the colours that changed while the tree was hidden. */
export async function refreshTree() {
  const root = home();
  if (!showing()) return;
  if (state.stale) drawTree();
  if (root) await listFolders([root, ...(state.open.get(root) ?? [])]);
}

/** A new folder to follow: its tree as it was left. */
export function treeFollow() {
  state.names = null;
  drawTree();
}

/** The changes colour the tree. */
export function treeChanged() {
  if (!showing()) return void (state.stale = true);
  drawTree();
}

export function setupTree() {
  rowKeys($("files-tree"));
  // The Open part is as tall as its rows, up to the height the line between the parts was dragged to.
  const open = $("files-open");
  const size = (height: number) => (open.style.maxHeight = `${height}px`);
  if (kept("files-open-height")) size(Number(kept("files-open-height")));
  dragging(
    $("files-split"),
    (event) => size(Math.max(OPEN_LEAST, Math.min(event.clientY - open.getBoundingClientRect().top, $("files-tree-column").clientHeight - TREE_LEAST))),
    () => keep("files-open-height", Number.parseFloat(open.style.maxHeight)),
  );
  $("files-fold").addEventListener("click", () => {
    state.open.set(home(), new Set());
    drawTree();
  });
}
