// A file as a tab of a panel: to read, edit, preview as Markdown or edit it
// as it reads, or compare with its last commit. Its views are switched as
// in Obsidian, from controls in its corner that show only under the pointer.

import { button, el, hold, keep, kept } from "../shared/dom";
import type { Editor } from "./editor";
import type { Links } from "../markdown/markdown";
import { files, icon, makeView, type Mode, note, type Panel, same, shared, type View } from "./panel";
import { fileIcon } from "../shared/file-icons";
import { menu, menuItem } from "../shared/menu";
import { inside, nameOf, parentOf, relative, shortPath } from "../shared/path";
import { watch } from "../settings/theme";
import type { OpenedFile, Stamp } from "../shared/types";
import { names, reveal, rowOf } from "./tree";

/** A file open in a tab. */
export interface FileView extends View {
  path: string;
  mode: Mode;
  bar: HTMLElement; // Its views, in its corner.
  banner: HTMLElement; // What to do once it changed on disk under what was typed.
  doc: HTMLElement; // The file itself.
  editor: Editor | null;
  stamp: Stamp | null;
  writable: boolean;
  /** Whether the editor holds text not saved. */
  dirty: boolean;
  /** Set when the file changed on disk while it had unsaved changes, or a save found it changed. */
  clash: "changed" | "conflict" | null;
  /** The text a preview last drew, so it is drawn again only when that changes. */
  previewed?: string;
  outline: { id: string; text: string; level: number }[];
  turn: number; // Counts the loads asked for, so only the latest shows.
  loading?: Promise<unknown>;
  saving: Promise<unknown>; // Saves go one after another.
}

const MARKDOWN = /\.(md|markdown|mdx)$/i;
/** How a Markdown file opens: drawn to read, or drawn as it reads and editable, as last chosen. */
const markdownView = (): Mode => (kept("markdown-view") === "live" ? "live" : "preview");

const opened = new Set<FileView>(); // Every file open in a tab, in whichever panel.
/** What was typed and not saved in a file whose editor closed, and the file as it was then. */
const drafts = new Map<string, { text: string; stamp: Stamp | null }>();

const kindOf = (doc: FileView) => {
  const { changes } = doc.home;
  if (!changes?.root || !inside(doc.path, changes.root)) return undefined;
  return changes.files.find((change) => `${changes.root}/${change.path}` === doc.path)?.kind;
};
export const unsaved = (path: string) => drafts.has(path) || [...opened].some((doc) => doc.path === path && doc.dirty);
const isFile = (view: View): view is FileView => view.kind === "file";
/** The files open in `panel`'s tabs. */
export const filesIn = (panel: Panel) => panel.tabs.filter(isFile);

/** A tab for the file at `path`, not yet read. */
export function makeFile(home: Panel, path: string, mode: Mode): FileView {
  const doc = makeView(home, "file", nameOf(path), shortPath(path)) as FileView;
  Object.assign(doc, { path, mode, editor: null, stamp: null, writable: false, dirty: false, clash: null, outline: [], turn: 0, saving: Promise.resolve() });
  doc.bar = el("div", { className: "file-tools" });
  doc.banner = el("div", { className: "file-banner", hidden: true });
  doc.banner.setAttribute("role", "status");
  doc.doc = el("div", { className: "doc", tabIndex: -1 });
  doc.node.append(doc.bar, doc.banner, doc.doc);
  doc.face = {
    // Without an editor its page takes the keys, which would otherwise stay in the pane left.
    focus: () => (doc.editor?.view ?? doc.doc.querySelector<HTMLElement>(".preview") ?? doc.doc).focus(),
    fit() {},
    clear() {},
    find() {},
    drop() {},
    restyle() {},
    foreign: () => false,
    // What was typed and not saved is kept, to come back when the file opens again.
    close() {
      keepDraft(doc);
      doc.turn += 1;
      doc.editor?.destroy();
      opened.delete(doc);
    },
  };
  // One kept from the last run is read when first looked at.
  doc.refresh = () => (doc.loading ? checkDoc(doc) : load(doc, doc.mode));
  doc.shows = (place) => place === doc.path;
  doc.kept = () => ({ kind: "file", path: doc.path, mode: doc.mode });
  opened.add(doc);
  return doc;
}

