// Routines: prompts ADE gives an agent on a schedule, each run a new session
// in the routine's domain. The core runs them; the list's Scheduled part shows
// when each runs next and how its last run went, and a sheet makes or changes
// one, runs it now and lists its runs.

import { $, button, el, targetOf } from "../shared/dom";
import { menu, menuItem, menuRule } from "../shared/menu";
import { nameOf, parentOf } from "../shared/path";
import type { FilesReply, Outcome, Routine, Run } from "../shared/types";
import { converse, showChat } from "./chats";
import { agentChoice, type Chosen, icon } from "./icons";
import { openSession, paneFor, showPane } from "./panes";
import { choose, send, tauri } from "./requests";
import { phraseOf } from "./search";
import { run } from "./snapshot";
import { offerFolders } from "./starter";
import { choices, keyOf, panes, sessionByKey, state, type TermPane } from "./state";
import { complain, toast } from "./toast";

const POLL = 15000; // Milliseconds between looks at the routines, whose runs the core starts and ends.
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SAID: Record<Outcome, string> = { running: "Running", asks: "Waits for you", done: "Done", failed: "Failed", skipped: "Skipped", left: "Ended" };
// Each outcome's mark, as a session's in the list.
const DOT: Record<Outcome, string> = { running: "active", asks: "blocked", done: "quiet", failed: "failed", skipped: "ended", left: "ended" };

const EVERY = [1, 2, 3, 4, 6, 8, 12]; // The hours apart an hourly routine may run, as the sheet offers them.

type Repeat = "manual" | "hourly" | "daily" | "monthly" | "cron";
/** A schedule as the sheet's choices: how often, on which days, and at what time. */
type Plan = { repeat: Repeat; days: number[]; every: number; minute: number; hour: number; date: number };

let editing: Routine | null = null; // The routine the sheet shows: one with ID 0 is new.
let chosen: Chosen = { agent: "claude" }; // The agent chosen in the sheet.
let repeat: Repeat = "daily"; // How often the sheet says it runs.
let asked = 0; // The latest schedule the sheet asked the core to read, so an answer to an older one is dropped.

/** A time to come or just gone, as short as the day allows, on the 24-hour clock the core's words use. Within a phrase, `tomorrow` is not capital. */
function when(seconds: number, within = false) {
  const time = new Date(seconds * 1000);
  const clock = time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const days = Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return clock;
  if (days === 1) return `${within ? "tomorrow" : "Tomorrow"} ${clock}`;
  if (days === -1) return `${within ? "yesterday" : "Yesterday"} ${clock}`;
  if (Math.abs(days) < 7) return `${time.toLocaleDateString([], { weekday: "short" })} ${clock}`;
  return `${time.toLocaleDateString([], { month: "short", day: "numeric" })} ${clock}`;
}

/** The weekdays a cron field names, Sunday as 0, when it is plain: `*`, numbers and ranges. */
function daysOf(field: string) {
  if (field === "*") return [0, 1, 2, 3, 4, 5, 6];
  const days = new Set<number>();
  for (const part of field.split(",")) {
    const [, first, last = first] = part.match(/^([0-7])(?:-([0-7]))?$/) ?? [];
    if (first === undefined || +first > +last) return null;
    for (let day = +first; day <= +last; day++) days.add(day % 7);
  }
  return [...days];
}

/** The cron field for `days`: `*` for all of them, runs of three or more as ranges. */
function fieldOf(days: number[]) {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return "*";
  const parts: string[] = [];
  for (let at = 0, end = 0; at < sorted.length; at = end + 1) {
    for (end = at; sorted[end + 1] === sorted[end] + 1; end++);
    parts.push(end - at >= 2 ? `${sorted[at]}-${sorted[end]}` : sorted.slice(at, end + 1).join(","));
  }
  return parts.join(",");
}

