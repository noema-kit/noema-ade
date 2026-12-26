// The views: the map, the terminals or the monitor fill the window, with the
// rail and its list beside each and, on the map, the panel of the domain in
// focus. The terminals' view is also the Folders view, drawn around a
// folder's files. The rail chooses the list whatever fills the middle. The
// list and the panel can be dragged wider, and the window zoomed.

import { showMonitor } from "../monitor/monitor";
import { $, dragging, keep, kept } from "../shared/dom";
import type { DomainId } from "../shared/types";
import { renderList } from "./list";
import { renderPanel } from "./panel";
import { tauri } from "./requests";
import { showFolderList } from "../side/folders";
import { sidePlace } from "../side/side";
import { domainById, type ListName, LISTS, map, RAIL, type Side, state, type View, WIDTHS } from "./state";
import { arrange } from "./tiling";

const MAP_ROOM = 240; // The least width the list and the panel leave the map.
// The sizes the window can be zoomed to, as multiples of its actual size.
export const ZOOMS = [0.67, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.25, 1.5, 1.75, 2];

export const freeLeft = () => RAIL + (state.listed ? state.widths.list : 0);
export const freeRight = () => innerWidth - ($("panel").hidden ? 0 : state.widths.panel);
export const fit = () => map.fit(freeLeft(), freeRight());
/** What lies at a screen point, under the cover a carry spreads. */
export const under = (x: number, y: number) => document.elementsFromPoint(x, y).find((node) => node !== $("cover"));
/** ID of the domain drawn under a screen point, unless something covers the map there. */
export const domainUnder = (x: number, y: number) => (under(x, y) === $("map") ? map.domainAt(x, y) : null);

/** The two views the switch names, each of which remembers the list it was left on. */
type Kind = "sessions" | "folders";
const kind = (): Kind => (state.folders && state.view !== "map" ? "folders" : "sessions");
const known = (name: string | null, usual: ListName) => (LISTS.includes(name as ListName) ? (name as ListName) : usual);
const lists: Record<Kind, ListName> = { sessions: known(kept("list-sessions"), "sessions"), folders: known(kept("list-folders"), "files") };

/** Shows the map, or goes back from it to the sessions. */
export const toggleMap = () => show(state.view === "map" ? "shell" : "map", false);

/** Shows the monitor, or goes back from it to the panes or the folder. */
export const toggleMonitor = () => show(state.view === "monitor" ? "shell" : "monitor");

/**
 * Shows a view. The terminal's is drawn two ways, which the switch names:
 * Sessions, the panes with the active one's panel beside them, and
 * `folders`, a folder's files in the middle with the panes docked beside.
 * The map is the sessions' own, and the switch names Sessions on it. Each of
 * the two comes back to the list it was left on.
 */
export function show(view: View, folders = state.folders) {
  const before = kind();
  Object.assign(state, { view, folders });
  const turned = kind() !== before;
  const shell = view === "shell";
  const foldered = shell && folders;
  const named = view === "monitor" ? "monitor" : kind() === "folders" ? "folders" : "shell";
  $("shell").hidden = !shell;
  $("show-shell").classList.toggle("on", named === "shell");
  $("show-folders").classList.toggle("on", named === "folders");
  $("show-map").classList.toggle("on", view === "map");
  $("show-monitor").classList.toggle("on", view === "monitor");
  $("views").dataset.view = named;
  document.body.classList.toggle("on-map", view === "map");
  document.body.classList.toggle("on-shell", shell);
  map.seen(!shell);
  document.body.classList.toggle("foldered", foldered);
  sidePlace();
  keep("view", folders ? "folders" : "sessions");
  if (turned) drawList();
  showMonitor(view === "monitor");
  renderPanel();
  if (!shell) (document.activeElement as HTMLElement | null)?.blur();
  arrange();
}

