// The list in the Folders view: three tabs on the folder shown, each with a
// head row and its body. Files is the folder's tree, which `side.ts` moves
// here; Changes its repository as Source Control shows it (`source.ts`); and
// Links the file in front's links both ways and the sessions that wrote it
// (`links.ts`).

import { $, keep, kept } from "../shared/dom";
import type { FileView } from "./file";
import { drawLinks, refreshLinks } from "./links";
import { icon, rowKeys, shared } from "./panel";
import { changedCount, drawSource, refreshSource, setupSource } from "./source";

type Tab = "files" | "changes" | "links";
/** Each tab's sign, which stands for its name. */
const SIGNS = { files: "files", changes: "branch", links: "link" } as const;
let tab = (kept("folder-tab") as Tab | null) ?? "files";

const foldered = () => document.body.classList.contains("foldered");

/** What the Links tab was read for: the file in front, and the folder's changes, which a write to a note shows in. */
const linksKey = (path: string | null) => `${shared.panel.root}\n${path}\n${JSON.stringify(shared.panel.changes?.files.map((change) => change.stamp))}`;

/** Shows the tab `to` of the list. */
export function showTab(to: Tab) {
  if (tab === to) return;
  tab = to;
  keep("folder-tab", to);
  drawBar();
}

/** Marks the tab in front, and counts the files changed on Changes. */
function drawTabs() {
  $("folder-bar").dataset.tab = tab;
  for (const button of $("folder-tabs").querySelectorAll<HTMLElement>("button")) {
    const on = button.dataset.tab === tab;
    button.classList.toggle("on", on);
    button.setAttribute("aria-selected", String(on));
  }
  const count = changedCount();
  $("folder-tabs").querySelector(".count")!.textContent = count > 99 ? "99+" : count ? String(count) : "";
}

/** Draws the list for the folder's panel on screen. The Links tab reads the file in front's links while it shows. */
export function drawBar() {
  const panel = shared.panel;
  if (panel.root === undefined || !foldered()) return;
  drawTabs();
  drawSource(panel);
  if (tab !== "links") return;
  const doc = panel.front?.kind === "file" ? (panel.front as FileView) : null;
  drawLinks(panel);
  refreshLinks(panel, doc?.path ?? null, linksKey(doc?.path ?? null));
}

/** Reads the folder's repository again, as the panel looks again every few seconds. */
export async function refreshBar() {
  const panel = shared.panel;
  if (panel.root === undefined || !foldered()) return;
  await refreshSource(panel);
  drawTabs();
}

/** Sets the tabs up, and `compare` on the button that reviews every change. */
export function setupBar(compare: () => unknown) {
  for (const button of $("folder-tabs").querySelectorAll<HTMLElement>("button")) {
    button.prepend(icon(SIGNS[button.dataset.tab as Tab]));
    button.addEventListener("click", () => showTab(button.dataset.tab as Tab));
  }
  for (const body of $("folder-bar").querySelectorAll<HTMLElement>(".tab-body")) rowKeys(body);
  setupSource(() => shared.panel);
  $("folder-compare").addEventListener("click", compare);
}