/** A schedule as the sheet's choices, or null for one only cron says. */
function planOf(schedule: string): Plan | null {
  const plan: Plan = { repeat: "manual", days: [0, 1, 2, 3, 4, 5, 6], every: 1, minute: 0, hour: 9, date: 1 };
  if (!schedule) return plan;
  const fields = schedule.split(/\s+/);
  const number = (text: string, low: number, high: number) => (/^\d{1,2}$/.test(text) && +text >= low && +text <= high ? +text : null);
  const [minute, hour, date, month, weekday] = fields;
  const [at, days] = [number(minute, 0, 59), daysOf(weekday)];
  if (fields.length !== 5 || at === null || month !== "*") return null;
  const every = hour === "*" ? 1 : Number(hour.match(/^\*\/(\d+)$/)?.[1]);
  if (date === "*" && days && EVERY.includes(every)) return { ...plan, repeat: "hourly", minute: at, every, days };
  const clock = number(hour, 0, 23);
  if (clock === null) return null;
  if (date === "*" && days) return { ...plan, repeat: "daily", minute: at, hour: clock, days };
  const day = number(date, 1, 31);
  return day !== null && weekday === "*" ? { ...plan, repeat: "monthly", minute: at, hour: clock, date: day } : null;
}

/** Sets the sheet's choices to `plan`. */
function showPlan(plan: Plan) {
  repeat = plan.repeat;
  for (const chip of $("routine-days").children) chip.classList.toggle("on", plan.days.includes(Number(chip.dataset.day)));
  $("routine-every").value = String(plan.every);
  $("routine-minute").value = String(plan.minute).padStart(2, "0");
  $("routine-date").value = String(plan.date);
  $("routine-time").value = `${String(plan.hour).padStart(2, "0")}:${String(plan.minute).padStart(2, "0")}`;
}

/** The schedule the sheet's choices make. */
function scheduleOf() {
  const [hour, minute] = ($("routine-time").value || "09:00").split(":").map(Number);
  const within = (input: HTMLInputElement, low: number, high: number) => Math.min(high, Math.max(low, Math.round(Number(input.value)) || low));
  const days = fieldOf([...$("routine-days").children].filter((chip) => chip.classList.contains("on")).map((chip) => Number(chip.dataset.day)));
  const every = Number($("routine-every").value);
  switch (repeat) {
    case "manual":
      return "";
    case "hourly":
      return `${within($("routine-minute"), 0, 59)} ${every === 1 ? "*" : `*/${every}`} * * ${days}`;
    case "daily":
      return `${minute} ${hour} * * ${days}`;
    case "monthly":
      return `${minute} ${hour} ${within($("routine-date"), 1, 31)} * *`;
    case "cron":
      return $("routine-cron").value.trim();
  }
}

/** Changes how often the sheet says it runs. Cron starts from the choices made, and the choices from cron, when they can say it. */
function setRepeat(next: Repeat) {
  if (next === "cron" && repeat !== "cron") $("routine-cron").value = scheduleOf() || "0 9 * * *";
  const plan = repeat === "cron" ? planOf($("routine-cron").value.trim()) : null;
  if (plan) showPlan(plan);
  repeat = next;
  fitRepeat();
}

/** Shows only the choices the chosen repeat takes, and what the schedule they make says. */
function fitRepeat() {
  for (const choice of $("routine-repeat").children) choice.classList.toggle("on", choice.dataset.repeat === repeat);
  const shown: Record<string, Repeat[]> = { "routine-detail": ["hourly", "daily", "monthly", "cron"], "routine-days": ["hourly", "daily"], "routine-each": ["hourly"], "routine-on": ["monthly"], "routine-at": ["daily", "monthly"], "routine-crontab": ["cron"] };
  for (const [id, repeats] of Object.entries(shown)) $(id).hidden = !repeats.includes(repeat);
  preview();
}

/** Says, under the choices, what the schedule they make means and when it runs next, or what is wrong with it. */
async function preview() {
  const at = ++asked;
  let said: string;
  let wrong = false;
  try {
    const { said: words, next } = await send<{ said: string; next: number | null }>("schedule", scheduleOf());
    const coming = next ? ` · next ${when(next, true)}` : repeat === "manual" ? "" : " · never runs";
    said = editing?.paused ? `Paused · ${words}` : words + coming;
  } catch (error) {
    [said, wrong] = [(error as Error).message, true];
  }
  if (at !== asked) return;
  $("routine-next").textContent = said;
  $("routine-next").classList.toggle("wrong", wrong);
}

