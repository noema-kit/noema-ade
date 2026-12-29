// A file as a tab of a panel: to read, edit, preview as Markdown or edit it
// as it reads, or compare with its last commit; a PDF, a picture, sound, film
// or a table shows in a viewer of its own. Its views are switched as in
// Obsidian, from controls in its corner that show only under the pointer.

import { button, el, hold, keep, kept } from "../shared/dom";
import type { Editor } from "./editor";
import type { Links } from "../markdown/markdown";
import { goTo, placeIn, steady, topOf, toTop } from "../markdown/place";
import { files, icon, makeView, type Mode, note, type Panel, same, shared, type View } from "./panel";
import { fileIcon } from "../shared/file-icons";
import { menu, menuGroups, menuItem } from "../shared/menu";
import { inside, nameOf, parentOf, relative, shortPath } from "../shared/path";
import { watch } from "../settings/theme";
import type { OpenedFile, Stamp } from "../shared/types";
import { placesMoved } from "../viewers/places";
import { type Heading, outlineMenu, type Viewer } from "../viewers/viewer";
import { names, reveal, rowOf } from "./tree";

/** A file open in a tab. */
export interface FileView extends View {
  path: string;
  mode: Mode;
  bar: HTMLElement; // Its controls, in its corner: its viewer's own, then those of every file.
  banner: HTMLElement; // What to do once it changed on disk under what was typed.
  doc: HTMLElement; // The file itself.
  editor: Editor | null;
  viewer: Viewer | null; // What shows it, where that is neither an editor nor a preview.
  stamp: Stamp | null;
  writable: boolean;
  /** Whether the editor holds text not saved. */
  dirty: boolean;
  /** Set when the file changed on disk while it had unsaved changes, or a save found it changed. */
  clash: "changed" | "conflict" | null;
  /** The text a preview last drew, so it is drawn again only when that changes. */
  previewed?: string;
  outline: Heading[];
  /** The files a note shows within it, each as it was, and who to tell once it changes. */
  embeds: { path: string; stamp: Stamp | null; changed: () => void }[];
  turn: number; // Counts the loads asked for, so only the latest shows.
  over: () => void; // Ends the wait of the load under way, as the next takes its place or the tab closes.
  loading?: Promise<unknown>;
  busy: boolean; // Whether it is still being read.
  at?: number; // The line, or a PDF's page, to open it at.
  saving: Promise<unknown>; // Saves go one after another.
}

const DEEPEST = 4; // How many notes deep a note shows others.
const MARKDOWN = /\.(md|markdown|mdx)$/i;
const TABLE = /\.(csv|tsv)$/i;
/** Text that is drawn as well: a table, or a picture. */
const DRAWN = /\.(csv|tsv|svg)$/i;
/** How a file opens: a note drawn to read, or drawn as it reads and editable, as last chosen; other text that is drawn, so; and the rest as it is. */
const opensAs = (path: string): Mode => (MARKDOWN.test(path) ? (kept("markdown-view") === "live" ? "live" : "preview") : DRAWN.test(path) ? "preview" : "file");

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
  Object.assign(doc, { path, mode, editor: null, viewer: null, stamp: null, writable: false, dirty: false, clash: null, outline: [], embeds: [], turn: 0, over() {}, busy: false, saving: Promise.resolve() });
  doc.bar = el("div", { className: "file-tools" }, el("span"), el("span"));
  doc.banner = el("div", { className: "file-banner", hidden: true });
  doc.banner.setAttribute("role", "status");
  doc.doc = el("div", { className: "doc", tabIndex: -1 });
  doc.node.append(doc.bar, doc.banner, doc.doc);
  // Its controls let go of what they lie over while it scrolls, until the pointer moves. A page that moves under a still one tells of no movement.
  doc.doc.addEventListener("scroll", () => doc.node.classList.add("scrolled"), { capture: true, passive: true });
  doc.node.addEventListener("pointermove", (event) => (event.movementX || event.movementY) && doc.node.classList.remove("scrolled"));
  doc.face = {
    // Without an editor its page takes the keys, which would otherwise stay in the pane left.
    focus: () => (doc.viewer?.focus ? doc.viewer.focus() : (doc.editor?.view ?? doc.doc.querySelector<HTMLElement>(".preview, .picture") ?? doc.doc).focus()),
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
      doc.over();
      doc.editor?.destroy();
      doc.viewer?.close();
      opened.delete(doc);
    },
  };
  // One kept from the last run is read when first looked at. A look waits for none to be read, which may take long, as all else in the panel waits for the look.
  doc.refresh = () => (doc.loading ? checkDoc(doc) : void load(doc, doc.mode));
  doc.shows = (place) => place === doc.path;
  doc.kept = () => ({ kind: "file", path: doc.path, mode: doc.mode });
  opened.add(doc);
  return doc;
}

