// Routines: prompts ADE gives an agent on a schedule, each run a new session
// in the routine's domain. The core runs them; the list's Scheduled part shows
// when each runs next and how its last run went, and a sheet makes or changes
// one, runs it now and lists its runs.

import { $, button, el, targetOf } from "../shared/dom";
import { menu, menuItem, menuRule } from "../shared/menu";
import type { Outcome, Routine, Run } from "../shared/types";
import { converse, showChat } from "./chats";
import { agentChoice, type Chosen, icon } from "./icons";
import { openSession, paneFor, showPane } from "./panes";
import { tauri } from "./requests";
import { phraseOf } from "./search";
import { run } from "./snapshot";
import { choices, keyOf, panes, sessionByKey, state, type TermPane } from "./state";
import { toast } from "./toast";

const POLL = 15000; // Milliseconds between looks at the routines, whose runs the core starts and ends.
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SAID: Record<Outcome, string> = { running: "Running", asks: "Waits for you", done: "Done", failed: "Failed", skipped: "Skipped", left: "Ended" };
// Each outcome's mark, as a session's in the list.
const DOT: Record<Outcome, string> = { running: "active", asks: "blocked", done: "quiet", failed: "failed", skipped: "ended", left: "ended" };

type Repeat = "manual" | "hourly" | "daily" | "weekdays" | "weekly" | "custom";

let editing: Routine | null = null; // The routine the sheet shows: one with ID 0 is new.
let chosen: Chosen = { agent: "claude" }; // The agent chosen in the sheet.

/** A time to come or just gone, as short as the day allows. */
function when(seconds: number) {
  const time = new Date(seconds * 1000);
  const clock = time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return clock;
  if (days === 1) return `Tomorrow ${clock}`;
  if (days === -1) return `Yesterday ${clock}`;
  if (Math.abs(days) < 7) return `${time.toLocaleDateString([], { weekday: "short" })} ${clock}`;
  return `${time.toLocaleDateString([], { month: "short", day: "numeric" })} ${clock}`;
}

/** A routine's schedule as the sheet's choices: how often, and on which day, hour and minute. */
function repeatOf(schedule: string): { repeat: Repeat; day: number; hour: number; minute: number } {
  const plain = { day: 1, hour: 9, minute: 0 };
  if (!schedule) return { repeat: "manual", ...plain };
  const hourly = schedule.match(/^(\d{1,2}) \* \* \* \*$/);
  if (hourly) return { repeat: "hourly", ...plain, minute: Number(hourly[1]) };
  const daily = schedule.match(/^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/);
  if (!daily) return { repeat: "custom", ...plain };
  const [minute, hour, days] = [Number(daily[1]), Number(daily[2]), daily[3]];
  if (days === "*") return { repeat: "daily", day: 1, hour, minute };
  if (days === "1-5") return { repeat: "weekdays", day: 1, hour, minute };
  return { repeat: "weekly", day: Number(days), hour, minute };
}

/** The schedule the sheet's choices make. */
function scheduleOf() {
  const repeat = $("routine-repeat").value as Repeat;
  const [hour, minute] = ($("routine-time").value || "09:00").split(":").map(Number);
  switch (repeat) {
    case "manual":
      return "";
    case "hourly":
      return `${Math.min(59, Math.max(0, Number($("routine-minute").value) || 0))} * * * *`;
    case "daily":
      return `${minute} ${hour} * * *`;
    case "weekdays":
      return `${minute} ${hour} * * 1-5`;
    case "weekly":
      return `${minute} ${hour} * * ${$("routine-day").value}`;
    case "custom":
      return $("routine-cron").value.trim();
  }
}

/** Shows only the choices the chosen repeat takes. */
function fitRepeat() {
  const repeat = $("routine-repeat").value as Repeat;
  $("routine-day").hidden = repeat !== "weekly";
  $("routine-minute").hidden = repeat !== "hourly";
  $("routine-time").hidden = !["daily", "weekdays", "weekly"].includes(repeat);
  $("routine-cron").hidden = repeat !== "custom";
  if (repeat === "custom" && !$("routine-cron").value) $("routine-cron").value = scheduleOf() || "0 9 * * *";
}

