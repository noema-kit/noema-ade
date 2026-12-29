// Interface for Noema ADE. The core owns every rule; the page sends
// requests, hands each snapshot to the map and fills the lists around it.
// This module starts it: it lends each part of the page what it needs, puts
// back the last run's widths, list and panes, and takes files other programs
// ask the window to show. The parts are in `app/`, and the features they
// draw on in folders of their own.

import { showChat } from "./app/chats";
import { agentMark, AGENTS, icon, type ICONS } from "./app/icons";
import { arrangeParts, foundSessions, hostPanes, partsFrom } from "./app/list";
import { beginSearch } from "./app/search";
import { ago } from "./app/rows";
import { tick } from "./app/moods";
import { answerCalls } from "./app/control";
import { inside, slash } from "./shared/path";
import { closePane, contextOf, openSession, openShell, runAway, serverIn, showPane } from "./app/panes";
import { choose, paneCall, realPaths, revealOutside, send, showOutside, sourceOf, tauri } from "./app/requests";
import { findStrays, rememberSoon, reopen } from "./app/restore";
import { paneName, readable } from "./app/sessions";
import { run } from "./app/snapshot";
import { openStarter } from "./app/starter";
import { choices, type ListName, map, type Opening, panes, sessionByKey, state, type TermPane } from "./app/state";
import { arrange, toggleDock } from "./app/tiling";
import { complain, toast } from "./app/toast";
import { fit, pickList, setWidth, show, showList, toggleMap, toggleMonitor, ZOOMS, zoomTo } from "./app/views";
import { restyleMonitor, setupMonitor, watchHost } from "./monitor/monitor";
import { setupAgents } from "./settings/agents";
import { setupServers } from "./settings/servers";
import { setupSkills } from "./settings/skills";
import { listedHosts, setupHosts } from "./settings/hosts";
import { setupProfile } from "./settings/profile";
import { closeSettings, openSettings, setupSettings } from "./settings/settings";
import { look, watch } from "./settings/theme";
import { setupUsage } from "./settings/usage";
import { $, composing, keep, kept, targetOf } from "./shared/dom";
import { label as labelKeys } from "./shared/keys";
import { steadyMotion } from "./shared/motion";
import "./shared/tip";
import type { FilesReply, HostsReply, Server, Skill, Target } from "./shared/types";
import { openTarget, restoreSide, setupSide, sideCarry } from "./side/side";

/** Each list's sign on the rail. */
const RAIL_SIGNS: Record<ListName, keyof typeof ICONS> = { sessions: "chat", files: "files", changes: "branch", links: "link", search: "search", hosts: "host" };

// What the tests and the screenshot script reach through `window.adeTest`.
// They import it from here, so they wait for the page to start.
export type { Face, Pane, TermPane } from "./app/state";
export { map, panes, state } from "./app/state";
export { timing } from "./shared/timing";
export { send } from "./app/requests";
export { pickList, setWidth, show, showList } from "./app/views";
export { reopen } from "./app/restore";
export { screenText } from "./app/terminal";
export { dropFiles } from "./app/links";

// The monitor, and the sessions' map, which its button also leaves, for the panes.
$("show-monitor").addEventListener("click", toggleMonitor);
$("show-map").addEventListener("click", toggleMap);
// The switch: the panes with the active one's panel, or a folder's files with the panes beside, which takes the folder the active pane works in.
$("show-list").addEventListener("click", () => showList(!state.listed));
$("show-shell").addEventListener("click", () => show("shell", false));
$("show-folders").addEventListener("click", () => (show("shell", true), sideCarry()));
// The rail: each sign shows its list, and hides the column when its list shows already.
for (const sign of $("rail-lists").querySelectorAll<HTMLElement>("button")) {
  sign.prepend(icon(RAIL_SIGNS[sign.dataset.list as ListName]));
  sign.addEventListener("click", () => pickList(sign.dataset.list as ListName, true));
}
window.addEventListener("focus", () => {
  run("refresh");
  tick();
});

// A browser tab can go away without closing its panes, so stop their processes.
window.addEventListener("pagehide", () => {
  if (tauri) return;
  for (const pane of panes) {
    if (pane.id === null) continue;
    const request = JSON.stringify({ command: "close", args: { pane: pane.id } });
    navigator.sendBeacon("/pane", new Blob([request], { type: "application/json" }));
  }
});

// The tests and the screenshot script, which run from outside the page,
// reach it through this. Nothing of theirs loads until one of them asks.
window.adeTest = () => import("./test/harness");