/** Opens a file as a list does, with its panel brought into sight. */
export const showFile = (...file: Parameters<typeof openFile>) => (shared.reveal(), openFile(...file));

/**
 * Opens the file at `path` in a tab of `home`, as itself, a preview or a
 * comparison, and gives an editor or a viewer that takes them the keys unless
 * told to keep `quiet`. It goes to a line if given, which is a PDF's page, or
 * to a note's heading.
 */
export async function openFile(home: Panel, path: string, options: { line?: number | null; column?: number | null; heading?: string | null; mode?: Mode; quiet?: boolean } = {}) {
  const { line, heading } = options;
  let doc = filesIn(home).find((open) => open.path === path);
  const asked = options.mode ?? doc?.mode ?? opensAs(path);
  // A line of a note, or of a drawing, is one of its source.
  const wanted = asked === "preview" && line && !TABLE.test(path) ? "file" : asked;
  const fresh = !doc?.loading;
  doc ??= makeFile(home, path, wanted);
  if (fresh && line) doc.at = line;
  shared.front(doc);
  if (home === shared.panel) reveal(path);
  if (doc.mode !== wanted || !doc.loading) await load(doc, wanted);
  else await doc.loading;
  if (line) doc.editor?.goTo(line, options.column ?? 1);
  if (line && !fresh) doc.viewer?.goTo?.(line);
  if (heading) await goToHeading(doc, heading);
  if (!options.quiet && home === shared.panel) (doc.viewer ?? (doc.mode === "preview" ? null : doc.editor?.view))?.focus?.();
  return doc;
}

/** Goes to the heading a link names, as it is drawn or as it is written. */
async function goToHeading(doc: FileView, heading: string) {
  const { anchor } = await import("../markdown/markdown");
  const named = anchor(heading);
  if (doc.mode === "preview") {
    const place = placeIn(doc.doc.querySelector(".markdown"), named);
    return place && goTo(place);
  }
  const line = doc.editor?.text().split("\n").findIndex((line) => /^#{1,6}\s/.test(line) && anchor(line.replace(/^#+/, "")) === named);
  if (line !== undefined && line >= 0) doc.editor?.goTo(line + 1);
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

/** Reads a file for `mode` and shows it: an editor, a preview, the viewer of its kind, or a note with its own app. */
async function load(doc: FileView, mode: Mode) {
  const turn = ++doc.turn;
  doc.over();
  const over = new Promise<void>((done) => (doc.over = done));
  doc.busy = true;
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
    const text = file?.text === undefined ? undefined : (draft?.text ?? file.text);
    if (mode === "preview" && MARKDOWN.test(doc.path) && text !== undefined) return preview(doc, text);
    doc.previewed = undefined;
    doc.outline = [];
    doc.embeds = [];
    const viewer = file && (await viewerOf(doc, file, text));
    if (turn !== doc.turn) return viewer?.close();
    if (viewer) return show(doc, viewer, turn, over);
    if (!file || file.text === undefined || file.large) return away(doc, !file ? "This file is gone." : file.large ? "This file is too large to open here." : "This file is not text.");
    const [{ makeEditor }, prose] = await Promise.all([import("./editor"), mode === "live" ? import("./live").then(({ live }) => live(parentOf(doc.path), linksOf(doc))) : undefined]);
    if (turn !== doc.turn) return;
    const holder = el("div", { className: "editor" });
    letGo(doc);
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
  })().catch((error: Error) => turn === doc.turn && (letGo(doc), doc.doc.replaceChildren(note(error.message))));
  doc.loading = work;
  await work;
  if (turn !== doc.turn) return;
  doc.busy = false;
  doc.at = undefined;
  // Given the keys before it was read, it passes them on to what it shows now.
  if (document.activeElement === doc.doc) doc.face.focus();
  drawHead(doc);
  shared.changed(doc.home);
}