/** Opens the sheet on `routine`, or on a new one in the focused domain. */
export function openRoutine(routine?: Routine) {
  const { domains, sessions, last_folder: last, last_agent } = state.snapshot;
  if (!domains.length) return toast("Add a domain first: double-click the map.");
  const byName = [...domains].sort((a, b) => a.name.localeCompare(b.name));
  const agent = last_agent && last_agent !== "acp" ? last_agent : "claude";
  editing = routine ?? { id: 0, name: "", agent, domain: state.focus ?? byName[0].id, folder: last ?? "~", prompt: "", schedule: "0 9 * * *", paused: false };
  chosen = { agent: editing.agent, acp: editing.acp ?? undefined };
  $("routine-name").value = editing.name;
  $("routine-domain").replaceChildren(...byName.map(({ id, name }) => el("option", { value: String(id), textContent: name })));
  $("routine-domain").value = String(editing.domain);
  const folders = [...new Set(sessions.map((session) => session.folder).filter(Boolean))] as string[];
  $("folders").replaceChildren(...folders.map((value) => el("option", { value })));
  $("routine-folder").value = editing.folder;
  $("routine-prompt").value = editing.prompt;
  const { repeat, day, hour, minute } = repeatOf(editing.schedule);
  $("routine-repeat").value = repeat;
  $("routine-day").replaceChildren(...DAYS.map((name, at) => el("option", { value: String(at), textContent: name })));
  $("routine-day").value = String(day);
  $("routine-minute").value = String(minute);
  $("routine-time").value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  $("routine-cron").value = repeat === "custom" ? editing.schedule : "";
  $("routine-delete").textContent = "Delete";
  fitRepeat();
  renderRoutine();
  $("routine").hidden = false;
  $("routine-name").focus();
}

export function closeRoutine() {
  $("routine").hidden = true;
  editing = null;
}

/** Draws what the sheet shows of its routine as the core has it: its agents, its state and its runs. The fields being edited stay. */
export function renderRoutine() {
  if (!editing) return;
  const kept = state.snapshot.routines.find((routine) => routine.id === editing!.id);
  if (editing.id && !kept) return closeRoutine();
  if (kept) editing = kept;
  const named = state.snapshot.agents.map((agent) => agent.name);
  agentChoice($("routine-agent"), chosen, (choice) => (chosen = choice), undefined, undefined, named);
  $("routine-title").textContent = editing.id ? editing.name : "New routine";
  for (const id of ["routine-delete", "routine-pause", "routine-run"]) $(id).hidden = !editing.id;
  $("routine-pause").textContent = editing.paused ? "Resume" : "Pause";
  const next = kept?.next;
  $("routine-next").textContent = editing.paused ? "Paused." : next ? `Next run ${when(next)}.` : "";
  const runs = kept?.runs ?? [];
  $("routine-runs").replaceChildren(...runs.map(runRow));
  $("routine-runs").hidden = !runs.length;
}

/** A run in the sheet: when it was due, how it went, and what its agent said last. One with a session opens it. */
function runRow(item: Run) {
  const note = el("span", { className: "note", textContent: item.note ?? "" });
  const row = el(
    "li",
    { className: `run ${item.outcome}`, tabIndex: item.session ? 0 : -1, title: item.note ?? "" },
    el("span", { className: `dot ${DOT[item.outcome]}` }),
    el("span", { className: "when", textContent: when(item.due) }),
    el("span", { className: "said", textContent: SAID[item.outcome] }),
    note,
  );
  if (item.session) {
    row.addEventListener("click", () => openRun(item));
    row.addEventListener("keydown", (event) => event.key === "Enter" && openRun(item));
  }
  return row;
}

/**
 * Opens a run's session as a chat. One whose agent still runs is taken from
 * its keeper, so the tab answers it; one that ended is read.
 */
async function openRun(item: Run) {
  const session = sessionByKey(keyOf(item.session!));
  if (!session) return toast("Its session is not listed yet.");
  closeRoutine();
  const open = panes.find((pane) => pane.key === keyOf(session));
  if (open || !item.keeper || !["running", "asks"].includes(item.outcome)) return openSession(session, "tab", true);
  const pane = paneFor(session) as TermPane;
  pane.body.hidden = true;
  showPane(pane);
  const taken = converse(pane, item.keeper);
  await showChat(pane, true);
  await taken;
}