/** Puts `text` in the prompt in place of what is selected there, as a paragraph of its own. */
function put(text: string) {
  const prompt = $("routine-prompt");
  const { selectionStart: start, selectionEnd: end, value } = prompt;
  const [before, after] = [value.slice(0, start), value.slice(end)];
  // The line breaks that make a blank line between it and the text on either side.
  const lead = before ? "\n".repeat(Math.max(0, 2 - before.match(/\n*$/)![0].length)) : "";
  const tail = after ? "\n".repeat(Math.max(0, 2 - after.match(/^\n*/)![0].length)) : "";
  prompt.setRangeText(lead + text.trim() + tail, start, end, "end");
  prompt.focus();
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
  offerFolders(sessions);
  $("routine-folder").value = editing.folder;
  $("routine-prompt").value = editing.prompt;
  $("routine-prompt").setSelectionRange(editing.prompt.length, editing.prompt.length);
  const plan = planOf(editing.schedule);
  showPlan(plan ?? planOf("")!);
  repeat = plan?.repeat ?? "cron";
  $("routine-cron").value = editing.schedule;
  $("routine-delete").textContent = "Delete";
  renderRoutine();
  fitRepeat();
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
  if (kept) preview();
  const runs = kept?.runs ?? [];
  $("routine-runs").replaceChildren(...runs.map(runRow));
  $("routine-runs").hidden = !runs.length;
}

/**
 * What an agent's reply says, as plain words on one line: its Markdown's
 * marks, links and code taken out, so the start of a reply, which may stop
 * inside a link, reads as text.
 */
function plain(markdown: string) {
  return markdown
    .replace(/!?\[([^\]]*)\](\([^)]*\)?)?/g, "$1")
    .replace(/!?\[([^\]]*)$/, "$1")
    .replace(/(\*\*|__|`|^#+\s*)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A run in the sheet: when it was due, how it went, and what its agent said last. One with a session opens it. */
function runRow(item: Run) {
  const said = plain(item.note ?? "");
  const note = el("span", { className: "note", textContent: said });
  const row = el(
    "li",
    { className: `run ${item.outcome}`, tabIndex: item.session ? 0 : -1, title: said },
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
  const meta = el("span", { className: "meta", textContent: routine.paused ? "Paused" : routine.next ? when(routine.next) : "", title: routine.said ?? "" });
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

for (const choice of $("routine-repeat").children) choice.addEventListener("click", () => setRepeat(choice.dataset.repeat as Repeat));
$("routine-days").replaceChildren(
  ...DAYS.map((name, day) => {
    const chip = button("", name[0], name, () => {
      // A routine runs on one day at least.
      if (!chip.classList.contains("on") || $("routine-days").querySelectorAll(".on").length > 1) chip.classList.toggle("on");
      preview();
    });
    chip.dataset.day = String(day);
    return chip;
  }),
);
for (const id of ["routine-every", "routine-minute", "routine-date", "routine-time", "routine-cron"] as const) $(id).addEventListener("input", preview);

// A file's text goes in the prompt. A skill is a folder whose SKILL.md tells
// an agent how to do something, so the prompt names it and where it is
// instead, and any agent reads it, as it stands at each run.
$("routine-load").addEventListener("click", async () => {
  const path = await choose($("routine-folder").value.trim() || "~", false);
  if (!path) return;
  if (nameOf(path) === "SKILL.md") return put(`Use the \`${nameOf(parentOf(path))}\` skill at \`${path}\`.`);
  const reply = await send<FilesReply>("files", { command: "read", args: { path } }).catch(complain);
  if (reply?.file?.text !== undefined) put(reply.file.text);
  else if (reply) toast(`${nameOf(path)} is not text.`);
});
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