/** Opens a file as a list does, with its panel brought into sight. */
export const showFile = (...file: Parameters<typeof openFile>) => (shared.reveal(), openFile(...file));

/**
 * Opens the file at `path` in a tab of `home`, at a line if given, as itself,
 * a preview or a comparison, and gives it the keys unless told to keep `quiet`.
 */
export async function openFile(home: Panel, path: string, options: { line?: number | null; column?: number | null; mode?: Mode; quiet?: boolean } = {}) {
  let doc = filesIn(home).find((open) => open.path === path);
  const view = markdownView();
  const wanted = options.mode ?? (doc ? doc.mode : MARKDOWN.test(path) && !(options.line && view === "preview") ? view : "file");
  doc ??= makeFile(home, path, wanted);
  shared.front(doc);
  if (home === shared.panel) reveal(path);
  if (doc.mode !== wanted || (!doc.editor && !doc.loading && doc.previewed === undefined)) await load(doc, wanted);
  else await doc.loading;
  if (options.line) {
    if (doc.mode === "preview") await load(doc, "file");
    doc.editor?.goTo(options.line, options.column ?? 1);
  }
  if (doc.mode !== "preview" && !options.quiet && home === shared.panel) doc.editor?.view.focus();
  return doc;
}

/** Keeps what was typed in `doc`'s editor, which is going away, to come back in the next one. */
function keepDraft(doc: FileView) {
  if (doc.dirty && doc.editor) drafts.set(doc.path, { text: doc.editor.text(), stamp: doc.stamp });
}

/** Marks `doc` as holding unsaved text or not, as its editor says when that changes. */
function dirtied(doc: FileView, dirty: boolean) {
  doc.dirty = dirty;
  if (!dirty) drafts.delete(doc.path);
  rowOf(doc.path)?.classList.toggle("unsaved", unsaved(doc.path));
  for (const open of opened) if (open.path === doc.path) open.tab.querySelector<HTMLElement>(".unsaved-dot")!.hidden = !unsaved(doc.path);
  drawHead(doc);
}

/** Reads a file for `mode` and shows it: an editor, a preview, a picture, or a note with its own app. */
async function load(doc: FileView, mode: Mode) {
  const turn = ++doc.turn;
  keepDraft(doc);
  doc.mode = mode;
  const work = (async () => {
    let file: OpenedFile | null;
    let before: string | null | undefined;
    if (mode === "diff") {
      const reply = await files("diff", { path: doc.path, from: null, base: "uncommitted" });
      file = reply.diff?.file ?? null;
      before = reply.diff?.before ?? null;
    } else file = (await files("read", { path: doc.path })).file ?? null;
    if (turn !== doc.turn) return;
    doc.stamp = file?.stamp ?? null;
    doc.writable = Boolean(file?.writable);
    const draft = drafts.get(doc.path);
    // Typing kept from before the file changed on disk is still offered, and the change said.
    if (draft && file && !same(draft.stamp, file.stamp)) doc.clash = "changed";
    doc.editor?.destroy();
    doc.editor = null;
    doc.dirty = false;
    if (mode === "preview" && file?.text !== undefined) return preview(doc, draft?.text ?? file.text);
    doc.previewed = undefined;
    doc.outline = [];
    if (file?.picture) return doc.doc.replaceChildren(el("div", { className: "picture" }, el("img", { src: file.picture, alt: nameOf(doc.path) })));
    if (!file || file.text === undefined) {
      const why = !file ? "This file is gone." : file.large ? "This file is too large to open here." : "This file is not text.";
      return doc.doc.replaceChildren(el("div", { className: "side-empty" }, el("p", { textContent: why }), file && button("primary", "Open in its app", "Open in its own app", () => shared.lent.outside(doc.path))));
    }
    const [{ makeEditor }, prose] = await Promise.all([import("./editor"), mode === "live" ? import("./live").then(({ live }) => live(parentOf(doc.path), linksOf(doc))) : undefined]);
    if (turn !== doc.turn) return;
    const holder = el("div", { className: "editor" });
    doc.doc.replaceChildren(holder);
    doc.editor = makeEditor(holder, {
      name: nameOf(doc.path),
      text: file.text,
      original: mode === "diff" ? (before ?? null) : undefined,
      writable: doc.writable,
      changed: (dirty) => dirtied(doc, dirty),
      save: () => saveFile(doc),
      prose,
    });
    // What was typed before the file last closed comes back, still unsaved.
    if (draft && draft.text !== file.text) doc.editor.view.dispatch({ changes: { from: 0, to: doc.editor.view.state.doc.length, insert: draft.text } });
  })().catch((error: Error) => doc.doc.replaceChildren(note(error.message)));
  doc.loading = work;
  await work;
  // Given the keys before it was read, it passes them on to what it shows now.
  if (document.activeElement === doc.doc) doc.face.focus();
  drawHead(doc);
  shared.changed(doc.home);
}

