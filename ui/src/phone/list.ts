// The phone's list of sessions: those that call for the person on top, as
// the window's dots tell them, then the domains as the window nests them,
// each a folder of its subdomains and its own sessions, then the sessions on
// no domain.

import { AGENTS, agentMark, icon } from "../app/icons";
import { ago } from "../shared/ago";
import { el, fillRows, type Row, type Wanted } from "../shared/dom";
import { nest } from "../shared/domains";
import { nameOf } from "../shared/path";
import type { Domain, Session, SessionKey } from "../shared/types";
import { keyOf, type Mood, told } from "./state";

const LOOSE = 30; // How many sessions on no domain are listed, the latest.
const SHOWN = 8; // How many of a domain's own sessions are listed before the rest is asked for.
const OPEN = "noema-deck-phone-open"; // Where the domains unfolded on this phone are kept.
/** The parts that call for the person, in their order, each with the mood it holds. */
const PARTS: [name: string, mood: Mood][] = [["Needs you", "blocked"], ["Working", "active"], ["Finished", "ready"]];

/** A session as a row shows it. */
type Listed = SessionKey & { title: string; folder: string | null; host?: string };

/** The domains unfolded on this phone, each by its path from a domain under no other, as `3/7`: one under two others is listed under both, and unfolds under each by itself. */
const unfolded = new Set<string>(JSON.parse(localStorage.getItem(OPEN) ?? "[]"));
/** The paths of the domains whose own sessions are all listed. */
const whole = new Set<string>();

/** Sets a row `depth` steps in. */
function indent(row: Row, depth: number) {
  row.style.setProperty("--depth", String(depth));
  return row;
}

/** The list, which `open` is told the session of when one is tapped, and what draws it from what the Mac last told. */
export function makeList(open: (session: SessionKey) => void) {
  const node = el("div", { className: "list" });

  /** A session: its agent's mark, its title, and under it its agent, where it works and `last`, with the dot of its `mood`. */
  function row(session: Listed, mood: Mood | null, last: () => string | undefined): Row {
    const second = el("span", { className: "more" });
    const made: Row = el("button", { className: "row", type: "button" }, agentMark(session.agent, session.host), el("span", { className: "text" }, el("span", { className: "title", textContent: session.title || "Untitled" }), second), mood && el("span", { className: `dot ${mood}` }));
    made.addEventListener("click", () => open(session));
    made.mark = () => {
      const text = [AGENTS[session.agent], session.host ?? (session.folder && nameOf(session.folder)), last()].filter(Boolean).join(" · ");
      if (second.textContent !== text) second.textContent = text;
    };
    return made;
  }

  /** A domain as a folder: its name and how many sessions lie on it and under it, as the window counts them. A tap unfolds one that `holds` something. */
  function folder(domain: Domain, path: string, open: boolean, holds: boolean): Row {
    const made: Row = el("button", { className: `row domain${holds ? "" : " empty"}`, type: "button" }, icon(open ? "folderOpen" : "folder"), el("span", { className: "title", textContent: domain.name }), el("span", { className: "count", textContent: String(domain.sessions.length) }));
    made.addEventListener("click", () => {
      if (!holds) return;
      if (!unfolded.delete(path)) unfolded.add(path);
      localStorage.setItem(OPEN, JSON.stringify([...unfolded]));
      draw();
    });
    return made;
  }

  function draw() {
    const wanted: Wanted[] = [];
    const part = (name: string) => wanted.push([`part:${name}`, () => el("h2", { className: "band", textContent: name })]);
    for (const [name, mood] of PARTS) {
      const its = told.board.filter((session) => session.mood === mood);
      if (its.length) part(name);
      for (const session of its) wanted.push([`${mood}:${keyOf(session)}:${session.title}`, () => row(session, mood, () => session.waits)]);
    }
    // Under its domain a session keeps the dot the window gives it while it is open there.
    const moods = new Map(told.board.map((session) => [keyOf(session), session.mood]));
    const listed = (session: Session, under: string, depth: number) => {
      const mood = moods.get(keyOf(session)) ?? null;
      wanted.push([`${under}:${mood}:${keyOf(session)}:${session.title}`, () => indent(row(session, mood, () => ago(session.updated)), depth)]);
    };
    const tree = nest(told.domains, told.links, told.sessions);
    const walk = (domain: Domain, depth: number, path: string) => {
      const [kids, own] = [tree.kids.get(domain.id)!, tree.own.get(domain.id)!];
      const holds = kids.length + own.length > 0;
      const open = holds && unfolded.has(path);
      wanted.push([`domain:${path}:${domain.name}:${domain.sessions.length}:${open}:${holds}`, () => indent(folder(domain, path, open, holds), depth)]);
      if (!open) return;
      for (const child of kids) walk(child, depth + 1, `${path}/${child.id}`);
      const all = whole.has(path) || own.length <= SHOWN + 1;
      for (const session of all ? own : own.slice(0, SHOWN)) listed(session, path, depth + 1);
      if (all) return;
      const rest = own.length - SHOWN;
      wanted.push([`rest:${path}:${rest}`, () => {
        const more: Row = el("button", { className: "row rest", type: "button", textContent: `${rest} more` });
        more.addEventListener("click", () => (whole.add(path), draw()));
        return indent(more, depth + 1);
      }]);
    };
    if (tree.roots.length) part("Domains");
    for (const root of tree.roots) walk(root, 0, String(root.id));
    const loose = told.sessions.filter((session) => !session.domains.length).slice(0, LOOSE);
    if (loose.length && wanted.length) part("On no domain");
    for (const session of loose) listed(session, "loose", 0);
    fillRows(node, wanted);
  }

  return { node, draw };
}
