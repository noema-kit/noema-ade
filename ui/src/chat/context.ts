// Context: what fills a chat's context, as its agent last told, as the row
// of the usage menu under the plan's limits: how much of the window is taken
// and a bar of its parts. The row unfolds to the parts by name and to the
// memory files, skills, servers and agents the agent loaded, each a list
// that unfolds in turn. Claude Code tells all of that with the tokens each
// takes. Codex tells its lists and Antigravity's are read from its folders,
// both without tokens, and both known before the total, which the row then
// leaves out. An agent that tells the total alone has the row say so.

import { el, tokens } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { nameOf, parentOf, shortPath } from "../shared/path";
import type { ChatFill, Loaded } from "../shared/types";

/** The tones the parts take in turn, of the theme's own. */
const TINTS = ["blue", "peach", "teal", "mauve", "yellow", "green", "lavender", "flamingo"];
const GROUPS: [Loaded["kind"], string][] = [
  ["memory", "Memory"],
  ["skill", "Skills"],
  ["server", "MCP servers"],
  ["agent", "Agents"],
];

/**
 * The usage menu's row for `fill`. `unfolded` names what is open of it, the
 * row itself as Context, and follows the person's folding, so a row drawn
 * again stands as the last did. `open` shows a file the agent loaded.
 */
export function contextRow(fill: ChatFill, unfolded: Set<string>, open?: (path: string) => void) {
  const label = (text: string) => el("span", { className: "label", textContent: text });
  /** The tokens something takes, where the agent told. */
  const count = (taken?: number) => (taken === undefined ? null : el("span", { className: "count", textContent: tokens(taken) }));
  const fold = (name: string, className: string, head: (Node | null)[], inside: Node) => {
    const line = el("summary", {}, ...head);
    const node = el("details", { className, open: unfolded.has(name) }, line, inside);
    // A click turns it only once this has run, so what stands unfolded is what the click folds.
    line.addEventListener("click", () => (node.open ? unfolded.delete(name) : unfolded.add(name)));
    return node;
  };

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
  // Until the agent tells how full it is, the row holds what it loaded alone.
  const said = fill.window
    ? [el("div", { className: "said" }, label("Context"), el("span", { className: "hint", textContent: `${tokens(fill.used)} of ${tokens(fill.window)} tokens` }), el("span", { className: "used", textContent: share })), bar]
    : [el("div", { className: "said" }, label("Context"), el("span", { className: "hint", textContent: "No total yet" }))];

  const part = (one: { name: string; tokens: number }, at: number) => {
    const dot = el("i");
    dot.style.background = tint(at);
    return el("div", { className: "row" }, dot, label(one.name), count(one.tokens));
  };
  const loaded = (one: Loaded) => {
    if (!one.path) return el("div", { className: "row" }, label(one.name), count(one.tokens));
    // A memory file goes by its own name, and what a file defines by the name the agent calls it.
    const name = one.kind === "memory" ? nameOf(one.path) : one.name;
    const said = [fileIcon(one.path), label(name), el("span", { className: "where", textContent: shortPath(parentOf(one.path)) }), count(one.tokens)];
    if (!open) return el("div", { className: "row" }, ...said);
    const file = el("button", { type: "button", className: "row", title: shortPath(one.path) }, ...said);
    file.addEventListener("click", () => open(one.path!));
    return file;
  };
  /** What a list's items take together, where any tells. */
  const sum = (held: Loaded[]) => (held.some((one) => one.tokens !== undefined) ? held.reduce((sum, one) => sum + (one.tokens ?? 0), 0) : undefined);
  const groups = GROUPS.map(([kind, title]) => [title, (fill.loaded ?? []).filter((one) => one.kind === kind)] as const)
    .filter(([, held]) => held.length)
    .map(([title, held]) => fold(title, "loaded", [label(title), el("span", { className: "many", textContent: String(held.length) }), count(sum(held))], el("div", { className: "rows" }, ...held.map(loaded))));

  return fold(
    "Context",
    "quota context",
    said,
    el(
      "div",
      { className: "fills" },
      ...parts.map(part),
      ...groups,
      parts.length || groups.length ? null : el("p", { className: "note", textContent: "This agent tells only the total." }),
    ),
  );
}