/**
 * The file an Obsidian link names, as Obsidian finds it: a path from the
 * followed folder or from the note's own, else a file of that name anywhere,
 * the one with the shortest path first. A name without a kind is a note.
 */
async function resolve(root: string, name: string, from: string) {
  const all = await names(root);
  const wanted = name.trim().replace(/^\/+/, "");
  const file = /\.\w+$/.test(wanted) ? wanted : `${wanted}.md`;
  const here = relative(from, root) ?? "";
  for (const path of [here ? `${here}/${file}` : file, file]) if (all.includes(path)) return `${root}/${path}`;
  const tail = `/${file.toLowerCase()}`;
  const found = all.filter((path) => `/${path.toLowerCase()}`.endsWith(tail)).sort((a, b) => a.length - b.length)[0];
  return found ? `${root}/${found}` : null;
}

/** Where the links in a Markdown file lead, and the pictures it shows. */
const linksOf = (doc: FileView): Links => ({
  open: (path, line) => openFile(doc.home, path, { line }),
  web: (address) => shared.lent.outside(address),
  picture: async (path) => (await files("read", { path }).catch(() => null))?.file?.picture ?? null,
  resolve: (name) => resolve(doc.home.context?.root ?? parentOf(doc.path), name, parentOf(doc.path)),
});

/** Draws a Markdown file as it reads, unless it already shows that text; `again` draws it anyway, as a new look asks. */
async function preview(doc: FileView, text: string, again = false) {
  if (!again && doc.previewed === text && doc.doc.querySelector(".preview")) return;
  const { render } = await import("../markdown/markdown");
  if (!opened.has(doc) || doc.mode !== "preview") return;
  const scroll = el("div", { className: "preview", tabIndex: -1 });
  const held = doc.doc.contains(document.activeElement);
  const top = doc.doc.querySelector(".preview")?.scrollTop ?? 0;
  doc.outline = render(scroll, text, parentOf(doc.path), linksOf(doc));
  doc.previewed = text;
  doc.doc.replaceChildren(scroll);
  scroll.scrollTop = top;
  if (held) scroll.focus({ preventScroll: true });
  // Live preview is a click away, so its editor loads now and opens at once.
  Promise.all([import("./editor"), import("./live")]).catch(() => {});
}

/** The views a file offers, by mode, with their names. */
function viewsOf(doc: FileView) {
  const views: [Mode, string][] = [];
  if (MARKDOWN.test(doc.path)) views.push(["preview", "Preview"], ["live", "Live preview"]);
  views.push(["file", "Source"]);
  if (kindOf(doc) || doc.mode === "diff") views.push(["diff", "Changes since the last commit"]);
  return views;
}

/**
 * The open file's controls, in its corner, and when it changed on disk, what
 * to do. As in Obsidian, a Markdown file has one button between reading and
 * editing, and the rest is under More; the tab already names the file.
 */
