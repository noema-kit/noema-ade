// What the core answers the page with on a large map: 750 sessions, and chats of hundreds of turns.

import { run as ask } from "../../app/snapshot";
import { refOf } from "../../app/state";
import { send } from "../../main";
import type { ChatReply } from "../../shared/types";
import { before, measure } from "../harness";
import { crowd, titled } from "../page";

before(crowd);

/** Reads the end of the chat whose title starts with `start`, as a chat does when it opens. */
const read = (start: string, args: object = {}) => send<ChatReply>("chat", { command: "read", args: { session: refOf(titled(start)), ...args } });

measure("read the sessions again", () => ask("refresh"), { repeat: 5, budget: 100, paints: false });
measure("add up the usage", () => send("usage", {}), { repeat: 3, budget: 100, paints: false });
measure("read the plans' limits", () => send("limits", { ask: false }), { repeat: 3, budget: 50, paints: false });
measure("search what was said", () => send("search", { text: "flushes in order" }), { repeat: 3, budget: 100, paints: false });
measure("read the end of a long Claude Code chat", () => read("Session 0:"), { repeat: 3, budget: 50, paints: false });
measure("read the end of a long Codex chat", () => read("Codex 0:"), { repeat: 3, budget: 50, paints: false });
measure("read the megabyte before the end of a long chat", async () => read("Session 0:", { before: (await read("Session 0:")).from }), { repeat: 3, budget: 200, paints: false });
measure("read a turn of two thousand steps whole", () => read("Session 3:"), { repeat: 3, budget: 600, paints: false });
