// How the open panes tile: groups of tabs side by side or one above another,
// each showing the tab in front, and the page built for them.

import { look } from "../settings/theme";
import { $, button, dragging, el, keep, targetOf } from "../shared/dom";
import type { Direction } from "../shared/types";
import { sideFollow, sidePlace, toggleSide, unseenIn } from "../side/side";
import { reopens } from "./dress";
import { icon } from "./icons";
import { renderList } from "./list";
import { remember, rememberSoon } from "./restore";
import { newTabMenu } from "./starter";
import { type Pane, paned, panes, type Sheet, shown, state, type TermPane } from "./state";
import { drawers } from "./terminal";

/** A tiling: one part, or a split of tilings side by side ("row") or one above another ("column"). */
export type Tiling<Part> = Part | { dir: Direction; items: Tiling<Part>[]; sizes: number[] };
/**
 * How the open panes tile. Each place on screen holds a group of tabs, of
 * which the one in front shows. A split turns into a group in place, and
 * back, so each says what the other holds.
 */
export type Leaf<P extends Sheet = Pane> = { tabs: P[]; front: P; box?: Box; dir?: undefined; items?: undefined; sizes?: undefined };
type Split<P extends Sheet = Pane> = { tabs?: undefined; front?: undefined; box?: undefined; dir: Direction; items: Tile<P>[]; sizes: number[] };
export type Tile<P extends Sheet = Pane> = Leaf<P> | Split<P>;
/** A group on the page: its box, its tabs, the button for one more, the empty part of its strip, where the strip shows the front tab's tools, and its end, which holds the side panel's toggle at the top right. */
type Box = { node: HTMLElement; tabs: HTMLElement; add: HTMLElement; gap: HTMLElement; slot: HTMLElement; end: HTMLElement };

/**
 * A tiling on the page: its groups, the tab with the keys, and where it is
 * drawn. The open panes tile in one, `sessions`; the side panel draws
 * another for each pane, of what that pane's agent and the person opened.
 */
export interface Board<P extends Sheet = Pane> {
  layout: Tile<P> | null;
  active: P | null;
  host: HTMLElement; // Where its groups are drawn.
  built: string; // The layout now on the page, as text, so an unchanged one is not built again.
  framed: string; // Its splits and groups, without their tabs, so groups that only change tabs are kept.
  adds: string; // What a group's button for one more tab says it does.
  /** Offers one more tab for `leaf`, from its button. */
  add(button: HTMLElement, leaf: Leaf<P>): void;
}

/** The open panes' board. Its layout and its active pane are the page's own, kept in `state`. */
export const sessions: Board = {
  get layout() {
    return state.layout;
  },
  set layout(layout) {
    state.layout = layout;
  },
  get active() {
    return state.active;
  },
  set active(pane) {
    state.active = pane;
  },
  host: $("shell"),
  built: "",
  framed: "",
  adds: "New tab or split",
  add(button, leaf) {
    state.active = leaf.front;
    newTabMenu(button);
  },
};

/** The groups of the layout, in reading order. */
export const groups = <P extends Sheet = Pane>(node: Tile<P> | null): Leaf<P>[] => (!node ? [] : node.tabs ? [node] : node.items.flatMap((item) => groups(item)));

/** The group at the top right of a layout, whose strip ends at its corner. */
export const cornerOf = <P extends Sheet>(node: Tile<P> | null): Leaf<P> | null => (!node ? null : node.tabs ? node : cornerOf(node.dir === "row" ? node.items.at(-1)! : node.items[0]));

/** The group holding `pane`, with the split it sits in and its place there. */
export function leafOf<P extends Sheet = Pane>(pane: P | null, node: Tile<P> | null = state.layout as Tile<Sheet> | null as Tile<P> | null, parent: Split<P> | null = null, index = 0): { leaf: Leaf<P>; parent: Split<P> | null; index: number } | null {
  if (!node || !pane) return null;
  if (node.tabs) return node.tabs.includes(pane) ? { leaf: node, parent, index } : null;
  for (const [at, item] of node.items.entries()) {
    const found = leafOf(pane, item, node, at);
    if (found) return found;
  }
  return null;
}

/** Makes a part of the layout hold what `now` does, in place, so the split around it need not know. */
function become<P extends Sheet>(part: Tile<P>, now: Tile<P>) {
  for (const name of Object.keys(part)) delete (part as Record<string, unknown>)[name];
  Object.assign(part, now);
}

/**
 * Puts `pane` on screen: as a tab of `target`'s group, by default the active
 * pane's, after the tab in front or at place `at`; or in a group of its own
 * beside that group ("row") or below it ("column"), or `before` it, to the
 * left or above.
 */