function drawHead(doc: FileView) {
  const { bar, banner } = doc;
  banner.hidden = !doc.clash;
  const reading = doc.mode === "preview";
  hold(
    bar,
    MARKDOWN.test(doc.path) && button("tool", icon(reading ? "edit" : "eye"), reading ? "Live preview" : "Preview", () => toggleReading(doc)),
    button("tool", icon("more"), "More", (event) => openMore(doc, event.currentTarget as HTMLElement)),
  );
  if (!doc.clash) return;
  banner.replaceChildren(
    el("span", { textContent: doc.clash === "conflict" ? "This file changed on disk after you opened it." : "This file changed on disk. What you typed is kept." }),
    button("", "Reload", "Take the file as it is on disk", () => reload(doc, true)),
    button("", "Save mine", "Save over the file on disk", () => saveFile(doc, true)),
  );
}

/** Reads a Markdown file, or edits it as it reads, as Obsidian's ⌘E switches. */
export function toggleReading(doc: FileView | undefined) {
  if (doc && MARKDOWN.test(doc.path)) switchMode(doc, doc.mode === "preview" ? "live" : "preview");
}

/** The file's views, its outline and its own app, under More. */
function openMore(doc: FileView, anchor: HTMLElement) {
  const views = viewsOf(doc);
  menu(anchor, [
    ...(views.length > 1 ? views.map(([mode, name]) => menuItem(name, () => doc.mode !== mode && switchMode(doc, mode), { on: doc.mode === mode })) : []),
    doc.mode === "preview" && doc.outline.length > 0 ? menuItem("Outline", () => setTimeout(() => openOutline(doc, anchor))) : null,
    menuItem("Open in its own app", () => shared.lent.outside(doc.path)),
  ]);
}

/** Scrolls a previewed file to one of its headings. */
const jumpTo = (doc: FileView, id: string) => doc.doc.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: "start", behavior: "smooth" });

function openOutline(doc: FileView, anchor: HTMLElement) {
  menu(anchor, doc.outline.map((heading) => {
    const item = menuItem(heading.text, () => jumpTo(doc, heading.id));
    item.style.paddingLeft = `${8 + (heading.level - 1) * 12}px`;
    return item;
  }));
}

/** What scrolls in `doc`'s tab: its editor, or its preview. */
const scrollerOf = (doc: FileView) => doc.editor?.view.scrollDOM ?? doc.doc.querySelector<HTMLElement>(".preview");

async function switchMode(doc: FileView, mode: Mode) {
  const was = doc.mode;
  const line = doc.editor ? doc.editor.view.state.doc.lineAt(doc.editor.view.state.selection.main.head).number : null;
  const scroller = scrollerOf(doc);
  const down = scroller ? scroller.scrollTop / Math.max(1, scroller.scrollHeight - scroller.clientHeight) : 0;
  // A comparison is with the file on disk, so what was typed is saved first.
  if (mode === "diff" && doc.dirty && !(await saveFile(doc))) return;
  if (mode === "preview" || mode === "live") keep("markdown-view", mode);
  await load(doc, mode);
  // An editor goes to the line the cursor was on; to or from a preview, the place is kept by how far down it was.
  if (line && doc.editor && was !== "preview") return doc.editor.goTo(line);
  const now = scrollerOf(doc);
  if (now) now.scrollTop = down * (now.scrollHeight - now.clientHeight);
}

/** Saves a file, after any save under way, unless it changed on disk since it was opened; `force` saves over that. */
export function saveFile(doc: FileView | undefined, force = false): Promise<boolean> {
  if (!doc?.editor || !doc.writable || doc.mode === "preview") return Promise.resolve(false);
  const saved = doc.saving.then(() => save(doc, force));
  doc.saving = saved;
  return saved;
}

