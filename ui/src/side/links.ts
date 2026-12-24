// The Folders list's Links tab, about the file in front: the sessions whose
// agents wrote it, from their agents' records.

import { $, el, keep, kept } from "../shared/dom";
import { nameOf } from "../shared/path";
import type { SessionKey } from "../shared/types";
import { empty, fileIcon, files, groupHead, icon, type Panel, shared } from "./panel";

type Writer = SessionKey & { title: string };

/** The groups folded away. */
const folded = new Set<string>(JSON.parse(kept("link-groups") ?? "[]"));
const state = {
  key: "", // What was read: the file, and the folder's changes, which a write shows in.
  path: null as string | null,
  writers: [] as Writer[],
  asked: 0, // Counts the looks asked for, so only the latest is drawn.
};

/** Reads what is known of the file `path` in front of `panel`, unless it was read for `key` already. */
export async function refreshLinks(panel: Panel, path: string | null, key: string) {
  const root = panel.root;
  if (!root || key === state.key) return;
  const turn = ++state.asked;
  state.key = key;
  const writers = path ? await writersOf(root, path) : [];
  if (turn !== state.asked) return;
  Object.assign(state, { path, writers });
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

/** A session that wrote the file, which opens it. */
function writerRow(session: Writer) {
  const made = el("li", { className: "side-row", title: session.title, tabIndex: -1 }, icon("chat"), el("span", { className: "name", textContent: session.title }));
  made.addEventListener("click", () => shared.lent.openSession(session));
  return made;
}

/** Draws the tab for the file in front of `panel`. */
export function drawLinks(panel: Panel) {
  const head = $("links-file");
  const { path, writers } = state;
  head.replaceChildren(...(path ? [fileIcon(path), el("span", { className: "name", textContent: nameOf(path) })] : []));
  head.title = path ?? "";
  const shut = folded.has("written");
  const toggle = () => {
    if (!folded.delete("written")) folded.add("written");
    keep("link-groups", JSON.stringify([...folded]));
    drawLinks(panel);
  };
  const shown = writers.length ? [groupHead("Written by", writers.length, shut, toggle), el("ul", { className: "side-list", hidden: shut }, ...writers.map(writerRow))] : [];
  if (!shown.length) shown.push(el("ul", { className: "side-list" }, path ? empty("No links", "No session wrote it.") : empty("No file open", "Open a file to see what wrote it.")));
  $("folder-linked").replaceChildren(...shown);
}
