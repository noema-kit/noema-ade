// A visual an agent drew in the chat, with ADE's `visual` tool or Claude's
// desktop app's `show_widget`: HTML or SVG in a shadow root of its own, so its
// styles stay in it while the chat's colours reach it. It starts from a small
// kit, which the skill's `visual` page teaches: classes for words, plates,
// outlines and arrows, the theme's tints by name, and an arrowhead for each.
// A class the visual defines itself is left to it. Nothing in it runs or
// reaches out: scripts, frames, handlers and outside addresses are taken out
// first.

import { el, svg } from "../shared/dom";

/** The tints a plate, its words and an arrow take by a class, as `c-teal`: each one of the theme's own tokens. */
const TINTS = { gray: "--muted", blue: "--tint-blue", teal: "--tint-teal", green: "--tint-green", amber: "--tint-yellow", coral: "--tint-peach", red: "--tint-red", pink: "--tint-pink", purple: "--tint-mauve", accent: "--accent" };
const NAMES = Object.keys(TINTS) as (keyof typeof TINTS)[];
const TINTED = NAMES.map((name) => `.c-${name}`).join(", ");
/** The kit's classes, as a style sheet names them. */
const NAMED = new RegExp(`\\.(${["th", "ts", "t", "box", "frame", "arr", "both", "leader", ...NAMES.map((name) => `c-${name}`)].join("|")})(?![\\w-])`, "g");
/** The colour of a link in `tint` and of its arrowhead: the tint drawn toward the muted ink. */
const run = (tint: string) => `color-mix(in srgb, ${tint} 80%, var(--muted))`;

/**
 * What a visual starts from: the chat's type and colours, the kit's classes,
 * and the names Claude's desktop app gives its own tokens, so a visual drawn
 * there reads here. A tinted plate is its tint washed into the page, with its
 * edge, words and links the tint mixed toward the ink, so each holds in light
 * and dark; the accent's edge is the accent itself, to stand out from gray.
 */
