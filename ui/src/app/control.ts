// What agents ask of the window through `noema-ade`, from the panes it runs:
// to show a file, the changes or a page in the side panel, to run the
// servers `.claude/launch.json` names, and to read, type into and wait on
// other panes. The core holds each call until the page takes it, and hands
// the answer back; each answer's `text` is what the agent reads.

import { shortPath } from "../shared/path";
import { openPage, openTarget, showSection } from "../side/side";
import { isLocal, type Preset, presetsIn, startServer, whole } from "../side/web";
import { AGENTS } from "./icons";
import { closePane, contextOf, serverIn, showPane } from "./panes";
import { paneCall, realPaths, send } from "./requests";
import { paneName } from "./sessions";
import { type Pane, panes, state, type TermPane } from "./state";
import { screenText } from "./terminal";

/** A call waiting for the page: the tool, what it was given, and the pane of the agent that made it, by its keeper's name. */
interface Waiting {
  id: number;
  pane: string | null;
  tool: string;
  args: Record<string, unknown>;
}

type Reply = { text: string } & Record<string, unknown>;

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
      caller ? (looking(caller) ? "The person is looking at this pane." : "The person is looking elsewhere; what you show waits until they come to this pane.") : "Not run from an ADE pane; this is the pane in front.",
      ports.length > 0 && `Serves: ${ports.map((port) => `localhost:${port}`).join(", ")}`,
      servers.length > 0 && `Servers in .claude/launch.json: ${servers.map((server) => `${server.name} (:${server.port})`).join(", ")}`,
    ];
    return { text: lines.filter(Boolean).join("\n"), pane: nameOf(pane), kind: kindOf(pane), title: paneName(pane), folder: root, session: pane.key, ports, servers: servers.map(({ name, port, url }) => ({ name, port, url })) };
  },

  show: async ({ path, line, column, changes, url, focus }, caller) => {
    if (url && !isLocal(url)) throw new Error("Web shows pages served on this Mac only, as `localhost:3000`");
    const [section, act] = changes ? ["Changes", () => showSection("changes", true)] : url ? ["Web", () => openPage(url)] : path ? ["Files", () => openTarget(path, line, column)] : [null, null];
    if (!act) throw new Error("Give a path, `--changes` or `--url`");
    const place = url ? whole(url)?.href ?? url : section;
    const shown = await present(caller, focus, place, act);
    return { text: shown === null ? `${section} shows it once the person comes to this pane.` : `Shown in ${section}${shown}.` };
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
    const shown = await present(caller, false, url, () => openPage(server.url));
    return { text: `${name} serves ${url}, ${shown === null ? "shown in Web once the person comes to this pane" : `shown in Web${shown}`}.`, url, served };
  },

  preview_stop: async ({ name }, caller) => {
    const server = await presetNamed(caller, name);
    const shell = await serverIn(name, server.folder);
    if (!shell) throw new Error(`${name} is not running`);
    closePane(shell);
    // Its page, held for the person, is gone with it.
    caller?.shows?.delete(whole(server.url)?.href ?? server.url);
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
    if ((pane as TermPane).runs === "chat") return { text: `${nameOf(pane)} runs ${AGENTS[pane.agent!] ?? "an agent"} as a chat. Read it with \`session read ${pane.key?.split("/")[1]}\`.` };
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
};

/** Whether the person is looking at `pane`. */
const looking = (pane: Pane) => state.view === "shell" && state.active === pane;

/**
 * Shows what `act` shows in the side panel, at once where the person looks
 * at the caller's pane, or brings that pane forward first to `focus`, and
 * otherwise once they come to it, the last held for each `place` (a section,
 * or a page's address) in the order held. Answers, when it showed now, the
 * sections it took the place of, as `, in place of Changes`, and else null.
 */
async function present(caller: Pane | null, focus: boolean, place: string, act: () => unknown) {
  if (caller && focus) showPane(caller);
  if (!caller || looking(caller)) {
    caller?.shows?.delete(place);
    const before = showing();
    await act();
    const gone = before.filter((section) => !showing().includes(section));
    return gone.length ? `, in place of ${gone.join(" and ")}` : "";
  }
  (caller.shows ??= new Map()).delete(place);
  caller.shows.set(place, act);
  return null;
}

/** The side panel's sections the person sees now. */
const showing = () => (["Files", "Changes", "Web"] as const).filter((section) => !document.getElementById(`${section.toLowerCase()}-section`)?.hidden);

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
  const agent = AGENTS[pane.agent!] ?? "agent";
  return (pane as TermPane).runs === "chat" ? `${agent} chat` : `${agent} terminal`;
}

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
