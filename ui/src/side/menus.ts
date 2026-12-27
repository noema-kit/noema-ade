// What a right click offers in the tree and on the panel's tabs, and what a
// person does to files from there: making, renaming, moving and copying them,
// and moving them to the Trash, from where Undo puts them back.

import { display } from "../shared/keys";
import { menu, menuGroups, menuItem } from "../shared/menu";
import { inside, nameOf, parentOf, slash } from "../shared/path";
import type { ChangeKind, FilesReply } from "../shared/types";
import { type FileView, filesGone, filesMoved, showFile } from "./file";
import { copyItems, files, outsideItems, rootOf, shared, type View } from "./panel";
import { clip, drawTree, focusRow, nameNew, renameRow, showInTree, treeMoved, treeSettled } from "./tree";

/** Asks the core to change files, and says why when it refuses. */
const change = (command: string, args: object): Promise<FilesReply | null> => files(command, args).catch((error: Error) => (shared.lent.toast(error.message), null));

/** Makes an empty file at `path`, or a folder, shows it in the tree, and opens a file to write in. False when refused; `taken` runs once it is not. */
export async function create(path: string, dir: boolean, taken: () => void) {
  if (!(await change("create", { path, dir }))) return false;
  taken();
  await treeSettled(path);
  if (dir) focusRow(path);
  else showFile(shared.panel, path, { mode: /\.(md|markdown|mdx)$/i.test(path) ? "live" : "file" });
  return true;
}

/** Moves `from` to `to`, and the tabs and the unfolded folders with it. False when refused; `taken` runs once it is not. */
export async function move(from: string, to: string, taken?: () => void) {
  if (!(await change("move", { from, to }))) return false;
  taken?.();
  filesMoved(from, to);
  treeMoved(from, to);
  await treeSettled(to);
  focusRow(to);
  return true;
}

/** Copies what is at `from` into `folder`, under a free name. */
async function copyInto(from: string, folder: string) {
  const place = (await change("copy", { from, folder }))?.place;
  if (!place) return;
  await treeSettled(place);
  focusRow(place);
}

/** Puts what was cut or copied into `folder`. What was cut is moved once. */
async function paste(folder: string) {
  const { path, cut } = clip;
  if (!path) return;
  if (!cut) return copyInto(path, folder);
  if (parentOf(path) === slash(folder) || (await move(path, `${slash(folder)}/${nameOf(path)}`))) hold(null);
}

/** Holds a path to paste, cut or copied, or none. */
function hold(path: string | null, cut = false) {
  Object.assign(clip, { path, cut });
  drawTree();
}

/** Moves what is at `path` to the Trash and closes its tabs, offering to put it back. */
export async function trash(path: string) {
  const reply = await change("trash", { path });
  if (!reply) return;
  filesGone(path);
  treeMoved(path, null);
  await treeSettled();
  const { place } = reply;
  const undo = async () => (await change("move", { from: place, to: path })) && (await treeSettled(path), focusRow(path));
  shared.lent.toast(`Moved ${nameOf(path)} to the Trash`, place ? { label: "Undo", act: undo } : undefined);
}

const makeItems = (folder: string) => [menuItem("New file…", () => nameNew(folder, false)), menuItem("New folder…", () => nameNew(folder, true))];
const pasteItem = (folder: string) => clip.path && menuItem("Paste", () => paste(folder), { title: nameOf(clip.path) });

/** What a right click on a row of the tree offers, for a file or a folder. */
export function treeMenu(row: HTMLElement, event: MouseEvent, path: string, dir: boolean, kind?: ChangeKind) {
  event.preventDefault();
  const root = rootOf(shared.panel);
  const removal = menuItem("Move to Trash", () => trash(path), { hint: display("mod+Backspace") });
  removal.classList.add("danger");
  menu(row, menuGroups(
    dir ? makeItems(path) : [menuItem("Open", () => showFile(shared.panel, path)), kind === "modified" && menuItem("Open changes", () => showFile(shared.panel, path, { mode: "diff" }))],
    outsideItems(path, dir),
    [menuItem("Cut", () => hold(path, true)), menuItem("Copy", () => hold(path)), dir && pasteItem(path), menuItem("Duplicate", () => copyInto(path, parentOf(path)))],
    copyItems(path, root),
    [menuItem("Rename…", () => renameRow(path, dir), { hint: "F2" }), removal],
  ), { x: event.clientX, y: event.clientY });
}

/** What the tree offers for the folder it shows: under `anchor`, or at a right click on it or beside the rows. */
export function rootMenu(anchor: HTMLElement, event?: MouseEvent) {
  const root = rootOf(shared.panel);
  if (!root) return;
  event?.preventDefault();
  menu(anchor, event ? menuGroups([...makeItems(root), pasteItem(root)], outsideItems(root, true), copyItems(root)) : makeItems(root), event && { x: event.clientX, y: event.clientY });
}

/** Closes tabs of a panel, the one in front last, so none between comes forward and is read; `stays` comes forward in its place. */
function closeViews(views: View[], stays?: View) {
  const front = views.find((view) => view === view.home.front);
  if (front && stays) shared.front(stays);
  for (const view of [...views.filter((view) => view !== front), front]) if (view) shared.close(view);
}

/** What a right click on a tab of the panel offers, there or on its row in the tree's Open part. */
export function viewMenu(anchor: HTMLElement, event: MouseEvent, view: View) {
  event.preventDefault();
  const { home, kind } = view;
  const root = rootOf(home);
  const after = home.tabs.slice(home.tabs.indexOf(view) + 1);
  const others = home.tabs.filter((tab) => tab !== view);
  const path = kind === "file" ? (view as FileView).path : null;
  const kept = view.kept();
  const url = kept.kind === "page" ? kept.url : null;
  menu(anchor, menuGroups(
    [
      menuItem("Close", () => shared.close(view)),
      others.length > 0 && menuItem("Close others", () => closeViews(others, view)),
      after.length > 0 && menuItem("Close to the right", () => closeViews(after, view)),
      others.length > 0 && menuItem("Close all", () => closeViews([...home.tabs])),
    ],
    path ? [
      // A file of a pane's panel can move to the Folders view, where it stays whichever pane is active.
      home.root === undefined && menuItem("Open in Folders", () => shared.inFolders(path)),
      root && inside(path, root) && menuItem("Show in Files", () => (shared.lent.showList("files"), showInTree(path))),
      ...outsideItems(path),
    ] : [],
    path ? copyItems(path, root) : [],
    url ? [
      menuItem("Copy link", () => navigator.clipboard.writeText(url).then(() => shared.lent.toast("Copied"), () => shared.lent.toast("Could not copy"))),
      menuItem("Open in browser", () => shared.lent.outside(url)),
    ] : [],
  ), { x: event.clientX, y: event.clientY });
}