const KIT = `:host { display: block; color: var(--ink); fill: var(--ink); font: 13.5px/1.5 var(--font-ui, system-ui); --edge: color-mix(in srgb, var(--ink) 24%, transparent);
  --text-primary: var(--ink); --text-secondary: var(--muted); --text-muted: var(--muted); --surface-0: var(--canvas); --surface-1: var(--surface); --surface-2: var(--surface); --bg-neutral: var(--raised); --border: var(--line); --border-strong: var(--edge); --border-stronger: var(--edge); --radius: 8px; --font-sans: var(--font-ui, system-ui); --p: var(--ink); --s: var(--muted); --t: var(--muted); --bg2: var(--raised); --b: var(--line);
  --text-accent: var(--accent); --bg-accent: var(--accent-wash); --fill-accent: var(--accent); --border-accent: var(--accent-line); --text-danger: var(--danger); --bg-danger: var(--danger-wash); --border-danger: var(--danger); --text-success: var(--live); --text-warning: var(--ready);
  --color-text-primary: var(--ink); --color-text-secondary: var(--muted); --color-background-primary: var(--surface); --color-background-secondary: var(--raised); }
* { box-sizing: border-box; }
svg { max-width: 100%; height: auto; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.t, .th { color: var(--ink); fill: var(--ink); font-size: 13px; }
.th { font-weight: 600; }
.ts { color: var(--muted); fill: var(--muted); font-size: 11.5px; }
.box { border: 1px solid var(--edge); background: var(--raised); fill: var(--raised); stroke: var(--edge); }
.frame { fill: none; stroke: var(--edge); stroke-dasharray: 5 4; }
.arr { fill: none; stroke: var(--muted); stroke-width: 1.25; marker-end: url(#arrow); }
.arr.both { marker-start: url(#arrow); }
.leader { fill: none; stroke: var(--muted); stroke-dasharray: 2 3; }
${NAMES.map((name) => `.c-${name} { --c: var(${TINTS[name]}); }`).join(" ")}
:is(${TINTED}) { --c-wash: color-mix(in srgb, var(--c) 16%, var(--surface)); --c-rim: color-mix(in srgb, var(--c) 55%, transparent); --c-ink: color-mix(in srgb, var(--c) 62%, var(--ink)); --c-soft: color-mix(in srgb, var(--c) 70%, var(--muted)); --c-run: ${run("var(--c)")}; }
.c-accent { --c-wash: color-mix(in srgb, var(--c) 22%, var(--surface)); --c-rim: var(--c); }
:is(${TINTED}):not(svg, svg *) { border: 1px solid var(--c-rim); background: var(--c-wash); color: var(--c-ink); }
:is(rect, circle, ellipse, polygon, path):is(${TINTED}), g:is(${TINTED}) > :is(rect, circle, ellipse, polygon) { fill: var(--c-wash); stroke: var(--c-rim); }
:is(${TINTED}) > :is(.t, .th), text:is(${TINTED}) { color: var(--c-ink); fill: var(--c-ink); }
:is(${TINTED}) > .ts { color: var(--c-soft); fill: var(--c-soft); }
:is(line, polyline, path):is(.arr, .leader):is(${TINTED}) { fill: none; stroke: var(--c-run); }
${NAMES.map((name) => `.arr.c-${name} { marker-end: url(#arrow-${name}); } .arr.both.c-${name} { marker-start: url(#arrow-${name}); }`).join(" ")}`;

/**
 * The kit for a visual whose own style sheets read `own`. A class they define
 * is that visual's alone, and the kit's rules for it match nothing there: an
 * agent that writes its own styles takes the same short names, as `t` for a
 * tab, and the kit would add its sizes and colours to them.
 */
function kit(own: string) {
  const theirs = new Set([...own.matchAll(NAMED)].map(([, name]) => name));
  return theirs.size ? KIT.replace(NAMED, (rule, name) => (theirs.has(name) ? `${rule}:not(*)` : rule)) : KIT;
}

/** What is taken out of a visual: what runs, loads or sends. An SVG `set` or `animate` could turn a link into script, so they go with the rest. */
const RUNS = "script, iframe, frame, object, embed, link, meta, base, form, set, animate";
/** An attribute that names an address, which stays only where it points within the visual or holds a picture itself. */
const LEADS = /^(?:src|href|xlink:href|action|formaction|srcset)$/;
const WITHIN = /^(?:#|data:image\/)/i;

/**
 * The arrowheads of the kit, one for a plain arrow and one for each tint:
 * WebKit draws no head that takes its line's colour, so each has its own. They
 * stand in the visual's shadow root, where the ids its lines name are found,
 * and are styled in place, so no rule of the visual's restyles them by a class.
 */
function heads() {
  const defs = svg("defs");
  for (const name of [null, ...NAMES]) {
    const head = svg("marker", { id: name ? `arrow-${name}` : "arrow", viewBox: "0 0 10 10", refX: 8.5, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" });
    const stroke = name ? run(`var(${TINTS[name]})`) : "var(--muted)";
    head.append(svg("path", { d: "M1.5 1.5 8.5 5 1.5 8.5", style: `fill: none; stroke: ${stroke}; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round` }));
    defs.append(head);
  }
  const held = svg("svg", { "aria-hidden": "true", width: 0, height: 0, style: "position: absolute" });
  held.append(defs);
  return held;
}

/** The visual an agent drew as `code`, under what it called it, or null for none. */
export function visual(title: unknown, code: unknown) {
  if (typeof code !== "string" || !code.trim()) return null;
  const drawn = el("div", { className: "visual" });
  if (typeof title === "string") drawn.setAttribute("aria-label", title.replaceAll("_", " "));
  const made = document.createElement("template");
  made.innerHTML = code;
  for (const node of made.content.querySelectorAll(RUNS)) node.remove();
  for (const node of made.content.querySelectorAll("*"))
    for (const { name, value } of [...node.attributes]) if (name.startsWith("on") || (LEADS.test(name) && !WITHIN.test(value.trim()))) node.removeAttribute(name);
  const own = [...made.content.querySelectorAll("style")].map((sheet) => sheet.textContent).join("\n");
  drawn.attachShadow({ mode: "open" }).append(el("style", { textContent: kit(own) }), heads(), made.content);
  return drawn;
}