/** Says why a file does not show, and offers its own app where there is a file. */
function away(doc: FileView, why: string) {
  letGo(doc);
  doc.doc.replaceChildren(el("div", { className: "side-empty" }, el("p", { textContent: why }), doc.stamp && button("primary", "Open in its app", "Open in its own app", () => shared.lent.outside(doc.path))));
}

/** The viewer that shows `file`, or `text` as it is drawn, or null where an editor does. */
async function viewerOf(doc: FileView, file: OpenedFile, text?: string): Promise<Viewer | null> {
  // A drawing or a table is text too, and shows as that in every other mode.
  if (text !== undefined && doc.mode !== "preview") return null;
  const source = {
    path: () => doc.path,
    address: file.address ? shared.lent.source(file.address) : "",
    size: file.stamp?.size ?? 0,
    at: doc.at,
    was: doc.viewer?.line?.(),
    web: (address: string) => void shared.lent.outside(address),
    copy: (text: string) => void navigator.clipboard?.writeText(text).then(() => shared.lent.toast("Copied"), () => shared.lent.toast("Could not copy")),
  };
  if (file.shows === "pdf") return (await import("../viewers/pdf")).pdf(source);
  if (file.shows) return (await import("../viewers/media")).media(source, file.shows, text);
  return text !== undefined && TABLE.test(doc.path) ? (await import("../viewers/table")).table(source, text) : null;
}

/**
 * Shows `viewer` in `doc`'s tab. In place of another, as of a PDF that was
 * built again, it is laid out unseen over that one until it has drawn; one
 * that cannot be read yet, as while it is written, leaves what shows.
 */
async function show(doc: FileView, viewer: Viewer, turn: number, over: Promise<void>) {
  const before = doc.viewer;
  const bring = () => {
    letGo(doc);
    doc.viewer = viewer;
    doc.bar.firstElementChild!.replaceChildren(viewer.tools ?? "");
    for (const child of [...doc.doc.children]) if (child !== viewer.node) child.remove();
    viewer.node.classList.remove("coming");
  };
  viewer.node.classList.toggle("coming", Boolean(before));
  doc.doc.append(viewer.node);
  if (!before) bring();
  const failed = await Promise.race([over, viewer.ready.then(() => before && viewer.drawn)]).then(() => null, (why: Error) => why);
  if (turn === doc.turn && !failed) return before && bring();
  if (turn === doc.turn && !before) return away(doc, failed!.message);
  if (doc.viewer === viewer) return; // The load that came between takes its place.
  viewer.close();
  viewer.node.remove();
}

