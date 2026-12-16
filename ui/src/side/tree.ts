// The panel's tree: the folder the panel on screen follows, and a filter that
// finds any file by name and, after `?`, any text in the files. What it opens
// becomes a tab of that panel.

import { $, el, hold } from "../shared/dom";
import { inside, nameOf, parentOf, score, shortPath, slash } from "../shared/path";
import type { ChangeKind, Listing } from "../shared/types";
import { type FileView, openFile, unsaved } from "./file";
import { fileIcon, fileMenu, files, icon, letter, note, rowKeys, same, shared } from "./panel";

const SHOWN_MOST = 200; // The most names a filter lists.
const NAMES_FOR = 10_000; // How long the names of every file are trusted, in milliseconds.

const state = {
  open: new Map<string, Set<string>>(), // The folders unfolded under each root.
  listings: new Map<string, Listing>(),
  names: null as { root: string; at: number; names: Promise<string[]> } | null,
  query: "",
  found: 0, // The filter's chosen result.
  searching: 0, // Counts the searches asked for, so only the latest shows.
  entering: null as string | null, // A folder just unfolded, whose rows settle in.
  stale: false, // Whether the tree's colours changed while it was hidden.
};

const home = () => shared.panel.context?.root ?? "";
/** The file in front of the panel on screen, which the tree marks. */
const active = () => (shared.panel.front?.kind === "file" ? (shared.panel.front as FileView).path : null);
const open = (path: string, line?: number) => openFile(shared.panel, path, { line });
export const rowOf = (path: string) => $("files-tree").querySelector<HTMLElement>(`.side-row[data-path="${CSS.escape(path)}"]`);
/** Whether the tree is on screen. */
const showing = () => $("files-tree-column").offsetParent !== null;

