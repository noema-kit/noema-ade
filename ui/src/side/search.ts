// The Search list, the one search of the window: what is typed finds
// sessions, by title, folder, agent or what was said in them; the files of
// the folder in front, by name; and the text in those files, in either case.
// Each is a group that folds, and a row opens what it names.

import { $, el } from "../shared/dom";
import type { Match } from "../shared/types";
import { showFile } from "./file";
import { files, groupHead, note, type Panel, rootOf, shared } from "./panel";
import { foundRow, namesFound } from "./tree";

const WAIT = 200; // Milliseconds a search waits for typing to pause.
const NAMES = 20; // The most files listed by name.
const state = {
  root: "", // The folder what shows was found in.
  text: "",
  names: [] as string[],
  matches: [] as Match[],
  more: false, // Whether more places hold the text than are listed.
  asked: 0, // Counts the searches asked for, so only the latest shows.
  folded: new Set<string>(), // Groups folded away.
};

/** `text` with `query` marked where it occurs, in either case. */
function marked(text: string, query: string) {
  const span = el("span", { className: "found-text" });
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) span.textContent = text;
  else span.append(text.slice(0, at), el("mark", { textContent: text.slice(at, at + query.length) }), text.slice(at + query.length));
  return span;
}

/** Searches for what the field holds, once typing pauses: the sessions at once, the folder of `panel` as the core answers. */
async function search(panel: Panel) {
  const turn = ++state.asked;
  const root = rootOf(panel);
  const text = $("search-text").value.trim();
  Object.assign(state, { root, text, names: [], matches: [], more: false });
  draw();
  if (!root || text.length < 2) return;
  await new Promise((wait) => setTimeout(wait, WAIT));
  if (turn !== state.asked) return;
  const [names, reply] = await Promise.all([namesFound(text), files("grep", { folder: root, text }).catch(() => null)]);
  if (turn !== state.asked) return;
  Object.assign(state, { names: names.slice(0, NAMES), matches: reply?.matches ?? [], more: Boolean(reply?.more) });
  draw();
}

/** Draws what was found, a group for each kind that found something. */
function draw() {
  const { root, text } = state;
  const list = $("search-found");
  if (text.length < 2) return list.replaceChildren();
  const sessions = shared.lent.sessions.found(text, () => text === state.text && draw());
  const names = state.names.map((name) => {
    const row = foundRow(name, "found-name");
    row.addEventListener("click", () => showFile(shared.panel, `${root}/${name}`));
    return row;
  });
  const lines: HTMLElement[] = [];
  let last = "";
  for (const match of state.matches) {
    if (match.path !== last) lines.push(foundRow((last = match.path), "found-file"));
    const line = el("li", { className: "side-row found-line", tabIndex: -1 }, el("span", { className: "number", textContent: String(match.line) }), marked(match.text, text));
    line.addEventListener("click", () => showFile(shared.panel, `${root}/${match.path}`, { line: match.line }));
    lines.push(line);
  }
  if (state.more) lines.push(note("More not shown"));
  const groups = ([["Sessions", sessions], ["Files", names], ["Text", lines]] as const).filter(([, rows]) => rows.length);
  if (!groups.length) return list.replaceChildren(el("ul", { className: "side-list" }, note("No matches")));
  list.replaceChildren(
    ...groups.flatMap(([title, rows]) => {
      const shut = state.folded.has(title);
      const toggle = () => (state.folded.delete(title) || state.folded.add(title), draw());
      return [groupHead(title, null, shut, toggle), el("ul", { className: "side-list", hidden: shut }, ...rows)];
    }),
  );
}

/** Draws the list for `panel`: what was found stays, unless it was found in another folder. */
export function drawSearch(panel: Panel) {
  if (rootOf(panel) !== state.root) search(panel);
}

/** Puts the keys in the field. */
export function seekText() {
  $("search-text").focus();
  $("search-text").select();
}

const rows = () => $("search-found").querySelectorAll<HTMLElement>(".node.leaf, .found-name, .found-line");
$("search-text").addEventListener("focus", () => shared.lent.sessions.begin());
$("search-text").addEventListener("input", () => search(shared.panel));
$("search-text").addEventListener("keydown", (event) => {
  if (event.key === "Enter") rows()[0]?.click();
  else if (event.key === "ArrowDown") rows()[0]?.focus();
  else return;
  event.preventDefault();
});
