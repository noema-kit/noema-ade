// What agents ask of the window through `noema-ade`, from the panes it runs:
// to show a file, the changes or a page in the side panel, to run the
// servers `.claude/launch.json` names, to read, type into and wait on other
// panes and open a shell, and to start, tell and wait on another session's
// agent. The core holds each call
// until the page takes it, and hands the answer back; each answer's `text`
// is what the agent reads.

import { shortPath } from "../shared/path";
import { closeShown, openChanges, openPage, openTarget, sideMiddle, type Where } from "../side/side";
import { isLocal, type Preset, presetsIn, startServer, whole } from "../side/web";
import { showChat } from "./chats";
import { AGENTS, agentName } from "./icons";
import { waits } from "../terminal/status";
import { moodOf } from "./moods";
import { closePane, contextOf, openShell, serverIn, showPane, startSession } from "./panes";
import { paneCall, realPaths, send } from "./requests";
import { paneName } from "./sessions";
import { type Pane, paned, panes, sessionByKey, state, type TermPane } from "./state";
import { screenText } from "./terminal";
import type { Agent, SessionKey } from "../shared/types";

/** A call waiting for the page: the tool, what it was given, and the pane of the agent that made it, by its keeper's name. */
interface Waiting {
  id: number;
  pane: string | null;
  tool: string;
  args: Record<string, unknown>;
}

type Reply = { text: string } & Record<string, unknown>;

const OPENING = 30000; // The longest an agent told its task may take to open its session, in milliseconds.

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Takes the calls agents make and answers each, for as long as the page runs. */
export async function answerCalls() {
  for (;;) {
    const calls = await send<Waiting[]>("control", { command: "take" }).catch(() => null);
    if (!calls) await sleep(2000);
    for (const call of calls ?? []) answer(call);
  }
}

async function answer({ id, pane, tool, args }: Waiting) {
  const reply = await run(pane, tool, args).then(
    (ok) => ({ id, ok }),
    (error: Error) => ({ id, error: error.message }),
  );
  send("control", { command: "answer", args: reply }).catch(() => {});
}

/** Runs `tool` for the pane `pane` names. One closed since, or another window's, is refused, as the tool would act on whatever pane is in front. */
async function run(pane: string | null, tool: string, args: Record<string, unknown>) {
  const caller = panes.find((open) => open.keeper === pane || (open as TermPane).beneath?.keeper === pane) ?? null;
  if (pane && !caller) throw new Error(`Your pane ${pane} isn't open in ADE's window, so nothing was done`);
  const act = TOOLS[tool];
  if (!act) throw new Error(`ADE's window has no tool \`${tool}\``);
  return act(args, caller);
}

