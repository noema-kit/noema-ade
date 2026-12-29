// The page's own elements, and new ones.

/** The elements of `index.html` that are more than a plain one, by ID. */
interface Parts {
  map: HTMLCanvasElement;
  theme: HTMLLinkElement;
  "process-search": HTMLInputElement;
  "domain-name": HTMLInputElement;
  nested: HTMLInputElement;
  "starter-name": HTMLInputElement;
  "starter-folder": HTMLInputElement;
  "picker-search": HTMLInputElement;
  "terminal-size": HTMLInputElement;
  "line-height": HTMLInputElement;
  "avatar-file": HTMLInputElement;
  "profile-name": HTMLInputElement;
  "font-search": HTMLInputElement;
  "namer-input": HTMLInputElement;
  "search-text": HTMLInputElement;
  "connect-input": HTMLInputElement;
  "commands-input": HTMLInputElement;
  "host-name": HTMLInputElement;
  "host-address": HTMLInputElement;
  "host-port": HTMLInputElement;
  "host-folder": HTMLInputElement;
  "host-password": HTMLInputElement;
  "agent-name": HTMLInputElement;
  "agent-command": HTMLInputElement;
  "server-name": HTMLInputElement;
  "server-run": HTMLInputElement;
  "skill-folder": HTMLInputElement;
  "routine-name": HTMLInputElement;
  "routine-folder": HTMLInputElement;
  "routine-minute": HTMLInputElement;
  "routine-date": HTMLInputElement;
  "routine-time": HTMLInputElement;
  "routine-cron": HTMLInputElement;
  "routine-prompt": HTMLTextAreaElement;
  "routine-domain": HTMLSelectElement;
  "routine-every": HTMLSelectElement;
  "starter-domain": HTMLSelectElement;
  "starter-host": HTMLSelectElement;
  "usage-agent": HTMLSelectElement;
  "monitor-where": HTMLSelectElement;
  "picker-add": HTMLButtonElement;
  "limits-again": HTMLButtonElement;
  starter: HTMLFormElement;
  namer: HTMLFormElement;
  "monitor-panes": HTMLTableElement;
  "monitor-processes": HTMLTableElement;
  "usage-top": HTMLTableElement;
  "skills-given": HTMLDetailsElement;
}

/** A part of the page. What it holds is taken as HTML's own elements, which all but its icons are. */
export interface Part extends HTMLElement {
  readonly children: HTMLCollectionOf<HTMLElement>;
}

/** The element of `index.html` with an ID, which the page always has. */
export function $<K extends keyof Parts>(id: K): Parts[K];
export function $(id: string): Part;
export function $(id: string) {
  return document.getElementById(id)!;
}

/** The element an event happened on. One heard on the window may have happened on the document, which is no element. */
export const targetOf = (event: Event) => event.target as HTMLElement;

/** What an element can hold. Nothing, and text of no length, is left out. */
export type Child = Node | string | false | null | undefined;

/** A new element with `props` set on it, holding `children`. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...(children.filter(Boolean) as (Node | string)[]));
  return node;
}

/** A new SVG element with `attributes` set on it, holding `text` if given. */
export function svg(tag: string, attributes: Record<string, string | number> = {}, text?: string) {
  const made = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, String(value));
  if (text !== undefined) made.textContent = text;
  return made;
}

/** Makes `node` hold `children` in place of what it held. */
export function hold(node: Element, ...children: Child[]) {
  node.replaceChildren(...(children.filter(Boolean) as (Node | string)[]));
}

/** A count of tokens as it is written: 29K, 1M. */
export const tokens = new Intl.NumberFormat("en", { notation: "compact" }).format;

/** A row of a list that `fillRows` keeps: what it shows, and how it is brought up to date. */
export type Row = HTMLElement & { shows?: string; mark?: () => void };
export type Wanted = [shows: string, make: () => Row];

/**
 * Fills a list with rows, each given as what it shows and how to make it,
 * and leaves in place every row already there that shows the same.
 * A row's `mark`, if it has one, brings it up to date, and a row that stays
 * has settled in, so it drops the `enter` it was made with.
 * Rows out of sight are not laid out, and the list knows how tall one is only
 * while it stays in the list. Made again, the rows above the reader would take
 * a guessed height, and the list would slide under them at every refresh.
 */
export function fillRows(list: HTMLElement, wanted: Wanted[]) {
  const there = new Map(([...list.children] as Row[]).map((row) => [row.shows, row]));
  const rows = wanted.map(([shows, make]) => {
    const kept = there.get(shows);
    kept?.classList.remove("enter");
    return kept ?? Object.assign(make(), { shows });
  });
  // The rows no longer wanted go first, so the ones kept need not move around them: a row moved is forgotten as one made anew is.
  const staying = new Set(rows);
  for (const row of [...list.children] as Row[]) if (!staying.has(row)) row.remove();
  let next = list.firstElementChild;
  for (const row of rows) row === next ? (next = next.nextElementSibling) : list.insertBefore(row, next);
  // What passes without a row's own changing, such as a session's age, is written again on the rows kept.
  for (const row of rows) row.mark?.();
}

/** Sets a list's `row` `depth` levels in, with a line for each level it lies in. */
export function indent<T extends HTMLElement>(row: T, depth: number) {
  row.style.setProperty("--depth", String(depth));
  if (depth) row.prepend(el("span", { className: "guides" }, ...Array.from({ length: depth }, () => el("i"))));
  return row;
}

/** A button that does `act` and names it under the pointer, as an icon alone does not. */
export function button(className: string, content: Node | string, label: string, act: (event: MouseEvent) => unknown) {
  const node = el("button", { className, type: "button", title: label }, content);
  node.setAttribute("aria-label", label);
  node.addEventListener("click", (event) => {
    event.stopPropagation();
    act(event);
  });
  return node;
}

/**
 * Keeps a choice about the layout for the next run. The layout still works when it cannot be kept.
 * Keys keep the earlier name's `noema-deck-` prefix, so choices kept before carry over.
 */
export function keep(name: string, value: string | number) {
  try {
    localStorage.setItem(`noema-deck-${name}`, String(value));
  } catch {
    // Nothing to do.
  }
}

export function kept(name: string) {
  try {
    return localStorage.getItem(`noema-deck-${name}`);
  } catch {
    return null;
  }
}

/** Follows the pointer from a press on `handle` until it lets go, calling `move` with each event and `done` at the end. */
export function dragging(handle: HTMLElement, move: (event: PointerEvent) => void, done?: () => void) {
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add("held");
    const held = new AbortController();
    const stop = () => {
      held.abort();
      handle.classList.remove("held");
      done?.();
    };
    handle.addEventListener("pointermove", move, { signal: held.signal });
    handle.addEventListener("pointerup", stop, { signal: held.signal });
    handle.addEventListener("pointercancel", stop, { signal: held.signal });
  });
}

let composed = false; // Whether an input method's composition has just ended.
addEventListener("compositionend", () => ((composed = true), setTimeout(() => (composed = false))), true);

/**
 * Whether a key belongs to what an input method composes. WebKit ends a
 * composition before it hands over the key that ended it, so the Enter that
 * picks a candidate comes with `isComposing` false; it comes right after the
 * composition ends, or under the composing key code.
 */
export const composing = (event: KeyboardEvent) => event.isComposing || composed || event.keyCode === 229;
