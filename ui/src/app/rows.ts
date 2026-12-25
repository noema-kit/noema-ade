// What the rows of the session list, the domain panel and the history picker
// share: ages and chips, a click told from a double click, and a title
// renamed where it is.

import { $, el, targetOf } from "../shared/dom";
import type { DomainId, MissingSession, Session } from "../shared/types";
import { carried } from "./carry";
import { renderList } from "./list";
import { renderPanel } from "./panel";
import { domainById } from "./state";

const CLICK = 220; // Milliseconds a click on a session waits, in case it is the first of a double click.
// Made once: one made for each row was the larger part of what a long list took to draw.
const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function ago(seconds: number) {
  const elapsed = Date.now() / 1000 - seconds;
  // Whole units gone by, so what ran each day reads 1d, 2d, 3d.
  if (elapsed < 3600) return `${Math.max(1, Math.floor(elapsed / 60))}m`;
  if (elapsed < 86400) return `${Math.floor(elapsed / 3600)}h`;
  if (elapsed < 30 * 86400) return `${Math.floor(elapsed / 86400)}d`;
  return DAY.format(seconds * 1000);
}

/** What a session's row shows, as text: the session, the names of its domains, and `more`. */
export const shownOf = (session: Session | MissingSession, ...more: unknown[]) => JSON.stringify([session, session.domains.map((id) => domainById(id)?.name), ...more]);

/** Acts on a click after a moment, unless a second click makes it a double click. */
export function clicks(node: HTMLElement, once: () => void, twice: () => void) {
  let timer = 0;
  node.addEventListener("click", (event) => {
    if (targetOf(event).closest("button, input") || Date.now() - carried < 300) return;
    clearTimeout(timer);
    if (event.detail < 2) timer = setTimeout(once, CLICK);
  });
  node.addEventListener("dblclick", (event) => {
    if (targetOf(event).closest("button, input")) return;
    clearTimeout(timer);
    twice();
  });
}

/** Whether a name is being typed in `part`, which drawing it again would throw away. */
export const typingIn = (part: string) => Boolean($(part).querySelector("input.rename"));

/** Turns a title into a box for a new name, given to `apply`. Enter or leaving the box keeps it, Escape puts the old one back. */
export function rename(node: HTMLElement, apply: ((title: string) => unknown) | null) {
  if (!apply || node.querySelector("input")) return;
  const old = node.textContent!;
  const input = el("input", { className: "rename", value: old, spellcheck: false });
  input.setAttribute("aria-label", "New name");
  node.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (keep: boolean) => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    node.textContent = old;
    // What changed while the name was typed is drawn now.
    renderList();
    renderPanel();
    if (keep && title && title !== old) apply(title);
  };
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") finish(true);
    else if (event.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
  // The row or header around the box opens, drags or zooms on these.
  for (const type of ["click", "dblclick", "pointerdown"]) input.addEventListener(type, (event) => event.stopPropagation());
}

/** The chips naming the domains a session is assigned to, leaving one out. */
export function chips(session: Session, except?: DomainId) {
  const names = session.domains.filter((id) => id !== except).map((id) => domainById(id)?.name);
  if (!names.length) return null;
  return el("div", { className: "chips" }, ...names.map((name) => el("span", { className: "chip plain", textContent: name })));
}
