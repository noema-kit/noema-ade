// What the window does for a paired phone. It tells the core how each open
// session stands, as its dot says, for a phone to list. And it does what a
// phone asks: to tell, answer or stop a session's chat, change what its agent
// runs with, or start a new session. The core hands these over as it does an
// agent's calls (`control.ts`) and marks them a phone's. Each goes to the
// session's own chat here, so one chat speaks to an agent, whoever typed.

import type { Agent, ChatAnswer, DomainId, SessionKey } from "../shared/types";
import { waits } from "../terminal/status";
import { showChat } from "./chats";
import { AGENTS } from "./icons";
import { moodOf } from "./moods";
import { behind, openSession, startSession } from "./panes";
import { paneCall, send } from "./requests";
import { paneName } from "./sessions";
import { keyOf, type Pane, panes, sessionByKey, state, type TermPane } from "./state";

/** A tab whose chat can be spoken to. */
type Chatting = TermPane & { chat: NonNullable<TermPane["chat"]> };

/** Whether a tab's chat takes what a phone tells it: one its terminal runs, or another app, only shows. */
const takes = (pane: TermPane) => Boolean(pane.chat) && pane.runs !== "terminal" && !pane.elsewhere;

/** How the session `pane` runs stands, as its dot tells. */
function standing(pane: Pane, now: number) {
  const [agent, id] = pane.key!.split("/");
  const mood = moodOf(pane, now);
  return {
    agent,
    id,
    title: paneName(pane),
    folder: sessionByKey(pane.key)?.folder ?? pane.folder ?? null,
    host: pane.host,
    mood,
    waits: mood === "blocked" ? waits(pane.status.now!) : "",
    chat: takes(pane as TermPane),
  };
}

const tabOf = (session: SessionKey) => panes.find((pane) => pane.key === keyOf(session)) as TermPane | undefined;

/** The open tab whose chat holds `session`. */
function chatting(session: SessionKey) {
  const pane = tabOf(session);
  if (!pane) throw new Error("That session is not open on the Mac");
  if (!takes(pane)) throw new Error(pane.runs === "terminal" ? "Its terminal runs this session on the Mac" : "That session does not run as a chat on the Mac");
  return pane as Chatting;
}

/** The tab that holds `session` as a chat, opened behind what the person looks at when no tab holds it. */
async function opened(session: SessionKey) {
  if (!tabOf(session)) {
    const listed = sessionByKey(keyOf(session));
    if (!listed) throw new Error("That session is no longer listed on the Mac");
    await behind(() => openSession(listed, "tab", true));
  }
  const pane = tabOf(session);
  // A tab that ran nothing turns to its chat, which may still be on its way.
  if (pane && pane.runs !== "terminal") await showChat(pane, true);
  return chatting(session);
}

const PHONE: Record<string, (args: any) => unknown> = {
  send: async ({ session, text }: { session: SessionKey; text: string }) => ({ queued: !(await opened(session)).chat.say(String(text)) }),

  answer: ({ session, ask, ...given }: { session: SessionKey; ask: string } & ChatAnswer) => {
    if (!chatting(session).chat.answer(ask, given as ChatAnswer)) throw new Error("That was answered already");
    return {};
  },

  stop: ({ session }: { session: SessionKey }) => {
    chatting(session).chat.stop();
    return {};
  },

  set: async ({ session, setting, value }: { session: SessionKey; setting: string; value: string }) => {
    const pane = chatting(session);
    if (pane.runs !== "chat" || pane.id === null) throw new Error("Its agent takes this once something is sent");
    const reply = await paneCall("set", { pane: pane.id, setting, value });
    if (reply.events) pane.chat.tell(reply.events);
    return {};
  },

  start: async ({ agent, folder, prompt, domain }: { agent: Agent; folder: string; prompt: string; domain: DomainId | null }) => {
    const on = domain ?? state.focus ?? state.snapshot.domains[0]?.id;
    if (on === undefined) throw new Error("Add a domain on the Mac first: a session starts on one");
    const before = new Set(panes);
    await behind(() => startSession(on, folder, null, agent, { chat: true }));
    const pane = panes.find((open) => !before.has(open)) as TermPane | undefined;
    // Its chat may still be on its way.
    if (pane) await showChat(pane, true);
    if (!pane?.key || !pane.chat) throw new Error(`${AGENTS[agent]} did not start`);
    // With nothing to tell it yet, it waits for what is typed in its chat.
    if (prompt) pane.chat.say(String(prompt));
    // An agent that chooses its session's ID has not chosen yet: the session goes by a stand-in till then.
    return { session: { agent, id: pane.key.split("/")[1] } };
  },
};

const LOOK = 1000; // Between looks at how the sessions stand, in milliseconds.
const AGAIN = 5000; // How long the same standing goes untold: the core takes a window that tells nothing for away.

/** Tells the core how the open sessions stand, for a phone to read: whenever that changes, and every few seconds while it does not. */
export function tellStanding() {
  let [told, at] = ["", 0];
  setInterval(() => {
    const now = Date.now();
    const board = panes.filter((pane) => pane.key).map((pane) => standing(pane, now));
    const stands = JSON.stringify(board);
    if (stands === told && now - at < AGAIN) return;
    [told, at] = [stands, now];
    send("control", { command: "stand", args: { board } }).catch(() => {});
  }, LOOK);
}

/** Does what a phone asks, and answers what the core hands back to it. */
export async function asked(tool: string, args: Record<string, unknown>) {
  const act = PHONE[tool];
  if (!act) throw new Error(`ADE's window does nothing called \`${tool}\` for a phone`);
  return act(args);
}
