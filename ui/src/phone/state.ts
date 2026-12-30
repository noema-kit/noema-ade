// What the Mac last told this phone: every session and domain it lists, and
// how the sessions open in its window stand.

import type { Domain, DomainId, Session, SessionKey } from "../shared/types";

export type Mood = "active" | "blocked" | "ready" | "quiet" | "ended";

/** How a session open in the Mac's window stands, as its dot there tells. */
export interface Standing extends SessionKey {
  title: string;
  folder: string | null;
  host?: string;
  mood: Mood;
  /** What it waits for, while it waits for the person. */
  waits?: string;
  /** Whether it runs as a chat, which takes what is typed here. */
  chat: boolean;
}

export const told = {
  board: [] as Standing[],
  sessions: [] as Session[],
  domains: [] as Domain[],
  /** How the domains nest, each link as its parent and its child. */
  links: [] as [DomainId, DomainId][],
  /** New sessions whose agent has since chosen their ID: the key given, then the one chosen. */
  replaced: [] as [SessionKey, SessionKey][],
};

export const keyOf = (session: SessionKey) => `${session.agent}/${session.id}`;

/** How the session `key` names stands in the window, if it is open there. */
export const standing = (key: string) => told.board.find((session) => keyOf(session) === key);

/** The session `key` names, as the window or the lists know it. */
export const known = (key: string) => standing(key) ?? told.sessions.find((session) => keyOf(session) === key);
