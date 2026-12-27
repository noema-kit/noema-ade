// The Files list: the tabs open in the panel on screen, as VS Code's Open
// Editors, and the tree of the folder that panel follows. What the tree
// opens becomes a tab of the panel.

import { $, composing, dragging, el, fillRows, hold, indent, keep, kept, type Row, type Wanted } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { pressed } from "../shared/keys";
import { inside, nameOf, parentOf, score, shortPath, slash } from "../shared/path";
import type { ChangeKind, Listing } from "../shared/types";
import { type FileView, showFile, unsaved } from "./file";
import { create, move, rootMenu, trash, treeMenu } from "./menus";
import { files, groupHead, icon, letter, note, rowKeys, rowTool, same, shared, signOf } from "./panel";

/** A row a search found: a file's name and folder. */
export function foundRow(name: string, className: string) {
  return el("li", { className: `side-row ${className}`, title: name, tabIndex: -1 }, fileIcon(name), el("span", { className: "name", textContent: nameOf(name) }), el("span", { className: "folder", textContent: parentOf(`/${name}`).slice(1) }));
}

const NAMES_FOR = 10_000; // How long the names of every file are trusted, in milliseconds.
const OPEN_LEAST = 36; // The least height the Open part can be dragged to, in pixels: a row.
const TREE_LEAST = 120; // The height dragging it leaves the tree.

/** What was cut or copied in the tree, to paste. */
export const clip = { path: null as string | null, cut: false };

/** A name being typed in the tree: for what is at `path`, or for a new file or folder in `folder`. */
interface Naming {
  folder: string;
  path?: string;
  dir: boolean;
}