const TOOLS: Record<string, (args: any, caller: Pane | null) => Promise<Reply>> = {
  context: async (_, caller) => {
    const pane = caller ?? state.active;
    if (!pane) return { text: "No pane is open in ADE." };
    const root = await rootOf(pane);
    const ports = await servedBy(pane);
    const servers = await presetsIn(root);
    const lines = [
      `${nameOf(pane)} · ${kindOf(pane)} · ${paneName(pane)}`,
      root && `Folder: ${shortPath(root)}`,
      pane.key && `Session: ${pane.key}`,
      caller ? (looking(caller) ? "The person is looking at this pane." : "The person is looking elsewhere; what you show opens in this pane's side panel, marked for when they come to it.") : "Not run from an ADE pane; this is the pane in front.",
      ports.length > 0 && `Serves: ${ports.map((port) => `localhost:${port}`).join(", ")}`,
      servers.length > 0 && `Servers in .claude/launch.json: ${servers.map((server) => `${server.name} (:${server.port})`).join(", ")}`,
    ];
    return { text: lines.filter(Boolean).join("\n"), pane: nameOf(pane), kind: kindOf(pane), title: paneName(pane), folder: root, session: pane.key, ports, servers: servers.map(({ name, port, url }) => ({ name, port, url })) };
  },

  show: async ({ path, line, column, changes, url, focus }, caller) => {
    if (url && !isLocal(url)) throw new Error("Web shows pages served on this Mac only, as `localhost:3000`");
    const act = changes ? openChanges : url ? (where: Where) => openPage(url, where) : path ? (where: Where) => openTarget(path, line, column, false, where) : null;
    if (!act) throw new Error("Give a path, `--changes` or `--url`");
    return { text: (await present(caller, focus, act)) ? "Shown in the side panel." : "Opened in this pane's side panel, marked for when the person comes to this pane." };
  },

  preview_list: async (_, caller) => {
    const servers = await presetsIn(await rootOf(caller ?? state.active));
    if (!servers.length) return { text: "No servers in this folder's .claude/launch.json.", servers: [] };
    const listed = await Promise.all(
      servers.map(async (server) => {
        const shell = await serverIn(server.name, server.folder);
        const served = shell ? (await servedBy(shell)).includes(server.port) : false;
        return { name: server.name, port: server.port, url: server.url, command: server.command, running: Boolean(shell), served };
      }),
    );
    const status = (item: (typeof listed)[number]) => (item.served ? "serving" : item.running ? "running, not serving yet" : "stopped");
    return { text: listed.map((item) => `${item.name} · :${item.port} · ${status(item)} · ${item.command}`).join("\n"), servers: listed };
  },

  preview_start: async ({ name }, caller) => {
    const server = await presetNamed(caller, name);
    const { pane, served } = await startServer(server);
    if (pane === null) throw new Error(`${name} did not start`);
    if (!served) return { text: `${name} runs, but nothing serves :${server.port} after a minute. Read what it printed with \`preview logs ${name}\`.`, served };
    const url = whole(server.url)?.href ?? server.url;
    const shown = await present(caller, false, (where) => openPage(server.url, where));
    return { text: `${name} serves ${url}, ${shown ? "shown in the side panel" : "opened in this pane's side panel for when the person comes to it"}.`, url, served };
  },

  preview_stop: async ({ name }, caller) => {
    const server = await presetNamed(caller, name);
    const shell = await serverIn(name, server.folder);
    if (!shell) throw new Error(`${name} is not running`);
    closePane(shell);
    // Its page, opened for the person and not yet looked at, is gone with it.
    if (caller && !looking(caller)) closeShown(caller.serial, server.url);
    return { text: `Stopped ${name}.` };
  },

  preview_logs: async ({ name, lines }, caller) => {
    const { folder } = await presetNamed(caller, name);
    const shell = (await serverIn(name, folder)) ?? (await serverIn(name, folder, true));
    if (!shell) throw new Error(`${name} has not run in this ADE`);
    return { text: tail(shell, lines) || "(Nothing printed yet.)" };
  },

  pane_list: async (_, caller) => {
    const rows = panes.map((pane) => ({ pane: nameOf(pane), kind: kindOf(pane), title: paneName(pane), folder: pane.where ?? pane.folder ?? null, session: pane.key, state: stateOf(pane), you: pane === caller }));
    const text = rows.map((row) => [row.pane, row.kind, row.title, row.folder && shortPath(row.folder), row.state, row.you && "you"].filter(Boolean).join(" · ")).join("\n");
    return { text: text || "No pane is open.", panes: rows };
  },

  pane_read: async ({ pane: named, lines }) => {
    const pane = paneNamed(named);
    if ((pane as TermPane).runs === "chat") return { text: `${nameOf(pane)} runs ${agentOf(pane)} as a chat. Read it with \`session read ${pane.key?.split("/")[1]}\`.` };
    return { text: tail(pane, lines) || "(Nothing printed yet.)" };
  },

  pane_send: async ({ pane: named, text, no_return }, caller) => {
    const pane = paneNamed(named) as TermPane;
    if (pane === caller) throw new Error("That is your own pane");
    if (!pane.shell || pane.runs !== "terminal" || pane.typed) throw new Error(`${nameOf(pane)} is not a shell at work in its terminal; only those take typing`);
    if (pane.id === null || pane.ended) throw new Error(`${nameOf(pane)} has ended`);
    const typed = String(text).split("\n").join("\r");
    await paneCall("write", { pane: pane.id, data: no_return ? typed : `${typed}\r` });
    return { text: `Typed into ${nameOf(pane)}.` };
  },

  pane_wait: async ({ pane: named, text, timeout }) => {
    const pane = paneNamed(named) as TermPane;
    if (!text && (!pane.shell || pane.host)) throw new Error("Only a shell on this Mac is waited on for its prompt; give `--text` to wait for");
    const until = Date.now() + timeout * 1000;
    // A line just typed takes a moment to start.
    if (!text) await sleep(500);
    let done = false;
    while (!done && !pane.ended && Date.now() < until) {
      done = text ? screenText(pane).includes(text) : await atPrompt(pane);
      if (!done) await sleep(250);
    }
    const said = done ? (text ? `${text} shows` : "At its prompt") : pane.ended ? "It ended" : `Still waiting after ${timeout} s`;
    return { text: `${said}. Its last lines:\n${tail(pane, 20)}`, done, ended: pane.ended };
  },

  pane_open: async ({ folder, name }, caller) => {
    const pane = await behind(() => openShell(folder ?? caller?.folder, "tab", name ?? undefined, folder ? undefined : caller?.host));
    if (!pane || pane.id === null) throw new Error("The shell did not start");
    return { text: `Opened the shell ${nameOf(pane)} in ${shortPath(pane.folder ?? "~")}. Type into it with \`pane send ${nameOf(pane)}\`.`, pane: nameOf(pane) };
  },

  session_send: async ({ session, text }, caller) => {
    const pane = runs(session) as TermPane | undefined;
    if (!pane) throw new Error("That session is open in no pane of ADE's window. The person opens it; `session start` starts a new one");
    if (pane === caller) throw new Error("That is your own session");
    if (pane.runs !== "chat" || !pane.chat || pane.elsewhere) throw new Error(`${nameOf(pane)} does not run as a chat here; only a chat takes what is told`);
    const queued = !pane.chat.say(String(text));
    return { text: `${nameOf(pane)} · ${paneName(pane)}: ${queued ? "at work, so it takes this when its turn ends" : "told"}. \`session wait ${pane.key!.split("/")[1]}\` tells when it is done.`, queued };
  },

  session_start: async ({ prompt, agent: named, folder, name }, caller) => {
    const mine = sessionByKey(caller?.key);
    const { agent, acp } = agentNamed(named ?? mine?.acp ?? caller?.agent ?? "claude");
    const called = agentName({ agent, acp });
    const where = folder ?? mine?.folder ?? caller?.folder;
    const domain = mine?.domains[0] ?? state.focus ?? state.snapshot.domains[0]?.id;
    if (!where || domain === undefined) throw new Error("Give `--folder`: nothing tells where the new session works");
    const before = new Set(panes);
    await behind(() => startSession(domain, where, name ?? null, agent, { acp, chat: true }));
    const pane = panes.find((open) => !before.has(open)) as TermPane | undefined;
    // Its chat may still be on its way.
    if (pane) await showChat(pane, true);
    if (!pane?.key || !pane.chat) throw new Error(`${called} did not start`);
    pane.chat.say(String(prompt));
    // Only Claude Code takes the ID ADE chose. Another agent chooses its own as it opens the session, which goes by a stand-in till then.
    const id = () => pane.key!.split("/")[1];
    const chosen = () => !id().startsWith("new-");
    for (const until = Date.now() + OPENING; !chosen() && pane.id !== null && Date.now() < until; ) await sleep(100);
    if (!chosen()) throw new Error(`${called} opened no session. Its tab, ${nameOf(pane)}, shows what it said`);
    return { text: `Started ${called} in ${shortPath(where)} as the session ${id()}. It runs on its own: \`session wait ${id()}\` tells when its turn ends, and what it said last.`, session: pane.key, pane: nameOf(pane) };
  },

  session_wait: async ({ session, timeout }, caller) => {
    const pane = runs(session);
    if (!pane) throw new Error("That session is open in no pane of ADE's window, so nothing tells when its agent is done. `session read` gives what it said");
    if (pane === caller) throw new Error("That is your own session");
    const until = Date.now() + timeout * 1000;
    // As its mark in the lists tells it: at work, waiting for the person, or neither.
    let mood = moodOf(pane, Date.now());
    while (mood === "active" && Date.now() < until) {
      await sleep(250);
      mood = moodOf(pane, Date.now());
    }
    const told = pane.status.now;
    const stands =
      mood === "active" ? `Still at work after ${timeout} s`
      : mood === "blocked" ? `It waits for the person (${waits(told!)})`
      : mood === "ended" ? "Its agent has ended"
      : told?.state === "error" ? "Its turn failed"
      : told?.state === "done" ? "Its turn has ended"
      : "It is not at work";
    return { text: `${nameOf(pane)} · ${paneName(pane)}: ${stands}.`, done: mood !== "active", state: mood, session: pane.key };
  },

  /** What was said in a chat, asked where ADE can read no record of its session, as of an agent named in Settings. */
  session_read: async ({ session }) => {
    const pane = runs(session) as TermPane | undefined;
    if (!pane?.chat) throw new Error("ADE can read no record of that session, and has no chat open that holds it");
    return { text: `${nameOf(pane)} · ${paneName(pane)}`, said: pane.chat.spoken() };
  },
};