export function place<P extends Sheet = Pane>(pane: P, how: Direction | "tab" = "tab", before = false, target?: P | null, at?: number, board: Board<P> = sessions as Board<Sheet> as Board<P>) {
  if (leafOf(pane, board.layout)) return;
  const own: Leaf<P> = { tabs: [pane], front: pane };
  const spot = leafOf(target === undefined ? board.active : target, board.layout) ?? leafOf(groups(board.layout)[0]?.front ?? null, board.layout);
  if (!spot) {
    board.layout = own;
    return;
  }
  const { leaf, parent, index } = spot;
  if (how === "tab") {
    leaf.tabs.splice(at ?? leaf.tabs.indexOf(leaf.front) + 1, 0, pane);
    leaf.front = pane;
  } else if (parent?.dir === how) {
    const half = parent.sizes[index] / 2;
    parent.items.splice(before ? index : index + 1, 0, own);
    parent.sizes.splice(index, 1, half, half);
  } else {
    // The group becomes a split of itself and the new one.
    const old: Leaf<P> = { tabs: leaf.tabs, front: leaf.front };
    become(leaf, { dir: how, items: before ? [own, old] : [old, own], sizes: [1, 1] });
  }
}

/**
 * Takes `pane` out of its group. The tab after it comes to the front, as in
 * a browser. A group left empty goes, and a split left with one part becomes
 * that part.
 */
export function unplace<P extends Sheet = Pane>(pane: P, board: Board<P> = sessions as Board<Sheet> as Board<P>) {
  const found = leafOf(pane, board.layout);
  if (!found) return;
  const { leaf, parent, index } = found;
  const at = leaf.tabs.indexOf(pane);
  leaf.tabs.splice(at, 1);
  if (leaf.tabs.length) {
    if (leaf.front === pane) leaf.front = leaf.tabs[Math.min(at, leaf.tabs.length - 1)];
    return;
  }
  if (!parent) {
    board.layout = null;
    return;
  }
  parent.items.splice(index, 1);
  parent.sizes.splice(index, 1);
  if (parent.items.length === 1) become(parent, parent.items[0]);
}

/** Builds the page for a part of the layout. */
function build<P extends Sheet>(node: Tile<P>, board: Board<P>): HTMLElement {
  if (node.tabs) return groupBox(node, board);
  const box = el("div", { className: `split ${node.dir}` });
  node.items.forEach((item, at) => {
    if (at) box.append(divider(node, at - 1));
    const part = build(item, board);
    part.style.flex = `${node.sizes[at]} 1 0`;
    box.append(part);
  });
  return box;
}

/**
 * The page for a group: a strip with its tabs, a button for one more tab or
 * a split, and the tools of the tab in front, then its terminals, of which
 * the one in front shows. Every strip is laid out alike: nothing of the
 * window's stands on one but the side panel's toggle, at the window's corner.
 */
function groupBox<P extends Sheet>(leaf: Leaf<P>, board: Board<P>) {
  // One more tab for this group, from a menu: in the panes' board, a shell or a new session.
  const add = button("add", icon("add"), board.adds, () => board.add(add, leaf));
  add.setAttribute("aria-haspopup", "menu");
  const tabs = el("div", { className: "tabs" }, ...leaf.tabs.map((pane) => pane.tab));
  tabs.setAttribute("role", "tablist");
  // A wheel that turns down moves a full strip along, as in a browser; one that turns sideways moves it by itself.
  tabs.addEventListener("wheel", (event) => !event.deltaX && (tabs.scrollLeft += event.deltaY), { passive: true });
  const gap = el("span", { className: "gap" });
  const slot = el("span", { className: "slot" });
  const end = el("span", { className: "end" });
  const strip = el("header", { className: "strip" }, tabs, add, gap, slot, end);
  const node = el("div", { className: "group" }, strip, ...leaf.tabs.map((pane) => pane.node));
  leaf.box = { node, tabs, add, gap, slot, end };
  return node;
}

/**
 * Gives a group already on the page the tabs it holds now. Only a terminal
 * that comes from another group moves: WebKit styles a moved one again from
 * scratch, as it does one that shows again.
 */
function refill(leaf: Leaf<Sheet>) {
  const box = leaf.box!;
  box.tabs.replaceChildren(...leaf.tabs.map((pane) => pane.tab));
  for (const pane of box.node.querySelectorAll(":scope > .pane")) if (!leaf.tabs.some((tab) => tab.node === pane)) pane.remove();
  for (const pane of leaf.tabs) if (pane.node.parentElement !== box.node) box.node.append(pane.node);
}