const state = {
  naming: null as Naming | null,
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
    // Its folder tells two files of one name apart.
    const folder = el("span", { className: "folder", textContent: path ? nameOf(parentOf(path)) : "" });
    const row = el("li", { className: `side-row${view === front ? " on" : ""}`, title: view.tab.title, tabIndex: -1 }, signOf(view), el("span", { className: "name", textContent: name }), folder, el("span", { className: "row-tools" }, rowTool("close", "Close", () => shared.close(view))));
    row.addEventListener("click", () => (shared.reveal(), shared.front(view)));
    row.addEventListener("contextmenu", (event) => shared.menu(row, event, view));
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
  const { naming } = state;
  // The row a name is typed in stays as it is however the tree changes around it.
  const typed = (depth: number) => rows.push([`naming ${serialOf(naming!)}`, () => nameRow(naming!, depth)]);
  const add = (folder: string, depth: number) => {
    const listed = state.listings.get(folder);
    if (!listed) return;
    if (naming && !naming.path && naming.folder === folder) typed(depth);
    if (listed.missing) noted(folder, "Folder gone", depth);
    const enters = folder === state.entering;
    for (const entry of listed.entries) {
      const path = `${slash(folder)}/${entry.name}`;
      const unfolded = entry.dir && open.has(path);
      const kind = entry.dir ? found.holding.get(path) : found.kinds.get(path);
      if (naming?.path === path) typed(depth);
      else rows.push([JSON.stringify([path, entry.dir, unfolded, depth, entry.ignored, kind]), () => treeRow(path, entry.name, entry.dir, unfolded, depth, entry.ignored, kind, enters)]);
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
  // What changes while the file stays as it is: whether it is in front, whether it is cut, and whether it has unsaved changes.
  row.mark = () => {
    row.classList.toggle("on", active() === path);
    row.classList.toggle("cut", clip.cut && clip.path === path);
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
  row.addEventListener("contextmenu", (event) => treeMenu(row, event, path, dir, kind));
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
export async function reveal(path: string) {
  const root = home();
  if (!root || !inside(path, root)) return;
  const open = unfolded();
  const folders: string[] = [];
  for (let folder = parentOf(path); folder.length > root.length; folder = parentOf(folder)) folders.push(folder);
  if (folders.every((folder) => open.has(folder) && state.listings.has(folder))) return;
  for (const folder of folders) open.add(folder);
  await listFolders([root, ...folders.filter((folder) => !state.listings.has(folder))], false);
  drawTree();
}

/** Brings the row of `path` into sight and gives it the keys. */
export function focusRow(path: string) {
  const row = rowOf(path);
  row?.scrollIntoView({ block: "nearest" });
  row?.focus({ preventScroll: true });
}

/** Shows what is at `path` in the tree, unfolding both on the way. */
export async function showInTree(path: string) {
  if (folded("files-tree")) fold("files-tree");
  await reveal(path);
  focusRow(path);
}

// Naming in the tree

const serials = new WeakMap<Naming, number>(); // Tells one name typed from the next, as their rows are made anew.
let named = 0;
const serialOf = (naming: Naming) => serials.get(naming) ?? (serials.set(naming, ++named), named);

/** Asks for the name of a new file or folder in `folder`, in a row at its top. */
export async function nameNew(folder: string, dir: boolean) {
  const open = unfolded();
  if (folder !== home()) open.add(folder);
  if (!state.listings.has(folder)) await listFolders([folder], false);
  typeName({ folder, dir });
}

/** Asks for another name for what is at `path`, in its row. */
export const renameRow = (path: string, dir: boolean) => typeName({ folder: parentOf(path), path, dir });

function typeName(naming: Naming) {
  if (folded("files-tree")) fold("files-tree");
  state.naming = naming;
  drawTree();
  const input = $("files-tree").querySelector<HTMLInputElement>("input.rename");
  if (!input) return;
  input.scrollIntoView({ block: "nearest" });
  input.focus({ preventScroll: true });
  // A file's ending is seldom what changes.
  const ending = naming.dir ? -1 : input.value.lastIndexOf(".");
  input.setSelectionRange(0, ending > 0 ? ending : input.value.length);
}

/**
 * The row a name is typed in. Return or leaving it takes the name, Escape
 * does not. A name refused at Return stays, to be changed.
 */
function nameRow(naming: Naming, depth: number) {
  const { folder, path, dir } = naming;
  const old = path ? nameOf(path) : "";
  const input = el("input", { className: "rename", value: old, spellcheck: false, autocomplete: "off" });
  input.setAttribute("aria-label", path ? "New name" : dir ? "Folder name" : "File name");
  const sign = () => (dir ? icon("folder") : fileIcon(input.value));
  const row = el("li", { className: `side-row naming${dir ? " dir" : ""}` }, sign(), input);
  let sent = false;
  const end = () => {
    if (state.naming === naming) state.naming = null;
    drawTree();
  };
  const take = async (left: boolean) => {
    if (sent || state.naming !== naming) return;
    // A name may lead through folders, as `notes/today.md`.
    const name = input.value.trim().split("/").filter((part) => part && part !== ".").join("/");
    if (!name || name === old) return end(), left || (path && focusRow(path));
    sent = true;
    const to = `${slash(folder)}/${name}`;
    // The row goes once the core took the name, as the tree is drawn with what it made.
    const taking = path ? move(path, to, end) : create(to, dir, end);
    if (await taking) return;
    sent = false;
    if (left) end();
  };
  input.addEventListener("input", () => row.querySelector("svg")!.replaceWith(sign()));
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (composing(event)) return;
    if (event.key === "Enter") take(false);
    else if (event.key === "Escape") (end(), path ? focusRow(path) : $("files-tree").focus());
  });
  // Another app coming to the front takes the keys for a while, not the name.
  input.addEventListener("blur", () => document.hasFocus() && take(true));
  for (const type of ["click", "contextmenu"]) row.addEventListener(type, (event) => event.stopPropagation());
  return indent(row, depth);
}

/** Lists the tree again after files changed at the person's word, unfolded down to `path` if given. */
export async function treeSettled(path?: string) {
  state.names = null;
  const root = home();
  if (!root) return;
  const folder = path && inside(path, root) ? parentOf(path) : root;
  await listFolders([...new Set([root, ...(state.open.get(root) ?? []), folder])], false);
  if (path) await reveal(path);
  drawTree();
  // The changes, which colour the tree, are read again too.
  shared.refresh();
}

/** Follows a folder moved from `from` to `to`, or gone with null: what was unfolded in it stays so. */
export function treeMoved(from: string, to: string | null) {
  for (const [root, open] of state.open) {
    state.open.set(root, new Set([...open].flatMap((folder) => (!inside(folder, from) ? [folder] : to === null ? [] : [to + folder.slice(from.length)]))));
  }
  for (const folder of [...state.listings.keys()]) if (inside(folder, from)) state.listings.delete(folder);
  if (clip.path && inside(clip.path, from)) clip.path = to === null ? null : to + clip.path.slice(from.length);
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
  const tree = $("files-tree");
  rowKeys(tree);
  tree.addEventListener("keydown", (event) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>(".side-row[data-path]");
    if (!row) return;
    if (event.key === "F2") renameRow(row.dataset.path!, row.classList.contains("dir"));
    else if (pressed(event) === "mod+Backspace") trash(row.dataset.path!);
    else return;
    event.preventDefault();
  });
  // Beside the rows, and on the folder's name above them, a right click is on the folder itself.
  tree.addEventListener("contextmenu", (event) => event.target === tree && rootMenu(tree, event));
  $("files-pick").addEventListener("contextmenu", (event) => rootMenu($("files-pick"), event));
  $("files-add").addEventListener("click", () => rootMenu($("files-add")));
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
