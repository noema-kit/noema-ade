// The Folders list's Links tab, Obsidian's Backlinks and Outgoing links as
// one list about the file in front: the notes that link to it, each place
// with the link marked; the files it links to, faint where none is yet; and
// the sessions whose agents wrote it. The core finds the links, resolving each as the Markdown view
// follows it, and the sessions from their agents' records.

import { $, el, keep, kept } from "../shared/dom";
import { nameOf, parentOf } from "../shared/path";
import type { Mention, NoteLinks, Outgoing, SessionKey } from "../shared/types";
import { openFile } from "./file";
import { empty, fileIcon, files, groupHead, icon, type Panel, shared } from "./panel";

type Writer = SessionKey & { title: string };

/** The groups folded away. */
const folded = new Set<string>(JSON.parse(kept("link-groups") ?? "[]"));
const state = {
  key: "", // What was read: the file, and the folder's changes, which a write to a note shows in.
  path: null as string | null,
  links: null as NoteLinks | null,
  writers: [] as Writer[],
  asked: 0, // Counts the looks asked for, so only the latest is drawn.
};

/** Reads the links of the file `path` in front of `panel`, unless they were read for `key` already. */
export async function refreshLinks(panel: Panel, path: string | null, key: string) {
  const root = panel.root;
  if (!root || key === state.key) return;
  const turn = ++state.asked;
  state.key = key;
  const [links, writers] = await Promise.all([path ? files("links", { folder: root, path }).then((reply) => reply.links ?? null, () => null) : null, path ? writersOf(root, path) : []]);
  if (turn !== state.asked) return;
  Object.assign(state, { path, links, writers });
  drawLinks(panel);
}

/** The sessions whose agents wrote `path`, of the latest that worked in `root`, as their records tell. */
async function writersOf(root: string, path: string) {
  const wrote = await Promise.all((await shared.lent.sessionsAt(root)).map(async (session) => {
    const changes = (await files("changes", { folder: root, session: { agent: session.agent, id: session.id } }).catch(() => null))?.changes;
    return changes?.written?.some((written) => `${changes.root}/${written}` === path) ? session : null;
  }));
  return wrote.filter((session) => session !== null);
}

/** A note's row: its sign, name and folder, and how many places it has, which opens it. */
function noteRow(panel: Panel, path: string, count = 1, line: number | null = null) {
  const made = el("li", { className: "side-row", title: path, tabIndex: -1 },
    fileIcon(path),
    el("span", { className: "name", textContent: nameOf(path).replace(/\.(md|markdown)$/i, "") }),
    el("span", { className: "folder", textContent: path.includes("/") ? parentOf(path) : "" }),
    count > 1 ? el("span", { className: "count", textContent: String(count) }) : "",
  );
  made.addEventListener("click", () => openFile(panel, `${panel.root}/${path}`, { line }));
  return made;
}

/** A place in a note: the line, what was found marked, which opens the note there. */
function placeRow(panel: Panel, mention: Mention) {
  const { text, from, to } = mention;
  const made = el("li", { className: "side-row link-place", title: `${nameOf(mention.path)}:${mention.line}`, tabIndex: -1 },
    el("span", { className: "found-text" }, text.slice(0, from), el("mark", { textContent: text.slice(from, to) }), text.slice(to)),
  );
  made.addEventListener("click", () => openFile(panel, `${panel.root}/${mention.path}`, { line: mention.line }));
  return made;
}

/** Places grouped by note, each note's places under it. */
function byNote(panel: Panel, mentions: Mention[]) {
  const notes = new Map<string, Mention[]>();
  for (const mention of mentions) notes.set(mention.path, [...(notes.get(mention.path) ?? []), mention]);
  return [...notes].flatMap(([path, places]) => [noteRow(panel, path, places.length, places[0].line), ...places.map((place) => placeRow(panel, place))]);
}

/** A link the note makes: to its file, at a heading if it names one, or faint where no file is yet. */
function linkRow(panel: Panel, link: Outgoing) {
  if (link.path) {
    const made = noteRow(panel, link.path, link.count);
    if (link.heading) made.querySelector(".folder")!.textContent = `#${link.heading}`;
    return made;
  }
  return el("li", { className: "side-row unresolved", title: `No ${link.target} yet`, tabIndex: -1 }, fileIcon(link.target), el("span", { className: "name", textContent: link.target }));
}

/** A session that wrote the file, which opens it. */
function writerRow(session: Writer) {
  const made = el("li", { className: "side-row", title: session.title, tabIndex: -1 }, icon("chat"), el("span", { className: "name", textContent: session.title }));
  made.addEventListener("click", () => shared.lent.openSession(session));
  return made;
}

/** Draws the tab for the file in front of `panel`. */
export function drawLinks(panel: Panel) {
  const head = $("links-file");
  const { path, links, writers } = state;
  head.replaceChildren(...(path ? [fileIcon(path), el("span", { className: "name", textContent: nameOf(path) })] : []));
  head.title = path ?? "";
  const groups: [string, string, HTMLElement[], number][] = [
    ["from", "Linked from", byNote(panel, links?.backlinks ?? []), links?.backlinks.length ?? 0],
    ["to", "Links to", (links?.outgoing ?? []).map((link) => linkRow(panel, link)), links?.outgoing.length ?? 0],
    ["written", "Written by", writers.map(writerRow), writers.length],
  ];
  const shown = groups.filter(([, , rows]) => rows.length).flatMap(([name, title, rows, count]) => {
    const shut = folded.has(name);
    const toggle = () => {
      if (!folded.delete(name)) folded.add(name);
      keep("link-groups", JSON.stringify([...folded]));
      drawLinks(panel);
    };
    return [groupHead(title, count, shut, toggle), el("ul", { className: "side-list", hidden: shut }, ...rows)];
  });
  if (!shown.length) shown.push(el("ul", { className: "side-list" }, path ? empty("No links", "Nothing links here, and it links nowhere.") : empty("No file open", "Open a note to see what links to it.")));
  $("folder-linked").replaceChildren(...shown);
}
