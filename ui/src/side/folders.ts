// The list's parts in the Folders view, under the folder's tree: the files
// that changed in the folder, the sessions whose agents wrote the file in
// front, and the files that link to it. A part with nothing to list is left
// out.

import { $, el, keep, kept } from "../shared/dom";
import { nameOf } from "../shared/path";
import type { Match, SessionKey } from "../shared/types";
import { type FileView, openFile } from "./file";
import { describe, fileIcon, files, icon, rowKeys, shared } from "./panel";

const LINKS_MOST = 40; // The most files the links list.
const folded = new Set<string>(JSON.parse(kept("folder-parts") ?? "[]")); // The parts folded away.
let links = { path: "", found: [] as Match[] }; // The places that link to the file in front.
let asked = 0; // Counts the searches for links, so only the latest shows.
let writers = { path: "", found: [] as (SessionKey & { title: string })[] }; // The sessions whose agents wrote the file in front.

const partOf = (name: string) => $("folder-bar").querySelector<HTMLElement>(`[data-part="${name}"]`)!;

/** Fills a part with `rows`, and leaves it out with none. */
function fill(name: string, rows: HTMLElement[]) {
  const part = partOf(name);
  const shut = folded.has(name);
  part.hidden = !rows.length;
  part.querySelector("ul")!.replaceChildren(...rows);
  part.querySelector("ul")!.hidden = shut;
  part.querySelector("h3")!.classList.toggle("folded", shut);
  part.querySelector(".fold")!.setAttribute("aria-expanded", String(!shut));
}

const row = (title: string, ...children: (Node | string)[]) => el("li", { className: "side-row", title, tabIndex: -1 }, ...children);

/** What links to a file: its name written in another, or for a note its name without the ending, as a wiki link has it. */
async function findLinks(root: string, doc: FileView | null) {
  const path = doc?.path ?? "";
  if (path === links.path) return;
  links = { path, found: [] };
  const name = nameOf(path);
  const stem = name.replace(/\.(md|markdown)$/i, "");
  if (!doc || stem.length < 3) return;
  const turn = ++asked;
  const reply = await files("grep", { folder: root, text: stem }).catch(() => null);
  if (turn !== asked || links.path !== path) return;
  const seen = new Set<string>();
  const linking = (text: string) => text.includes(name) || (stem !== name && (text.includes(`[[${stem}`) || text.includes(`${stem})`)));
  links.found = (reply?.matches ?? []).filter((match) => `${root}/${match.path}` !== path && linking(match.text) && !seen.has(match.path) && seen.add(match.path)).slice(0, LINKS_MOST);
  drawBar();
}

/**
 * The sessions whose agents wrote a file, of the latest that worked in the
 * folder: the core tells what each one wrote, from its record.
 */
async function findWriters(root: string, doc: FileView | null) {
  const path = doc?.path ?? "";
  if (path === writers.path) return;
  writers = { path, found: [] };
  if (!doc) return;
  const wrote = await Promise.all((await shared.lent.sessionsAt(root)).map(async (session) => {
    const changes = (await files("changes", { folder: root, session: { agent: session.agent, id: session.id } }).catch(() => null))?.changes;
    return changes?.written?.some((written) => `${changes.root}/${written}` === path) ? session : null;
  }));
  if (writers.path !== path) return;
  writers.found = wrote.filter((session) => session !== null);
  drawBar();
}

/** Draws the parts for the folder's panel on screen. */
export function drawBar() {
  const panel = shared.panel;
  const root = panel.root;
  if (root === undefined || !document.body.classList.contains("foldered")) return;
  const changes = panel.changes;
  fill("changes", (changes?.files ?? []).map((change) => {
    // As the tree marks a changed file: its name in the change's colour, and the letter at the row's end.
    const [mark, name, folder, lines] = describe(change);
    const made = row(change.path, fileIcon(change.path), name, folder, lines, mark);
    made.dataset.kind = change.kind;
    made.addEventListener("click", () => openFile(panel, `${changes!.root}/${change.path}`, { mode: "diff" }));
    return made;
  }));
  const doc = panel.front?.kind === "file" ? (panel.front as FileView) : null;
  findWriters(root, doc);
  fill("sessions", writers.found.map((session) => {
    const made = row(session.title, icon("chat"), el("span", { className: "name", textContent: session.title }));
    made.addEventListener("click", () => shared.lent.openSession(session));
    return made;
  }));
  findLinks(root, doc);
  fill("links", links.found.map((match) => {
    const made = row(match.path, fileIcon(match.path), el("span", { className: "name", textContent: nameOf(match.path) }), el("span", { className: "folder", textContent: `:${match.line}` }));
    made.addEventListener("click", () => openFile(panel, `${root}/${match.path}`, { line: match.line }));
    return made;
  }));
  $("folder-parts").hidden = !$("folder-parts").querySelector(".part:not([hidden])");
}

/** Sets the parts up: each folds at its heading, and `compare` opens the whole comparison. */
export function setupBar(compare: () => unknown) {
  for (const part of $("folder-bar").querySelectorAll<HTMLElement>(".part")) {
    const name = part.dataset.part!;
    rowKeys(part.querySelector("ul")!);
    part.querySelector(".fold")!.addEventListener("click", () => {
      if (!folded.delete(name)) folded.add(name);
      keep("folder-parts", JSON.stringify([...folded]));
      drawBar();
    });
  }
  $("folder-compare").addEventListener("click", compare);
}
