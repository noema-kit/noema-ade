// Context: what fills the context of the session a pane's chat runs, as its
// agent last told: how much of the window is taken, by which parts, and the
// memory files, skills, servers and agents it loaded. Claude Code tells all
// of that. Codex and Antigravity tell the total alone, which the tab says.
// It is drawn again only once what the agent told is new.

import { el, hold, tokens } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { nameOf, parentOf, shortPath } from "../shared/path";
import type { ChatFill, Loaded } from "../shared/types";
import { makeView, shared, type Panel, type View } from "./panel";

/** The tones the parts take in turn, of the theme's own. */
const TINTS = ["blue", "peach", "teal", "mauve", "yellow", "green", "lavender", "flamingo"];
const GROUPS: [Loaded["kind"], string][] = [
  ["memory", "Memory"],
  ["skill", "Skills"],
  ["server", "MCP servers"],
  ["agent", "Agents"],
];

/** A tab for what fills the context of the session `home`'s pane runs. `open` shows a file it loaded. */
export function makeContext(home: Panel, open: (path: string) => unknown): View {
  const view = makeView(home, "context", "Context");
  const body = el("div", { className: "context", tabIndex: -1 });
  view.node.append(body);

  const row = (one: Loaded) => {
    const count = el("span", { className: "count", textContent: tokens(one.tokens) });
    if (!one.path) return el("li", {}, el("span", { className: "label", textContent: one.name }), count);
    const file = el("button", { type: "button", title: shortPath(one.path) }, fileIcon(one.path), el("span", { className: "label", textContent: nameOf(one.path) }), el("span", { className: "where", textContent: shortPath(parentOf(one.path)) }), count);
    file.addEventListener("click", () => open(one.path!));
    return el("li", {}, file);
  };

  let drawn: ChatFill | null | undefined = null; // What the tab shows, so that it is drawn again only once the agent told it anew.

  function draw() {
    const fill = shared.lent.filled(home.owner);
    if (fill === drawn) return;
    drawn = fill;
    if (!fill) return hold(body, el("p", { className: "note", textContent: "No agent has told its context here yet." }));
    const parts = fill.parts ?? [];
    const tint = (at: number) => `var(--tint-${TINTS[at % TINTS.length]})`;
    const piece = (taken: number, colour: string) => {
      const span = el("span");
      span.style.flex = `${taken} 0 0`;
      span.style.background = colour;
      return span;
    };
    // The bar is the whole window: each part in its tone, or what is used in one, and the rest left free.
    const taken = parts.length ? parts.map((part, at) => piece(part.tokens, tint(at))) : [piece(fill.used, "var(--accent)")];
    const free = el("span", { className: "free" });
    free.style.flex = `${Math.max(0, fill.window - Math.max(fill.used, parts.reduce((sum, part) => sum + part.tokens, 0)))} 0 0`;
    const share = `${Math.round((fill.used / fill.window) * 100)}%`;
    const bar = el("div", { className: "context-bar" }, ...taken, free);
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", `${share} of the context is taken`);
    const loaded = GROUPS.map(([kind, title]) => [title, (fill.loaded ?? []).filter((one) => one.kind === kind)] as const).filter(([, held]) => held.length);
    hold(
      body,
      el("header", {}, el("strong", { textContent: tokens(fill.used) }), `of ${tokens(fill.window)} tokens`, el("span", { className: "count", textContent: share })),
      bar,
      el("ul", { className: "parts" }, ...parts.map((part, at) => {
        const dot = el("i");
        dot.style.background = tint(at);
        return el("li", {}, dot, el("span", { className: "label", textContent: part.name }), el("span", { className: "count", textContent: tokens(part.tokens) }));
      })),
      ...loaded.flatMap(([title, held]) => [el("h3", { textContent: title }), el("ul", {}, ...held.map(row))]),
      parts.length ? null : el("p", { className: "note", textContent: "This agent tells only the total." }),
    );
  }

  view.face = { focus: () => body.focus(), fit() {}, clear() {}, find() {}, drop() {}, restyle() {}, foreign: () => false, close() {} };
  view.refresh = draw;
  view.shows = () => false;
  view.kept = () => ({ kind: "context" });
  draw();
  return view;
}