/** Marks the row of the file in front, and no other. */
export function markActive() {
  const path = active();
  for (const row of $("files-tree").querySelectorAll(".side-row.on")) row.classList.remove("on");
  if (path && !state.query) rowOf(path)?.classList.add("on");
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

/** Each changed file by its full path, and the folders that hold one, by the kind they hold. */
function marks() {
  const kinds = new Map<string, ChangeKind>();
  const holding = new Map<string, ChangeKind>();
  const { changes } = shared.panel;
  if (!changes?.root) return { kinds, holding };
  for (const change of changes.files) {
    const path = `${changes.root}/${change.path}`;
    kinds.set(path, change.kind);
    for (let folder = parentOf(path); inside(folder, changes.root); folder = parentOf(folder)) {
      if (!holding.has(folder) || change.kind === "modified") holding.set(folder, change.kind);
      if (folder === changes.root) break;
    }
  }
  return { kinds, holding };
}

export function drawTree() {
  if (state.query) return;
  state.stale = false;
  const root = home();
  const list = $("files-tree");
  const foldered = document.body.classList.contains("foldered");
  // In the Folders view the folder is named, and its tip tells where it is.
  $("files-root").textContent = root ? (foldered ? nameOf(root) : shortPath(root)) : foldered ? "Open a folder" : "";
  $("files-root").title = root;
  if (!root) return list.replaceChildren(note(foldered ? "No folder is open." : "Open a session or a shell to see the files it works on."));
  if (!state.listings.has(root)) return void listFolders([root]);
  const open = state.open.get(root) ?? new Set();
  const found = marks();
  const rows: HTMLElement[] = [];
  const add = (folder: string, depth: number) => {
    const listed = state.listings.get(folder);
    if (!listed) return;
    if (listed.missing) rows.push(note("This folder is gone.", depth));
    for (const entry of listed.entries) {
      const path = `${slash(folder)}/${entry.name}`;
      const unfolded = entry.dir && open.has(path);
      const row = treeRow(path, entry.name, entry.dir, unfolded, depth, entry.ignored, entry.dir ? found.holding.get(path) : found.kinds.get(path));
      row.classList.toggle("enter", folder === state.entering);
      rows.push(row);
      if (unfolded) add(path, depth + 1);
    }
    if (listed.more) rows.push(note(`${listed.more} more not shown`, depth));
  };
  add(root, 0);
  list.replaceChildren(...rows);
}

function treeRow(path: string, name: string, dir: boolean, unfolded: boolean, depth: number, ignored: boolean, kind: ChangeKind | undefined) {
  const row = el("li", { className: `side-row${dir ? " dir" : ""}`, title: shortPath(path), tabIndex: -1 });
  row.dataset.path = path;
  row.style.setProperty("--depth", String(depth));
  row.classList.toggle("ignored", ignored);
  row.classList.toggle("on", active() === path);
  row.classList.toggle("unsaved", !dir && unsaved(path));
  if (kind) row.dataset.kind = kind;
  hold(
    row,
    el("span", { className: `chevron${unfolded ? " open" : ""}` }, dir && icon("fold")),
    dir ? icon(unfolded ? "folderOpen" : "folder") : fileIcon(name),
    el("span", { className: "name", textContent: name }),
    kind && (dir ? el("i", { className: "dot" }) : letter(kind)),
  );
  row.addEventListener("click", () => (dir ? toggleFolder(path) : open(path)));
  row.addEventListener("contextmenu", (event) => fileMenu(row, path, event, home(), dir ? undefined : () => open(path)));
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

// Finding files by name, and text in them

/** The names of every file under `root`, asked for again once they are older than a few seconds. */
export function names(root = home()) {
  if (state.names?.root !== root || Date.now() - state.names.at > NAMES_FOR) {
    const asked = files("names", { folder: root }).then((reply) => reply.names ?? [], () => []);
    state.names = { root, at: Date.now(), names: asked };
  }
  return state.names.names;
}

/** A row the filter found: a file's name and folder. */
function foundRow(name: string, className: string) {
  return el("li", { className: `side-row ${className}`, title: name, tabIndex: -1 }, fileIcon(name), el("span", { className: "name", textContent: nameOf(name) }), el("span", { className: "folder", textContent: parentOf(`/${name}`).slice(1) }));
}

/** Draws what the filter finds: names, or after `?`, places where text occurs. */
async function filter() {
  const turn = ++state.searching;
  const query = state.query;
  const list = $("files-tree");
  if (!query) return drawTree();
  if (query.startsWith("?")) {
    const text = query.slice(1).trim();
    if (text.length < 2) return list.replaceChildren(note("Type what to look for in the files."));
    await new Promise((wait) => setTimeout(wait, 200));
    if (turn !== state.searching) return;
    list.replaceChildren(note("Searching…"));
    const reply = await files("grep", { folder: home(), text }).catch((error: Error) => (list.replaceChildren(note(error.message)), null));
    if (turn !== state.searching || !reply) return;
    const found = reply.matches ?? [];
    if (!found.length) return list.replaceChildren(note("Found nowhere."));
    const rows: HTMLElement[] = [];
    let last = "";
    for (const match of found) {
      if (match.path !== last) rows.push(foundRow((last = match.path), "found-file"));
      const line = el("li", { className: "side-row found-line", tabIndex: -1 }, el("span", { className: "number", textContent: String(match.line) }), highlighted(match.text, text));
      line.addEventListener("click", () => open(`${home()}/${match.path}`, match.line));
      rows.push(line);
    }
    if (reply.more) rows.push(note("More places than shown."));
    return list.replaceChildren(...rows);
  }
  const all = await names();
  if (turn !== state.searching) return;
  const lower = query.toLowerCase();
  const ranked = all.map((name) => [name, score(name, lower)] as const).filter(([, points]) => points >= 0).sort((a, b) => b[1] - a[1]).slice(0, SHOWN_MOST);
  if (!ranked.length) return list.replaceChildren(note("No file has that name."));
  state.found = 0;
  list.replaceChildren(
    ...ranked.map(([name], at) => {
      const row = foundRow(name, `found-name${at === 0 ? " on" : ""}`);
      row.addEventListener("click", () => open(`${home()}/${name}`));
      return row;
    }),
  );
}

/** Moves the filter's choice `by` rows, without ranking the names again. */
function choose(by: number) {
  const rows = [...$("files-tree").querySelectorAll<HTMLElement>(".found-name")];
  if (!rows.length) return;
  state.found = Math.max(0, Math.min(rows.length - 1, state.found + by));
  rows.forEach((row, at) => row.classList.toggle("on", at === state.found));
  rows[state.found].scrollIntoView({ block: "nearest" });
}

/** `text` with `query` marked where it occurs, in either case. */
function highlighted(text: string, query: string) {
  const span = el("span", { className: "found-text" });
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) span.textContent = text;
  else span.append(text.slice(0, at), el("mark", { textContent: text.slice(at, at + query.length) }), text.slice(at + query.length));
  return span;
}

/** Asks again for the unfolded folders, and draws the colours that changed while the tree was hidden. */
export async function refreshTree() {
  const root = home();
  if (!showing()) return;
  if (state.stale) drawTree();
  if (root && !state.query) await listFolders([root, ...(state.open.get(root) ?? [])]);
}

/** A new folder to follow: its tree as it was left, and what the filter found goes. */
export function treeFollow() {
  state.names = null;
  if (state.query) filter();
  else drawTree();
}

/** The changes colour the tree. */
export function treeChanged() {
  if (!showing()) return void (state.stale = true);
  if (!state.query) drawTree();
}

/**
 * Puts the keys in the filter. In the Folders view it takes the folder's
 * place at the head of the list while it has the keys or a word to find.
 */
export function seek() {
  const input = $("files-filter");
  $("files-tree-column").classList.add("seeking");
  input.focus();
  input.select();
}

export function setupTree() {
  const input = $("files-filter");
  // In the Folders view the filter gives the head back to the folder once it has neither the keys nor a word.
  const settle = () => $("files-tree-column").classList.toggle("seeking", Boolean(state.query) || document.activeElement === input);
  input.addEventListener("input", () => {
    state.query = input.value.trim();
    settle();
    filter();
  });
  input.addEventListener("blur", () => $("files-tree-column").classList.toggle("seeking", Boolean(state.query)));
  $("files-seek").addEventListener("click", seek);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      input.value = state.query = "";
      filter();
      input.blur();
    } else if (event.key === "Enter") {
      event.preventDefault();
      $("files-tree").querySelector<HTMLElement>(".found-name.on, .found-line")?.click();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !state.query.startsWith("?")) {
      event.preventDefault();
      choose(event.key === "ArrowDown" ? 1 : -1);
    }
  });
  rowKeys($("files-tree"));
  $("files-fold").addEventListener("click", () => {
    state.open.set(home(), new Set());
    drawTree();
  });
}