/** Lets go of the viewer in `doc`'s tab, as something else shows there. */
function letGo(doc: FileView) {
  doc.viewer?.close();
  doc.viewer = null;
  doc.bar.firstElementChild!.replaceChildren();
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

/**
 * Where the links in the note at `path` lead, and the files it shows: the note
 * in `doc`'s tab, or one shown within it. `through` are the notes, or parts of
 * them, that one is shown in, itself the last.
 */
const linksOf = (doc: FileView, path = doc.path, through = [`${path}#`]): Links => ({
  note: through.join("\n"),
  open: (path, line, heading) => openFile(doc.home, path, { line, heading }),
  web: (address) => shared.lent.outside(address),
  file: async (path, changed) => {
    const file = (await files("read", { path }).catch(() => null))?.file;
    doc.embeds.push({ path, stamp: file?.stamp ?? null, changed });
    return file?.stamp ? { shows: file.shows, text: file.text, address: file.address ? shared.lent.source(file.address) : "", size: file.stamp.size } : null;
  },
  resolve: async (name) => (name ? resolve(doc.home.context?.root ?? parentOf(doc.path), name, parentOf(path)) : path),
  within: (path, part) => (through.length > DEEPEST || through.includes(`${path}#${part}`) ? null : linksOf(doc, path, [...through, `${path}#${part}`])),
});

/** Draws a Markdown file as it reads, unless it already shows that text; `again` draws it anyway, as a new look asks. */
async function preview(doc: FileView, text: string, again = false) {
  if (!again && doc.previewed === text && doc.doc.querySelector(".preview")) return;
  const { render } = await import("../markdown/markdown");
  if (!opened.has(doc) || doc.mode !== "preview") return;
  const scroll = el("div", { className: "preview", tabIndex: -1 });
  const held = doc.doc.contains(document.activeElement);
  const top = doc.doc.querySelector(".preview")?.scrollTop ?? 0;
  doc.embeds = [];
  doc.outline = render(scroll, text, parentOf(doc.path), linksOf(doc)).map(({ id, text, level }) => ({ text, level, go: () => goTo(placeIn(scroll.firstElementChild, id)!, true) }));
  steady(scroll);
  doc.previewed = text;
  letGo(doc);
  doc.doc.replaceChildren(scroll);
  scroll.scrollTop = top;
  if (held) scroll.focus({ preventScroll: true });
  // Live preview is a click away, so its editor loads now and opens at once.
  Promise.all([import("./editor"), import("./live")]).catch(() => {});
}

/** The views a file offers, by mode, with their names. What is not text has only its viewer. */
function viewsOf(doc: FileView) {
  const drawn = MARKDOWN.test(doc.path) || DRAWN.test(doc.path);
  if (doc.viewer && !drawn) return [];
  const views: [Mode, string][] = [];
  if (drawn) views.push(["preview", TABLE.test(doc.path) ? "Table" : "Preview"]);
  if (MARKDOWN.test(doc.path)) views.push(["live", "Live preview"]);
  views.push(["file", "Source"]);
  if (kindOf(doc) || doc.mode === "diff") views.push(["diff", "Changes since the last commit"]);
  return views;
}

/** What the button between reading and writing a file goes to, with its sign and name, or null for a file with one view. */
function otherView(doc: FileView): [Mode, string, string] | null {
  const reading = doc.mode === "preview";
  if (MARKDOWN.test(doc.path)) return reading ? ["live", "edit", "Live preview"] : ["preview", "eye", "Preview"];
  if (DRAWN.test(doc.path)) return reading ? ["file", "code", "Source"] : ["preview", "eye", TABLE.test(doc.path) ? "Table" : "Preview"];
  return null;
}

/**
 * The open file's controls, in its corner, and when it changed on disk, what
 * to do. As in Obsidian, a Markdown file has one button between reading and
 * editing, and the rest is under More; the tab already names the file. A
 * viewer's own controls come before them, and stay as they are, as one may
 * have the keys.
 */
function drawHead(doc: FileView) {
  const { bar, banner } = doc;
  banner.hidden = !doc.clash;
  const other = otherView(doc);
  hold(
    bar.lastElementChild!,
    other && button("tool", icon(other[1]), other[2], () => toggleReading(doc)),
    button("tool", icon("more"), "More", (event) => openMore(doc, event.currentTarget as HTMLElement)),
  );
  if (!doc.clash) return;
  banner.replaceChildren(
    el("span", { textContent: doc.clash === "conflict" ? "This file changed on disk after you opened it." : "This file changed on disk. What you typed is kept." }),
    button("", "Reload", "Take the file as it is on disk", () => reload(doc, true)),
    button("", "Save mine", "Save over the file on disk", () => saveFile(doc, true)),
  );
}

/** Reads a Markdown file, or edits it as it reads, as Obsidian's ⌘E switches; other text that is drawn turns to its source and back. */
export function toggleReading(doc: FileView | undefined) {
  const other = doc && otherView(doc);
  if (other) switchMode(doc, other[0]);
}

/** The file's views, its viewer's choices, its outline and its own app, under More. */
function openMore(doc: FileView, anchor: HTMLElement) {
  const views = viewsOf(doc);
  menu(anchor, menuGroups(
    views.length > 1 ? views.map(([mode, name]) => menuItem(name, () => doc.mode !== mode && switchMode(doc, mode), { on: doc.mode === mode })) : [],
    doc.viewer?.choices?.() ?? [],
    [
      doc.outline.length > 0 && menuItem("Outline", () => setTimeout(() => outlineMenu(anchor, doc.outline))),
      menuItem("Open in its own app", () => shared.lent.outside(doc.path)),
    ],
  ));
}

async function switchMode(doc: FileView, mode: Mode) {
  const line = doc.editor ? doc.editor.view.state.doc.lineAt(doc.editor.view.state.selection.main.head).number : (doc.viewer?.line?.() ?? null);
  const page = doc.doc.querySelector<HTMLElement>(".preview");
  const top = page ? topOf(page) : doc.editor?.top();
  // A comparison is with the file on disk, so what was typed is saved first.
  if (mode === "diff" && doc.dirty && !(await saveFile(doc))) return;
  if (MARKDOWN.test(doc.path) && (mode === "preview" || mode === "live")) keep("markdown-view", mode);
  if (line) doc.at = line;
  await load(doc, mode);
  // An editor goes to the line the cursor was on, or that a table was at; to or from a preview, what was at the top of the view stays there.
  const now = doc.doc.querySelector<HTMLElement>(".preview");
  if (line && doc.editor) doc.editor.goTo(line);
  else if (top && now) toTop(now, top);
  else if (top) doc.editor?.toTop(top);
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

/** Notices a change made on disk to the open file: an unchanged view takes it, one with typing in it says so. The files a note shows within it are looked at too. */
async function checkDoc(doc: FileView) {
  if (doc.busy) return;
  const { path, embeds } = doc;
  const [now = null, ...others] = (await files("stat", { paths: [path, ...embeds.map((embed) => embed.path)] }).catch(() => null))?.stamps ?? [];
  // One moved or read again meanwhile is asked about at the next look.
  if (doc.home.front !== doc || doc.path !== path || doc.busy) return;
  if (same(now, doc.stamp)) {
    const changed = others.map((stamp, at) => !same(stamp, embeds[at].stamp) && embeds[at]).filter((embed) => !!embed);
    // Each is noted again as it is read again, in the list of what shows now.
    doc.embeds = doc.embeds.filter((embed) => !changed.includes(embed));
    for (const embed of changed) embed.changed();
    return;
  }
  if (unsaved(doc.path)) {
    if (doc.clash) return;
    doc.clash = "changed";
    drawHead(doc);
  } else if (now) reload(doc, false);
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
  placesMoved(from, to);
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
    // Another ending is another language, another folder leads a note's links elsewhere, and a viewer loads its file by where it is.
    const ending = (path: string) => /\.[^./]*$/.exec(path)?.[0].toLowerCase();
    const drawn = doc.mode === "preview" || doc.mode === "live";
    const mode = drawn && !MARKDOWN.test(name) && !(doc.mode === "preview" && DRAWN.test(name)) ? "file" : doc.mode;
    if (!doc.loading) doc.mode = mode;
    else if (ending(was) !== ending(name) || doc.viewer || (drawn && parentOf(was) !== parentOf(doc.path))) {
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