/** Fills the list's Scheduled part with the routines that match the search, and answers how many. */
export function drawRoutines(query: string) {
  const phrase = phraseOf(query);
  const shown = state.snapshot.routines.filter((routine) => routine.name.toLowerCase().includes(phrase));
  $("routine-list").replaceChildren(...shown.map(routineNode));
  tell(state.snapshot.routines);
  return shown.length;
}

/** A routine's row: its mark, with how its last run went, its name, and when it runs next. */
function routineNode(routine: Routine) {
  const last = routine.runs?.[0];
  const dot = el("span", { className: `dot ${last ? DOT[last.outcome] : "idle"}` });
  const kind = el("span", { className: "kind", title: last ? `${SAID[last.outcome]} ${when(last.due)}` : "" }, icon("clock"), dot);
  const title = el("span", { className: "title", textContent: routine.name });
  const meta = el("span", { className: "meta", textContent: routine.paused ? "Paused" : routine.next ? when(routine.next) : "" });
  const tools = el("span", { className: "tools" }, button("", icon("play"), "Run now", () => run("run_routine", { routine: routine.id })));
  const row = el("li", { className: `node leaf routine${routine.paused ? " paused" : ""}`, tabIndex: 0 }, el("span", { className: "mark" }), kind, title, meta, tools);
  row.style.setProperty("--depth", "0");
  row.addEventListener("click", (event) => !targetOf(event).closest("button") && openRoutine(routine));
  row.addEventListener("keydown", (event) => event.target === row && event.key === "Enter" && openRoutine(routine));
  row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    menu(
      row,
      [
        menuItem("Run now", () => run("run_routine", { routine: routine.id })),
        menuItem(routine.paused ? "Resume" : "Pause", () => run("pause_routine", { routine: routine.id, paused: !routine.paused })),
        menuItem("Edit…", () => openRoutine(routine)),
        menuRule(),
        menuItem("Delete", () => run("remove_routine", { routine: routine.id })),
      ],
      { x: event.clientX, y: event.clientY },
    );
  });
  return row;
}

const told = new Map<number, Outcome>(); // How each latest run stood when last drawn.
let primed = false; // Whether the runs at hand when ADE opened are known, so only later news is told.

/** Tells the system of a run that waits for the person or failed while ADE is away, as a session's news is told. */
function tell(routines: Routine[]) {
  for (const routine of routines) {
    const last = routine.runs?.[0];
    if (!last) continue;
    const before = told.get(last.id);
    told.set(last.id, last.outcome);
    if (!primed || before === last.outcome || (last.outcome !== "asks" && last.outcome !== "failed")) continue;
    if (choices.notifies !== "on" || (document.hasFocus() && !document.hidden)) continue;
    const body = last.outcome === "asks" ? SAID.asks : last.note || SAID.failed;
    if (tauri) tauri.core.invoke("notify", { title: routine.name, body }).catch(() => {});
    else if (window.Notification?.permission === "granted") new Notification(routine.name, { body, tag: `routine-${routine.id}` });
  }
  // The snapshot drawn before the core's first answer has no runs to know.
  if ("appearance" in state.snapshot) primed = true;
}

$("routine-repeat").addEventListener("change", fitRepeat);
$("routine-cancel").addEventListener("click", closeRoutine);
$("routine").addEventListener("pointerdown", (event) => event.target === $("routine") && closeRoutine());
$("add-routine").addEventListener("click", () => openRoutine());

$("routine").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editing) return;
  const routine = {
    id: editing.id,
    name: $("routine-name").value,
    agent: chosen.agent,
    acp: chosen.acp ?? null,
    domain: Number($("routine-domain").value),
    folder: $("routine-folder").value,
    prompt: $("routine-prompt").value,
    schedule: scheduleOf(),
    paused: editing.paused,
  };
  if (await run("save_routine", { routine })) closeRoutine();
});

$("routine-run").addEventListener("click", () => editing && run("run_routine", { routine: editing.id }));
$("routine-pause").addEventListener("click", () => editing && run("pause_routine", { routine: editing.id, paused: !editing.paused }));
$("routine-delete").addEventListener("click", (event) => {
  if (!editing || event.detail > 1) return;
  if ($("routine-delete").textContent === "Delete") $("routine-delete").textContent = "Confirm delete";
  else run("remove_routine", { routine: editing.id });
});

// The core starts and ends runs on its own, so while there are routines the
// list looks again now and then. An unchanged snapshot draws nothing.
setInterval(() => state.snapshot.routines.length && run("snapshot"), POLL);
