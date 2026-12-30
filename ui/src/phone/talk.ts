// One session as a chat on the phone: the window's own chat, lent what a
// phone has. Earlier turns come from the agent's record. The turn under way
// comes from the chat's feed on the Mac, followed while this shows. What is
// typed, answered or stopped goes to the session's chat in the window, which
// alone speaks to the agent and holds what waits for a turn's end.

import { AGENTS, agentMark, icon, type ICONS } from "../app/icons";
import { makeChat } from "../chat/chat";
import type { ChatEvent, ChatReply, PaneId, Session } from "../shared/types";
import { ask } from "./requests";

/** What the Mac answers a watch with: the pane that runs the session as a chat, and what its agent told since. */
interface Watched {
  pane: PaneId | null;
  events: ChatEvent[];
  /** The number of the last event there is, to ask after next. */
  to: number;
  /** Whether events were let go unread, which the record tells. */
  missed: boolean;
}

export interface Talk {
  node: HTMLElement;
  /** Says whether the session's terminal runs it on the Mac, so the chat only reads. */
  held(now: boolean): void;
  close(): void;
}

const IDLE = 2000; // Between looks for a chat to run the session, in milliseconds.
const RETRY = 3000; // Before the Mac is asked again after it did not answer.

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const outside = (address: string) => void window.open(address, "_blank", "noopener");

/** Opens `session` as a chat. `tell` says what went wrong to the person. */
export function openTalk(session: Pick<Session, "agent" | "id" | "folder" | "host">, tell: (message: string) => void): Talk {
  const key = { agent: session.agent, id: session.id };
  const act = (command: string, args: object = {}) => void ask("phone", command, { session: key, ...args }).catch((error: Error) => tell(error.message));
  const chat = makeChat(session.folder, {
    agent: AGENTS[session.agent],
    mark: () => agentMark(session.agent, session.host),
    // Antigravity's rows as it runs are not its transcript's.
    record: session.agent === "antigravity" ? "own" : "same",
    read: (bounds) => ask<ChatReply>("chat", "read", { session: key, ...bounds }),
    web: outside,
    outside,
    icon: (name) => icon(name as keyof typeof ICONS),
    // The window's chat starts the agent, once something is sent.
    wake: () => {},
    wakes: () => false,
    send: (text, pictures) => {
      if (pictures.length) tell("Pictures are sent from the Mac for now");
      if (text) act("send", { text });
    },
    stop: () => act("stop"),
    answer: (id, answer) => act("answer", { ask: id, ...answer }),
    set: (setting, value) => act("set", { setting, value }),
    file: async () => null,
    picture: async (row, nth, from) => {
      const found = (await ask<ChatReply>("chat", "picture", { session: key, row, nth, from }).catch(() => null))?.picture;
      return found ? `data:${found.kind};base64,${found.data}` : null;
    },
    drafted: () => {},
    tell,
    subagent: (id) => ask<ChatReply>("chat", "agent", { session: key, agent: id }),
    direct: true,
  });

  let open = true;
  // Given up when the chat closes, so the watch it held open waits on nothing.
  const closed = new AbortController();
  // Whether a chat runs the session on the Mac, and whether its terminal does.
  let [live, held] = [false, false];
  const stand = () => chat.set({ live, held: held && !live });

  /** Passes on what the session's agent tells, for as long as the chat shows. */
  async function follow() {
    let pane: PaneId | null = null;
    let after = 0;
    while (open) {
      const told: Watched | null = await ask<Watched>("phone", "watch", { session: key, pane, after }, closed.signal).catch(() => null);
      if (!open) return;
      if (!told) {
        await sleep(RETRY);
        continue;
      }
      if (told.pane === null) {
        // No chat runs the session, so its record tells all there is, and the chat reads it.
        if (live) {
          live = false;
          stand();
        }
        [pane, after] = [null, 0];
        await sleep(IDLE);
        continue;
      }
      // What was missed is read from the record, as by a chat whose agent ended.
      if (live && told.missed) {
        live = false;
        stand();
      }
      if (!live) {
        live = true;
        stand();
      }
      [pane, after] = [told.pane, told.to];
      if (told.events.length) chat.tell(told.events);
    }
  }

  chat.show(true);
  void follow();
  return {
    node: chat.node,
    held(now) {
      if (held === now) return;
      held = now;
      stand();
    },
    close() {
      open = false;
      closed.abort();
      chat.show(false);
    },
  };
}
