// Keys: what each shortcut does, the command center that runs any of them by
// name, and Escape, which closes what is in front.

import { closeConnect, openConnect } from "../settings/hosts";
import { closeSettings, openSettings } from "../settings/settings";
import { $, targetOf } from "../shared/dom";
import { actionFor, ACTIONS, display, keyOf as keyOn } from "../shared/keys";
import { shortPath } from "../shared/path";
import { focusFilter, openBrowser, folderShown, inEditor, readingDoc, saveDoc, sideCarry, sideChoices, sideClose, sideKey, sideTab, sideTabAt, toggleChanges, toggleSide } from "../side/side";
import { showChat } from "./chats";
import { closeCommands, openCommands, setupCommands } from "./commands";
import { closeNamer } from "./domains";
import { goToPane, goToTab, goToWaiting, openShell, reopenClosed, sendAway, showPane, stopPane, tabAt } from "./panes";
import { closePicker } from "./picker";
import { tauri } from "./requests";
import { closeRoutine, openRoutine } from "./routines";
import { closeStarter, openStarter } from "./starter";
import { paned, state, type TermPane } from "./state";
import { groups } from "./tiling";
import { fit, focus, pickList, show, showList, toggleMap, toggleMonitor, ZOOMS, zoomTo } from "./views";

/**
 * Whether the keys act on the folder shown: in the Folders view, unless a
 * pane docked beside it has them. Then what searches, searches its files,
 * what opens, opens in it, and the keys for tabs are for its own.
 */
const onFolder = () => state.folders && state.view === "shell" && !document.activeElement?.closest(".pane");
const toTab = (by: number) => (onFolder() ? sideTab(by) : goToTab(by));
const toTabAt = (at: number) => (onFolder() ? sideTabAt(at) : tabAt(at));

/** What each shortcut does. `shared/keys.ts` says which key each is on. */
const SHORTCUTS: Record<string, () => unknown> = {
  shell: () => show("shell", false),
  folders: () => (show("shell", true), sideCarry()),
  // The map's and the monitor's keys do what their buttons do: show it, and from it go back.
  map: toggleMap,
  monitor: toggleMonitor,
  fit: () => fit(),
  list: () => showList(!state.listed),
  new_session: () => openStarter($("new-session"), undefined, folderShown() ? { folder: folderShown()! } : undefined),
  new_routine: () => openRoutine(),
  next_open: () => toTab(1),
  previous_open: () => toTab(-1),
  next_tab: () => toTab(1),
  previous_tab: () => toTab(-1),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`tab_${n}`, () => toTabAt(n - 1)])),
  tab_last: () => toTabAt(-1),
  needs_you: () => goToWaiting(),
  face: () => paned() && state.active && showChat(state.active as TermPane, !(state.active as TermPane).reads),
  new_shell: () => openShell(folderShown()),
  connect: () => openConnect(),
  clear: () => state.active?.face.clear(),
  find: () => (onFolder() ? focusFilter() : paned() && state.active?.face.find()),
  // A sheet in front closes first; out of the terminal there is no pane to close.
  close_pane: () => closeFront() || (onFolder() ? sideClose() : paned() && state.active && stopPane(state.active)),
  background: () => paned() && state.active && sendAway(state.active),
  reopen_pane: () => reopenClosed(),
  split_right: () => openShell(undefined, "row"),
  split_down: () => openShell(undefined, "column"),
  next_pane: () => goToPane(1),
  previous_pane: () => goToPane(-1),
  pane_left: () => goToPane("left"),
  pane_right: () => goToPane("right"),
  pane_up: () => goToPane("up"),
  pane_down: () => goToPane("down"),
  // A browser zooms its own page, so there it keeps these keys.
  ...(tauri && {
    zoom_in: () => zoomTo(ZOOMS[Math.min(ZOOMS.indexOf(state.zoom) + 1, ZOOMS.length - 1)]),
    zoom_out: () => zoomTo(ZOOMS[Math.max(ZOOMS.indexOf(state.zoom) - 1, 0)]),
    zoom_reset: () => zoomTo(1),
  }),
  // Each list's key does what its sign on the rail does; the search's always takes the keys.
  sessions_list: () => pickList("sessions", true),
  files: () => pickList("files", true),
  changes_list: () => pickList("changes", true),
  links: () => pickList("links", true),
  hosts_list: () => pickList("hosts", true),
  changes: () => toggleChanges(),
  browser: () => openBrowser(),
  side: () => toggleSide(),
  save: () => saveDoc(),
  reading: () => readingDoc(),
  settings: () => ($("settings").hidden ? openSettings() : closeSettings()),
  shortcuts: () => openSettings("shortcuts"),
  commands: () => openCommands("commands"),
  go_to_tab: () => openCommands("middle"),
  go_to_beside: () => openCommands("beside"),
  // One search for sessions, files and the text in them: the Search list, which always takes the keys.
  search: () => pickList("search"),
};

/**
 * What a key press asks of ADE, if anything. A terminal lets these keys
 * through, the side panel takes ⌘F and ⌘W for itself, and the bar that finds
 * in a pane ⇧⌘G, its match before.
 */
export function shortcut(event: KeyboardEvent) {
  const target = targetOf(event);
  if (event.code === "KeyG" && target?.closest?.(".pane .find")) return null;
  const action = actionFor(event, Boolean(target?.closest?.(".pane")));
  const side = sideKey(target, action);
  return side === undefined ? (SHORTCUTS[action ?? ""] ?? null) : side;
}

document.addEventListener(
  "keydown",
  (event) => {
    const act = shortcut(event);
    if (!act) return;
    event.preventDefault();
    act();
  },
  true,
);

/** Closes the sheet or popup in front, if one is open. True when one was. */
function closeFront() {
  if (closeConnect() || closeCommands()) return true;
  if (!$("settings").hidden) closeSettings();
  else if (!$("picker").hidden) closePicker();
  else if (!$("routine").hidden) closeRoutine();
  else if (!$("starter").hidden) closeStarter();
  else if (!$("namer").hidden) closeNamer();
  else return false;
  return true;
}

/** The panes' tabs, in their groups' order. */
const paneChoices = () =>
  groups(state.layout)
    .flatMap((group) => group.tabs)
    .map((pane) => ({
      title: pane.title.textContent ?? "",
      meta: [pane.host, pane.folder && shortPath(pane.folder)].filter(Boolean).join(" · "),
      front: pane === state.active && paned(),
      mark: pane.tab.querySelector(".kind > svg")?.cloneNode(true) as Element | null,
      run: () => showPane(pane),
    }));

// The command center offers every shortcut by name, but those that pick a tab, and the open tabs of either board:
// the panes stand in the middle in Sessions, and beside a folder's files in Folders.
setupCommands({
  commands: () =>
    ACTIONS.filter((action) => SHORTCUTS[action.id] && !/^(tab_|commands$|go_to_)/.test(action.id)).map((action) => ({
      id: action.id,
      title: action.label,
      meta: action.group,
      key: display(keyOn(action.id)),
      run: SHORTCUTS[action.id],
    })),
  tabs: (beside) => (beside === state.folders ? { of: "session", choices: paneChoices() } : { of: "file", choices: sideChoices(state.folders) }),
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || closeFront()) return;
  // Inside a terminal the key belongs to the agent, and in the editor to its own find bar.
  const on = document.activeElement as HTMLElement;
  if (on.closest(".pane") || inEditor(on)) return;
  if (on !== document.body) on.blur();
  else if (state.view === "map") focus(null);
});
