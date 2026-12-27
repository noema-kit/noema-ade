// A session, or the pane that runs it, wherever it shows: what it is called
// and how it is renamed, how it opens, and what a right click on it offers.

import type { Agent, Direction, DomainId, Session, SessionKey } from "../shared/types";
import { copy } from "../side/panel";
import { menu, menuGroups, menuHeading, menuItem } from "../shared/menu";
import { showChat } from "./chats";
import { renderList } from "./list";
import { moodOf } from "./moods";
import { canSendAway, openSession, sendAway, showPane, startSession, stopPane, stopPanes } from "./panes";
import { showOutside } from "./requests";
import { remember } from "./restore";
import { rename } from "./rows";
import { run } from "./snapshot";
import { choices, type Pane, refOf, sessionByKey, type TermPane } from "./state";
import { leafOf } from "./tiling";
import { toast } from "./toast";

/** What a pane is called: its session's title, or the name given to its shell. */
export function paneName(pane: Pane): string {
  return sessionByKey(pane.key)?.title ?? pane.name ?? (pane.shell ? (pane.host ?? "Shell") : "New session");
}

/** The name a pane or a session goes by, and how a new one is given to it. */
export function renamer(pane?: Pane | null, session?: Session | null) {
  session ??= pane && sessionByKey(pane.key);
  if (session) return (title: string) => run("rename_session", { session: refOf(session), title });
  if (!pane?.shell) return null;
  return (title: string) => {
    pane.name = title;
    pane.title.textContent = title;
    renderList();
    remember();
  };
}

/** Takes a session out of a domain. */
export const unassign = (domain: DomainId, session: SessionKey) => run("unassign", { domain, session: refOf(session) });

/** Whether ADE can fork a session, or the one a tab runs: Claude Code's and Codex's, on this Mac. */
export const forkable = (session: { agent?: Agent; host?: string | null }) => (session.agent === "claude" || session.agent === "codex") && !session.host;

/**
 * Starts a new chat that holds a session up to the person's message `row`,
 * with `text` typed in it, or the whole session when `row` is empty, running
 * with `settings`. It joins the session's first domain, in its folder.
 */
export function forkSession(session: Session, row = "", text = "", settings: Record<string, string> = {}) {
  startSession(session.domains[0], session.folder ?? "~", `${session.title} (fork)`, session.agent, {}, { session: refOf(session), row, text, settings });
}

/** How a session's agent resumes it in a terminal of one's own, from its folder. */
function resumeCommand(session: Session) {
  const run = { claude: `claude --resume ${session.id}`, codex: `codex resume ${session.id}`, antigravity: `agy --conversation ${session.id}` }[session.agent as "claude" | "codex" | "antigravity"];
  if (!run) return null;
  const folder = session.folder && (/\s/.test(session.folder) ? `"${session.folder}"` : session.folder);
  return folder ? `cd ${folder} && ${run}` : run;
}

/**
 * What a right click on a session or a shell offers, in the list, the domain
 * panel or on its tab: opening it, and how; forking and renaming it; copying
 * what finds it again; its folder; and letting it go. On its tab, also moving
 * it to a group of its own and closing the others. `domain` is the domain of
 * a row it may leave.
 */
export function sessionMenu(event: MouseEvent, session: Session | undefined, pane: Pane | undefined, title: HTMLElement, domain?: DomainId) {
  event.preventDefault();
  const term = pane as TermPane | undefined;
  const host = pane?.host ?? session?.host ?? undefined;
  const folder = (term?.where ?? pane?.folder ?? session?.folder) || null;
  const point = { x: event.clientX, y: event.clientY };
  const reads = session && readable(session.agent, session.host) && session.agent !== "acp";
  const apply = renamer(pane, session);
  const command = session && !host ? resumeCommand(session) : null;
  // On its tab, the menu is on the others of its group too.
  const onTab = pane && event.currentTarget === pane.tab;
  const tabs = (onTab && leafOf(pane)?.leaf.tabs) || [];
  const others = tabs.filter((tab) => tab !== pane);
  const after = tabs.slice(tabs.indexOf(pane!) + 1);
  const move = (how: Direction) => showPane(pane!, { how, target: others[0] });
  // Asked in a menu of its own, once this one has closed.
  const close = (closing: Pane[], stays?: Pane) => setTimeout(closeTabs, 0, title, point, closing, stays);
  menu(event.currentTarget as HTMLElement, menuGroups(
    [
      pane ? menuItem("Show", () => showPane(pane)) : session && menuItem("Open", () => openSession(session)),
      reads && !pane && menuItem("Open as a chat", () => openSession(session, "tab", true)),
      reads && term?.faces && menuItem(term.reads ? "Show the terminal" : "Show as a chat", () => (showPane(term), showChat(term, !term.reads))),
      session && !pane && menuItem("Open to the side", () => openSession(session, "row")),
      session && !pane && menuItem("Open below", () => openSession(session, "column")),
      others.length > 0 && menuItem("Move to the side", () => move("row")),
      others.length > 0 && menuItem("Move below", () => move("column")),
      session && forkable(session) && session.domains.length > 0 && menuItem("Fork", () => forkSession(session)),
      apply && menuItem("Rename…", () => rename(title, apply)),
    ],
    [
      session && menuItem("Copy session ID", () => copy(session.id)),
      command && menuItem("Copy resume command", () => copy(command)),
      folder && !host && menuItem("Show folder in Finder", () => showOutside(folder)),
    ],
    [
      domain !== undefined && session && menuItem("Remove from this domain", () => unassign(domain, session)),
      pane && canSendAway(pane) && menuItem("Run in background", () => sendAway(pane)),
      pane && danger("Stop and close", () => stopPane(pane)),
      others.length > 0 && menuItem("Close others", () => close(others, pane)),
      after.length > 0 && menuItem("Close to the right", () => close(after, pane)),
      others.length > 0 && menuItem("Close all", () => close([...tabs])),
    ],
  ), point);
}

/** A menu's item that stops something. */
const danger = (label: string, act: () => unknown) => Object.assign(menuItem(label, act), { className: "item danger" });

/**
 * Stops and closes several tabs of a group, and offers to open them again.
 * It asks first while one is at work or waits for the person, or is a shell
 * still running, as what runs in it does not come back.
 */
function closeTabs(anchor: HTMLElement, point: { x: number; y: number }, closing: Pane[], stays?: Pane) {
  const said = `${closing.length} tab${closing.length > 1 ? "s" : ""}`;
  const close = () => toast(`Closed ${said}`, { label: "Reopen", act: stopPanes(closing, stays) });
  const busy = closing.filter((pane) => ["active", "blocked"].includes(moodOf(pane, Date.now()))).length;
  if (!busy && !closing.some((pane) => pane.shell && !pane.ended)) return close();
  menu(anchor, [menuHeading(`Stop and close ${said}?${busy ? ` ${busy} at work.` : ""}`), danger("Stop and close", close), menuItem("Cancel", () => {})], point);
}

/** Whether ADE can show an agent's session as a chat: any agent's on this machine, and Claude Code's on a host. */
// On a host, ADE starts only Claude Code, which also runs there as a chat.
export const readable = (agent?: Agent, host?: string | null) => !!agent && (!host || agent === "claude");
/** Whether a session opens as a chat: where it can, once the person chose so in Settings. */
// An agent named in Settings runs only as a chat.
export const chatFirst = (agent?: Agent, host?: string | null) => (choices.opensAs === "chat" || agent === "acp") && readable(agent, host);