/** Opens what `open` opens, then brings back the pane the person looked at: a tab an agent opens is theirs to turn to. */
async function behind<Opened>(open: () => Promise<Opened>) {
  const front = state.active;
  const opened = await open();
  if (front && panes.includes(front)) showPane(front);
  return opened;
}

/** The pane that runs the session whose ID starts with `typed`. A server an earlier ADE started for an agent still gives the session's whole key. */
function runs(typed: string | SessionKey) {
  const id = typeof typed === "string" ? typed : typed.id;
  const found = panes.filter((pane) => pane.key?.split("/")[1].startsWith(id));
  if (found.length > 1) throw new Error(`More than one session open in ADE starts with \`${id}\`; give more of its ID`);
  return found[0];
}

/** The agent called `name`: one ADE knows, or one named in Settings. */
function agentNamed(name: string): { agent: Agent; acp?: string } {
  const known = (Object.keys(AGENTS) as Agent[]).filter((agent) => agent !== "acp");
  const agent = known.find((agent) => agent === name);
  if (agent) return { agent };
  const named = state.snapshot.agents.map((agent) => agent.name);
  if (named.includes(name)) return { agent: "acp", acp: name };
  throw new Error(`No agent \`${name}\`; there are ${[...known, ...named].join(", ")}`);
}