/** Puts the list of the view on screen in the column, and lights its sign on the rail. */
function drawList() {
  const name = lists[kind()];
  $("list").dataset.list = name;
  const rail = $("rail-lists");
  for (const [at, sign] of rail.querySelectorAll<HTMLElement>("button").entries()) {
    const named = sign.dataset.list === name;
    sign.classList.toggle("on", named && state.listed);
    sign.setAttribute("aria-selected", String(named && state.listed));
    // The plate under the lit sign glides there.
    if (named) rail.style.setProperty("--lit", String(at));
  }
  rail.classList.toggle("lit", state.listed);
  if (name !== "sessions" && name !== "hosts") showFolderList();
}

/**
 * Shows the list `name` beside the rail, as its sign or its key asks, and
 * keeps it for the view on screen. Asked for again while it shows, with
 * `toggles` it hides the column, as VS Code's activity bar does.
 */
export function pickList(name: ListName, toggles = false) {
  if (toggles && state.listed && lists[kind()] === name) return showList(false);
  keep(`list-${kind()}`, (lists[kind()] = name));
  showList(true);
}

/** Shows the column beside the rail, or hides it. */
export function showList(listed: boolean) {
  state.listed = listed;
  document.body.classList.toggle("listed", listed);
  keep("list", listed ? "shown" : "hidden");
  drawList();
}

/**
 * The narrowest a part is drawn. The list, with the rail before it, is never
 * narrower than the window's buttons and the view switch at its top, which
 * would otherwise hang over its edge; the window's buttons take less of the
 * page as it is zoomed.
 */
function leastOf(part: Side) {
  if (part !== "list") return WIDTHS[part][0];
  const chrome = $("chrome");
  const room = parseFloat(getComputedStyle(chrome).getPropertyValue("--chrome"));
  return Math.max(WIDTHS.list[0], Math.ceil(chrome.getBoundingClientRect().left + room) + 8 - RAIL);
}

/** Sets the width of the session list or the domain panel, or puts it back to the usual one. */
export function setWidth(part: Side, width?: number) {
  const [least, usual, most] = WIDTHS[part];
  state.widths[part] = Math.round(Math.min(most, Math.max(least, width || usual)));
  keep(`${part}-width`, state.widths[part]);
  fitWidths();
}

/**
 * Draws the list and the panel at their widths, narrowed as far as their
 * least while a small window would leave the map too little room. The width
 * chosen is kept as it is, so a list widened for the buttons at one zoom is
 * as narrow as before at another.
 */
function fitWidths() {
  const spare = innerWidth - MAP_ROOM - RAIL - state.widths.list - state.widths.panel;
  for (const part of ["panel", "list"] as const) {
    const width = Math.max(leastOf(part), state.widths[part] + Math.min(0, spare / 2));
    document.body.style.setProperty(`--${part}`, `${Math.round(width)}px`);
  }
}

addEventListener("resize", fitWidths);

// Each edge drags to resize, and a double click puts it back.
// A drag stops at what the list can be drawn at, so the edge never leaves the pointer.
// Dragged to under half its least width the list hides, as VS Code's side bar does, and dragged out again it shows.
dragging($("list-edge"), (event) => {
  const width = event.clientX - RAIL;
  const least = leastOf("list");
  const shows = width >= least / 2;
  if (shows !== state.listed) showList(shows);
  if (shows) setWidth("list", Math.max(least, width));
});
dragging($("panel-edge"), (event) => setWidth("panel", innerWidth - event.clientX));
$("list-edge").addEventListener("dblclick", () => setWidth("list"));
$("panel-edge").addEventListener("dblclick", () => setWidth("panel"));

export function focus(id: DomainId | null) {
  Object.assign(state, { focus: id, nested: false });
  map.mark({ focus: id });
  renderPanel();
  renderList();
  const domain = domainById(id);
  if (domain) map.bring(domain.x, domain.y, (freeLeft() + freeRight()) / 2, innerHeight / 2);
}

/** Draws the whole window larger or smaller, as Claude's desktop app does, and keeps the size. */
export function zoomTo(level: number) {
  state.zoom = level;
  keep("zoom", level);
  // The window's buttons keep their size, so the page makes them more room, or less.
  document.body.style.setProperty("--zoom", String(level));
  fitWidths();
  return tauri!.webview.getCurrentWebview().setZoom(level);
}