// The Enter that picks an input method's candidate only picks it: no field
// takes it as its own, to send or rename. A terminal's own text area keeps
// it, as xterm.js composes for itself.
document.addEventListener("keydown", (event) => event.key === "Enter" && composing(event) && !targetOf(event).closest(".xterm") && event.stopImmediatePropagation(), true);
// The desktop window on macOS draws under its title bar, where the window's buttons sit.
document.body.classList.toggle("overlaid", Boolean(tauri) && navigator.userAgent.includes("Mac"));
// In full screen the window's buttons are gone, and their room with them.
tauri?.event.listen<boolean>("fullscreen", ({ payload }) => document.body.classList.toggle("full-screen", payload));
// A new look repaints the map and restyles every pane.
let shownMode: typeof look.mode = null; // Light or dark, as the panes were last told.
watch(({ painter, mode }) => {
  map.paintWith(painter);
  for (const pane of panes) pane.face.restyle(Boolean(shownMode) && mode !== shownMode);
  shownMode = mode;
  restyleMonitor();
  // A pane whose agent kept the old colours gains its button to reopen it in its own, and one that is in step again loses it.
  arrange();
});
setupSettings({
  appearance: (appearance) => run("set_appearance", { appearance }),
  shortcuts: (shortcuts) => run("set_shortcuts", { shortcuts }),
  fonts: () => send("fonts", {}),
  choices: {
    "face-choice": (chosen) => (chosen && keep("face", (choices.opensAs = chosen as Opening)), choices.opensAs),
    "wake-choice": (chosen) => (chosen && keep("wake", (choices.wakesOn = chosen)), choices.wakesOn),
    "first-agent-choice": (chosen) => (chosen && keep("first-agent", (choices.firstAgent = chosen)), choices.firstAgent),
    "notify-choice": (chosen) => {
      if (chosen) keep("notify", (choices.notifies = chosen));
      // A browser asks leave once it is wanted.
      if (chosen === "on" && !tauri && window.Notification?.permission === "default") Notification.requestPermission();
      return choices.notifies;
    },
    "editor-keys-choice": (chosen) => {
      if (chosen) {
        keep("editor-keys", (choices.editorKeys = chosen));
        import("./side/editor").then((editor) => editor.useVim(chosen === "vim"));
      }
      return choices.editorKeys;
    },
    "list-size-choice": (chosen) => {
      if (chosen) keep("list-size", (choices.listSize = chosen));
      document.documentElement.style.setProperty("--list-size", `${choices.listSize}px`);
      return choices.listSize;
    },
    "chat-size-choice": (chosen) => {
      if (chosen) keep("chat-size", (choices.chatSize = chosen));
      document.documentElement.style.setProperty("--chat-size", `${choices.chatSize}px`);
      return choices.chatSize;
    },
    "chat-width-choice": (chosen) => {
      if (chosen) keep("chat-width", (choices.chatWidth = chosen));
      document.documentElement.style.setProperty("--chat-width", `${choices.chatWidth}px`);
      return choices.chatWidth;
    },
  },
});
setupProfile((profile) => run("set_profile", { profile }));
setupUsage({
  usage: () => send("usage", {}),
  limits: (request) => send("limits", request),
  agents: AGENTS,
  agentMark,
  session: sessionByKey,
  open: (session) => {
    closeSettings();
    openSession(session);
  },
});
setupMonitor({
  sample: (host) => send("monitor", { host }),
  hosts: () => listedHosts().map((host) => host.name),
  // An open pane by the ID the core gave it, as the lists show it.
  pane: (id) => {
    const pane = panes.find((item) => item.id === id);
    return pane ? { id, name: paneName(pane), mark: () => agentMark(pane.agent, pane.host), show: () => showPane(pane) } : null;
  },
});
setupAgents({
  keep: (agents) => run("set_agents", { agents }),
  icon,
  mark: () => agentMark("acp"),
});
setupServers({
  ask: (command, args) => send<Server[]>("servers", { command, args }).catch((error) => (complain(error), null)),
  names: AGENTS,
  mark: agentMark,
});
setupSkills({
  ask: (command, args) => send<Skill[]>("skills", { command, args }).catch((error) => (complain(error), null)),
  open: (path) => (closeSettings(), openTarget(path, null, null, true)),
  toast,
  names: AGENTS,
  mark: agentMark,
});
setupHosts({
  ask: (command, args) => send<HostsReply>("hosts", { command, args }),
  keep: (command, args) => run(command, args),
  connect: (host) => {
    closeSettings();
    return openShell(undefined, "tab", undefined, host);
  },
  monitor: (host) => {
    closeSettings();
    show("monitor");
    watchHost(host);
  },
  session: (host) => {
    closeSettings();
    openStarter($("new-session"), null, { host });
  },
  settings: () => openSettings("hosts"),
  panes: hostPanes,
  inSettings: () => !$("settings").hidden,
  tell: toast,
  icon,
});
steadyMotion();
/** The open pane with the number `serial`. */
const numbered = (serial: number | null) => panes.find((pane) => pane.serial === serial) ?? null;
setupSide({
  files: (command, args) => send<FilesReply>("files", { command, args }),
  source: sourceOf,
  sessions: { begin: beginSearch, found: foundSessions },
  toast,
  icon: (name) => icon(name as keyof typeof ICONS),
  // From the map, which is the sessions' own, to their panes.
  showTerminal: () => state.view !== "shell" && show("shell", state.view === "monitor" && state.folders),
  showFolders: () => (state.view === "shell" && state.folders) || show("shell", true),
  showList: (name) => pickList(name),
  dock: () => toggleDock(),
  docked: () => state.docked,
  ago,
  choose: (start) => choose(start),
  paneFolders: () => [...new Set(panes.filter((pane) => !pane.host && pane.folder).map((pane) => pane.folder!))],
  async sessionsAt(root) {
    // Folders are compared as the system names them, as a session's may be written from `~` or reached through a link.
    const local = state.snapshot.sessions.filter((session) => !session.host && session.folder);
    const [at, ...folders] = await realPaths([root, ...new Set(local.map((session) => session.folder!))]);
    const real = new Map([...new Set(local.map((session) => session.folder!))].map((folder, nth) => [folder, slash(folders[nth])]));
    const near = (folder: string) => inside(folder, at) || inside(at, folder);
    return local.filter((session) => near(real.get(session.folder!)!)).sort((a, b) => b.updated - a.updated).slice(0, 8);
  },
  openSession: (key) => void (sessionByKey(`${key.agent}/${key.id}`) && openSession(sessionByKey(`${key.agent}/${key.id}`)!)),
  shell: (folder) => void openShell(folder),
  focusPane: () => state.active?.face.focus(),
  outside: showOutside,
  reveal: revealOutside,
  context: (pane) => contextOf(numbered(pane)),
  // A pane on a host works in no folder of this Mac, so it has no panel of its own.
  activePane: () => (state.active?.host ? null : (state.active?.serial ?? null)),
  async served(pane) {
    const id = numbered(pane)?.id;
    return id == null ? [] : ((await paneCall("served", { pane: id })).ports ?? []);
  },
  servedBy: async (pane) => (await paneCall("served", { pane })).ports ?? [],
  // A server runs in a shell of its own name in the background, typed there as the person would, so it runs on after ADE
  // quits and shows what it printed when opened. One still running is not started again.
  async start(name, folder, command) {
    const running = await serverIn(name, folder);
    return running ? running.id : ((await runAway(name, folder, command))?.id ?? null);
  },
  running: async (name, folder) => Boolean(await serverIn(name, folder)),
  async stop(name, folder) {
    const shell = await serverIn(name, folder);
    if (shell) closePane(shell);
  },
  async logs(name, folder) {
    const shell = (await serverIn(name, folder)) ?? (await serverIn(name, folder, true));
    if (shell) showPane(shell);
    else toast(`${name} has not run here`);
  },
  // What a pane's agent opened out of sight marks the panel's toggle while the panel is hidden.
  changed() {
    document.dispatchEvent(new CustomEvent("ade-side"));
    rememberSoon();
  },
  // Notes on the changes go to the pane's session's chat, unless its terminal runs it.
  say(serial, text) {
    const pane = numbered(serial) as TermPane | null;
    if (!pane?.key || !readable(pane.agent, pane.host) || pane.runs === "terminal") return false;
    showChat(pane, true).then(() => pane.chat?.say(text));
    return true;
  },
});
const zoom = Number(kept("zoom"));
if (tauri && zoom !== 1 && ZOOMS.includes(zoom)) zoomTo(zoom);
setWidth("list", Number(kept("list-width")));
setWidth("panel", Number(kept("panel-width")));
state.listed = kept("list") !== "hidden";
try {
  state.unfolded = new Set(JSON.parse(kept("tree") ?? "[]"));
  state.folded = new Set(JSON.parse(kept("sections") ?? "[]"));
  state.parts = partsFrom(kept("parts"));
  arrangeParts();
} catch {
  // A list kept by an older run starts as it is.
}
labelKeys();
state.folders = kept("view") === "folders";
state.docked = kept("dock") !== "hidden";
show("map");
showList(state.listed);
restoreSide();
if ((await run("snapshot")) && map.fresh) fit();
// Once the panes kept are found again, so are shells no pane was kept for.
reopen().then(findStrays);
// What agents ask of the window, through `noema-ade` in their panes.
answerCalls();
// The chat and its Markdown load once the window has settled, so the first chat opens as fast as the next.
setTimeout(() => import("./chat/chat").then(() => import("./markdown/markdown")).catch(() => {}), 2000);

// Files other programs ask the window to show: the Finder's Open With, and
// `noema-ade open` or a `noema-ade://` link elsewhere.
async function takeOpened() {
  const targets = await tauri!.core.invoke<Target[]>("opened");
  for (const target of targets) await openTarget(target.path, target.line, target.column, true);
}
if (tauri) {
  tauri.event.listen("opened", takeOpened);
  takeOpened();
}