/** Whether the person is looking at `pane`. */
const looking = (pane: Pane) => paned() && state.active === pane;

/**
 * Opens what `act` opens in the caller's own side panel: before the person
 * where they look at the caller's pane, which `focus` brings forward first,
 * and otherwise marked there for when they come to it. Answers whether the
 * person sees it now.
 */
async function present(caller: Pane | null, focus: boolean, act: (where: Where) => unknown) {
  if (caller && focus) showPane(caller);
  // In the Folders view a pane that works in the folder shown opens in the middle, where the person looks.
  const middle = caller && !caller.host && state.folders ? sideMiddle(await rootOf(caller)) : null;
  if (middle) return (await act(middle), true);
  // Its own panel shows in the Sessions view only.
  const seen = !caller || (looking(caller) && !state.folders);
  await act(caller ? { owner: caller.host ? null : caller.serial, quiet: !seen } : {});
  return seen;
}

/** A pane by the name `pane list` gives it, or the title it shows under. */
function paneNamed(name: string) {
  const exact = panes.filter((pane) => nameOf(pane) === name);
  const titled = panes.filter((pane) => paneName(pane).toLowerCase() === String(name).toLowerCase());
  for (const found of [exact, titled]) {
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Error(`More than one pane is called ${name}; give the name \`pane list\` gives`);
  }
  throw new Error(`No open pane is called ${name}`);
}

/** The name `pane list` gives a pane: its keeper's, which `NOEMA_ADE_PANE` gives its own program too. */
const nameOf = (pane: Pane) => pane.keeper ?? `#${pane.serial}`;

function kindOf(pane: Pane) {
  if (pane.shell && !pane.key) return "shell";
  return `${agentOf(pane)} ${(pane as TermPane).runs === "chat" ? "chat" : "terminal"}`;
}

/** What the agent of `pane` is called: one named in Settings goes by its name there. */
const agentOf = (pane: Pane) => agentName(sessionByKey(pane.key) ?? pane) ?? "agent";

function stateOf(pane: Pane) {
  if (pane.ended) return "ended";
  if (pane.elsewhere) return "in another ADE";
  if (pane.away) return "background";
  return looking(pane) ? "in front" : null;
}

async function presetNamed(caller: Pane | null, name: string): Promise<Preset> {
  const servers = await presetsIn(await rootOf(caller ?? state.active));
  const found = servers.find((server) => server.name === name);
  if (found) return found;
  throw new Error(servers.length ? `No server ${name} in .claude/launch.json; it names ${servers.map((server) => server.name).join(", ")}` : "No servers in this folder's .claude/launch.json");
}

/** The folder a pane works in, as the system names it. */
async function rootOf(pane: Pane | null) {
  const root = (await contextOf(pane))?.root;
  return root ? (await realPaths([root]))[0] : null;
}

async function servedBy(pane: Pane) {
  if (pane.id === null || pane.host || pane.ended) return [];
  return (await paneCall("served", { pane: pane.id }).catch(() => null))?.ports ?? [];
}

/** Whether a shell waits at its prompt where it works now. */
async function atPrompt(pane: TermPane) {
  if (pane.id === null) return false;
  const { folder } = await paneCall("folder", { pane: pane.id }).catch(() => ({ folder: undefined }));
  return Boolean(folder && (await paneCall("waits", { pane: pane.id, folder }).catch(() => null))?.prompt);
}

/** The last `count` lines a pane's terminal holds, blank lines at its foot left out. */
function tail(pane: Pane, count: number) {
  const lines = screenText(pane).split("\n");
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return lines.slice(-Math.max(1, count)).join("\n");
}