async function save(doc: FileView, force: boolean) {
  if (!doc.editor || (!doc.dirty && !force)) return false;
  const text = doc.editor.text();
  try {
    const reply = await files("write", { path: doc.path, text, opened: doc.stamp, force });
    if (reply.conflict) {
      doc.clash = "conflict";
      drawHead(doc);
      return false;
    }
    doc.stamp = reply.file?.stamp ?? null;
    doc.clash = null;
    // What was typed while the save was on its way stays unsaved.
    if (doc.editor?.text() === text) doc.editor.saved();
    drawHead(doc);
    return true;
  } catch (error) {
    shared.lent.toast((error as Error).message);
    return false;
  }
}

/** Notices a change made on disk to the open file: an unchanged view takes it, one with typing in it says so. */
async function checkDoc(doc: FileView) {
  await doc.loading;
  const { path } = doc;
  const now = (await files("stat", { paths: [path] }).catch(() => null))?.stamps?.[0] ?? null;
  // One moved meanwhile is asked about at its new place at the next look.
  if (doc.home.front !== doc || doc.path !== path || same(now, doc.stamp)) return;
  if (unsaved(doc.path)) {
    if (doc.clash) return;
    doc.clash = "changed";
    drawHead(doc);
  } else if (now) await reload(doc, false);
}

/** Takes the file as it is on disk, keeping the reader's place; `discard` lets go of what was typed. */
async function reload(doc: FileView, discard: boolean) {
  if (discard) {
    drafts.delete(doc.path);
    doc.dirty = false;
  }
  doc.clash = null;
  if (doc.mode !== "file" || !doc.editor || discard) {
    const top = doc.doc.querySelector(".cm-scroller")?.scrollTop;
    await load(doc, doc.mode);
    const scroller = doc.doc.querySelector(".cm-scroller");
    if (scroller && top !== undefined) scroller.scrollTop = top;
    return;
  }
  const file = (await files("read", { path: doc.path }).catch(() => null))?.file;
  // Typing begun meanwhile is kept; the next look says the file changed.
  if (file?.text === undefined || !opened.has(doc) || doc.dirty || !doc.editor) return;
  doc.stamp = file.stamp;
  doc.editor.replace(file.text);
  drawHead(doc);
}

/** Follows a file, or the files of a folder, moved from `from` to `to`: each open one keeps its tab, with what was typed in it. */
export function filesMoved(from: string, to: string) {
  const moved = (path: string) => (inside(path, from) ? to + path.slice(from.length) : path);
  for (const [path, draft] of [...drafts]) if (inside(path, from)) (drafts.delete(path), drafts.set(moved(path), draft));
  for (const doc of opened) {
    if (!inside(doc.path, from)) continue;
    const was = doc.path;
    doc.path = moved(was);
    const name = nameOf(doc.path);
    doc.title.textContent = name;
    doc.tab.title = shortPath(doc.path);
    doc.tab.querySelector(".kind")!.replaceChildren(fileIcon(name));
    // Another ending is another language, and another folder leads a note's links elsewhere.
    const ending = (path: string) => /\.[^./]*$/.exec(path)?.[0].toLowerCase();
    const drawn = doc.mode === "preview" || doc.mode === "live";
    const mode = drawn && !MARKDOWN.test(name) ? "file" : doc.mode;
    if (!doc.loading) doc.mode = mode;
    else if (ending(was) !== ending(name) || (drawn && parentOf(was) !== parentOf(doc.path))) {
      doc.previewed = undefined;
      load(doc, mode);
    }
    shared.changed(doc.home);
  }
}

/** Closes the tabs, in every panel, of the file at `path` or the files under it, which are gone. */
export function filesGone(path: string) {
  for (const doc of [...opened]) if (inside(doc.path, path)) shared.close(doc);
}

/** The changes say which files can be compared, on each one's bar. */
export function filesChanged(panel: Panel) {
  for (const doc of filesIn(panel)) drawHead(doc);
}

// A preview draws in the theme's colours, its diagrams too, so a new look draws it again where it was.
watch(() => {
  for (const doc of opened) if (doc.mode === "preview" && doc.previewed !== undefined) preview(doc, doc.previewed, true);
});