/**
 * The side panel's toggle, once, at the window's top right corner, as the
 * session list's is at its top left: it ends the panel's own strip while the
 * panel shows, and else the strip of the group at the top right.
 */
let stood: HTMLElement | null = null; // The end of the top right group's strip, where the toggle stands while the panel is hidden.
const sideToggle = button("side-toggle", icon("side"), "Side panel", () => toggleSide());

/** Shows the panes beside a folder's files, or hides them. */
export function toggleDock(on = !state.docked) {
  if (on === state.docked) return;
  state.docked = on;
  sidePlace();
  keep("dock", on ? "shown" : "hidden");
  if (!on && $("shell").contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  arrange();
}
sideToggle.dataset.action = "side";
const corner = el("span", { className: "corner-tools" }, el("i", { className: "rule" }), sideToggle);

/** Brings a tab into sight in its row, which scrolls once it is full. */
export function reveal(tab: HTMLElement) {
  const row = tab.parentElement;
  if (!row) return;
  const [at, within] = [tab.getBoundingClientRect(), row.getBoundingClientRect()];
  // Its start comes first: a tab wider than its row shows where its name begins.
  row.scrollLeft += at.left < within.left || at.width > within.width ? at.left - within.left : Math.max(0, at.right - within.right);
}

/** The edge between two parts of a split, which drags to share the room between them. */
function divider(node: Split<Sheet>, at: number) {
  const handle = el("div", { className: "divider", title: "Drag to resize" });
  handle.setAttribute("role", "separator");
  const beside = () => [handle.previousElementSibling, handle.nextElementSibling] as HTMLElement[];
  const share = (fraction: number) => {
    const total = node.sizes[at] + node.sizes[at + 1];
    node.sizes[at] = total * fraction;
    node.sizes[at + 1] = total * (1 - fraction);
    beside().forEach((part, side) => (part.style.flex = `${node.sizes[at + side]} 1 0`));
    rememberSoon();
  };
  dragging(handle, (event) => {
    const [before, after] = beside().map((part) => part.getBoundingClientRect());
    const row = node.dir === "row";
    const [start, end] = row ? [before.left, after.right] : [before.top, after.bottom];
    const fraction = ((row ? event.clientX : event.clientY) - start) / (end - start);
    share(Math.min(0.9, Math.max(0.1, fraction)));
  });
  handle.addEventListener("dblclick", () => share(0.5));
  return handle;
}

/**
 * The layout as text naming each group's tabs, which says whether the page
 * must be built again. Which tab is in front is not part of it: bringing
 * another forward only shows and hides.
 */
const shape = (node: Tile<Sheet> | null, tabs = true): string =>
  !node ? "" : node.tabs ? `[${tabs ? node.tabs.map((pane) => pane.serial).join(" ") : ""}]` : `${node.dir}(${node.items.map((item) => shape(item, tabs)).join(",")})`;

/**
 * How many tabs behind the one in front stay laid out, moved out of view, on
 * each board: the last seen. WebKit builds a tab's boxes again each time it
 * shows, a tenth of a second for a long chat, so going between a few tabs
 * would stall at every step. The rest are not laid out at all.
 */
export const KEPT = 5;
const seen = new Map<object, Sheet[]>(); // Each board's tabs that were in front, the last first.

/**
 * Draws a board's groups where it is drawn, as its layout tiles them, each
 * showing the tab in front. A layout of another shape is built again, around
 * what `moving` gives to do once it is: putting back what moving a body loses.
 */
export function draw<P extends Sheet>(board: Board<P>, moving?: () => () => void) {
  const all = groups<Sheet>(board.layout);
  const now = shape(board.layout);
  if (now !== board.built) {
    board.built = now;
    const back = moving?.();
    const frame = shape(board.layout, false);
    const boxes = [...board.host.querySelectorAll(".group")];
    if (frame === board.framed && all.length === boxes.length && all.every((group, at) => group.box?.node === boxes[at])) all.forEach(refill);
    else {
      board.framed = frame;
      // The new groups take their tabs and bodies out of the old ones, which then go.
      const old = [...board.host.querySelectorAll(":scope > .split, :scope > .group")];
      if (board.layout) {
        const root = build(board.layout, board);
        root.style.flex = "1 1 0";
        board.host.append(root);
      }
      for (const box of old) box.remove();
    }
    back?.();
    // Rows the new width wraps again settle once laid out.
    if (back) requestAnimationFrame(back);
  }
  const fronts = all.map((group) => group.front);
  const near = (seen.get(board) ?? []).filter((pane) => !fronts.includes(pane) && all.some((group) => group.tabs.includes(pane))).slice(0, KEPT);
  seen.set(board, [...fronts, ...near]);
  for (const group of all) {
    group.box!.node.classList.toggle("active", group.tabs.includes(board.active!) && all.length > 1);
    if (group.box!.slot.firstChild !== group.front.tools) group.box!.slot.replaceChildren(group.front.tools);
    for (const pane of group.tabs) {
      const front = pane === group.front;
      pane.node.hidden = !front;
      pane.node.classList.toggle("kept", near.includes(pane));
      pane.tab.classList.toggle("front", front);
      pane.tab.setAttribute("aria-selected", String(front));
    }
  }
}

// A tab kept laid out behind the one in front takes no keys: Tab would walk into it, out of view.
document.addEventListener("focusin", (event) => targetOf(event).closest(".pane.kept") && state.active?.face.focus());

/** Puts the groups on screen as the layout tiles them, each showing the tab in front, and keeps the rest running behind it. */
export function arrange() {
  // A pane in no group, as one a failed layout left out, becomes a tab of the first, unless it runs in the background.
  for (const pane of panes) if (!leafOf(pane) && !pane.away) place(pane, "tab", false, null);
  const all = groups(state.layout);
  shown.splice(0, shown.length, ...all.map((group) => group.front));
  // A chat moved to another group or given another size keeps the row it showed at the top, which WebKit does not.
  draw(sessions, () => {
    const held = (panes as TermPane[]).map((pane) => pane.chat?.hold());
    return () => held.forEach((restore) => restore?.());
  });
  for (const pane of panes) {
    const kept = reopens(pane); // Its agent kept the other mode's colours, and can start again in its own for this one.
    pane.again.hidden = !pane.ended && !kept;
    pane.again.title = kept ? `Reopen in the agent's own ${look.mode} colours` : "Run again";
    pane.again.setAttribute("aria-label", pane.again.title);
  }
  $("shell-empty").hidden = shown.length > 0;
  if (state.view === "shell") {
    // The strips along the top stand in for a title bar: their empty part
    // drags the window, and the one at the left makes room for the window's
    // buttons while the list is hidden.
    const edge = $("shell").getBoundingClientRect();
    let cornerAt: HTMLElement | null = null;
    for (const { box, front } of all) {
      const at = box!.node.getBoundingClientRect();
      const top = at.top - edge.top < 2;
      box!.gap.toggleAttribute("data-tauri-drag-region", top);
      box!.node.classList.toggle("corner", top && at.left - edge.left < 2);
      if (top && edge.right - at.right < 2) cornerAt = box!.end;
      reveal(front.tab);
    }
    placeCorner(cornerAt);
    for (const pane of shown) pane.face.fit();
    drawers();
    // The pane takes the keys, unless they are being typed somewhere else: in
    // a field outside the panes, in the active pane's own, or on a sheet. A
    // terminal or a chat left behind gives them up, as a terminal types into
    // a field too.
    const on = document.activeElement;
    const owner = on?.closest(".pane");
    const typing = on?.matches("input, select, textarea, [contenteditable]") && (!owner || owner === state.active?.node);
    const elsewhere = typing || ["settings", "picker", "starter", "namer", "connect"].some((id) => !$(id).hidden);
    if (!elsewhere && paned()) state.active?.face.focus();
  }
  sideFollow();
  renderList();
  remember();
}

/**
 * Puts the side panel's toggle at the window's corner: on the panel's strip
 * while it shows, else at the end of `strip`, the top right group's. The
 * panel shows this machine's files, so a pane on a host has no toggle to open it.
 */
function placeCorner(strip: HTMLElement | null = stood) {
  stood = strip;
  // Around a folder's files the panel is the middle, and the toggle shows and hides the panes docked beside it.
  const foldered = state.folders && state.view === "shell";
  const open = foldered ? !state.docked || !strip : !$("side").hidden;
  const home = open ? $("side-end") : strip;
  if (home && corner.parentElement !== home) home.append(corner);
  sideToggle.classList.toggle("on", foldered ? state.docked : open);
  sideToggle.title = foldered ? "Sessions beside" : "Side panel";
  sideToggle.setAttribute("aria-label", sideToggle.title);
  // Closed, it says that the active pane's agent opened something there.
  sideToggle.classList.toggle("unseen", !foldered && !open && unseenIn(state.active?.host ? null : (state.active?.serial ?? null)));
  corner.hidden = !foldered && !open && Boolean(state.active?.host);
}
// A panel that opens or closes takes the toggle, or gives it back to the strip it stood on.
document.addEventListener("ade-side", () => placeCorner());
