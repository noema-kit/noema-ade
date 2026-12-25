// The lists about a folder, which the rail offers in either view: Files, the
// folder's tree (`tree.ts`); Changes, its repository as Source Control shows
// it, with its commits (`source.ts`, `history.ts`); Links, the file in
// front's links both ways and the sessions that wrote it (`links.ts`); and
// Search (`search.ts`). Each is drawn for the folder of the panel on screen:
// the folder shown in the Folders view, and beside the panes the one the
// active pane works in.

import { $ } from "../shared/dom";
import type { FileView } from "./file";
import { refreshHistory } from "./history";
import { drawLinks, refreshLinks } from "./links";
import { rootOf, rowKeys, shared } from "./panel";
import { drawSearch, seekText } from "./search";
import { changedCount, drawSource, refreshSource, setupSource } from "./source";

/** The list in the column, as the rail chose it. */
const inFront = () => $("list").dataset.list!;

/** Whether a list about a folder is on screen. */
export const listing = () => document.body.classList.contains("listed") && !["sessions", "hosts"].includes(inFront());

/** What the Links list was read for: the file in front, and the folder's changes, which a write to a note shows in. */
const linksKey = (path: string | null) => `${rootOf(shared.panel)}\n${path}\n${JSON.stringify(shared.panel.changes?.files.map((change) => change.stamp))}`;

/** Draws the list about a folder the rail has put in front, and reads the folder for it. */
export function showFolderList() {
  if (!shared.panel) return;
  drawBar();
  shared.refresh();
  if (inFront() === "search" && listing()) seekText();
}

/** Counts the files changed on the rail's sign for Changes. */
function drawCount() {
  const count = changedCount();
  $("rail-lists").querySelector(".count")!.textContent = count > 99 ? "99+" : count ? String(count) : "";
}

/** Draws the list in front for the panel on screen. Links reads the file in front's links while it shows. */
export function drawBar() {
  const panel = shared.panel;
  drawCount();
  if (!listing()) return;
  drawSource(panel);
  if (inFront() === "search") drawSearch(panel);
  if (inFront() !== "links") return;
  const doc = panel.front?.kind === "file" ? (panel.front as FileView) : null;
  drawLinks(panel);
  refreshLinks(panel, doc?.path ?? null, linksKey(doc?.path ?? null));
}

/** Reads the folder's repository again, as the panel looks again every few seconds: for the list in front, or when `counting`, for the count on the rail alone. */
export async function refreshBar(counting: boolean) {
  const panel = shared.panel;
  if (!listing() && !counting) return;
  const [, commits] = await Promise.all([refreshSource(panel), inFront() === "changes" && listing() && refreshHistory(panel)]);
  if (commits) drawSource(panel);
  drawCount();
}

/** Sets the lists up, and `compare` on the button that reviews every change. */
export function setupBar(compare: () => unknown) {
  for (const body of $("folder-bar").querySelectorAll<HTMLElement>(".tab-body")) rowKeys(body);
  setupSource(() => shared.panel);
  $("folder-compare").addEventListener("click", compare);
}
