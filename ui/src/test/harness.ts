// Runs one suite of tests from inside the page and tells of each case as it
// ends. `scripts/test.mjs` gives the suite a made-up world of its own and
// serves the page to a headless browser, or opens the desktop window, and only
// then is this file loaded. A suite is a file of `suites/`, for what a person
// does, or of `perf/`, for how long that takes. Its cases run in the order
// written and build on one another, so the first that fails ends the suite.

import { map, panes, screenText, setWidth, showList, type TermPane, timing } from "../main";
import { $ } from "../shared/dom";

/** The page itself, for the screenshot script. */
export * as app from "../main";

const tauri = window.__TAURI__;
/** The longest a case may take, in milliseconds: one that waits for what never comes fails by then. */
const LONGEST = 60000;
/** A wait this long, in milliseconds, is told to the runner, which shows it when asked where the time went. */
const SLOW = 200;

/** What the running case waited for, and for how long: where a slow case's time went. */
let waits: [what: string, ms: number][] = [];

export async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  waits.push(["a fixed wait", ms]);
}
/** Resolves once the next frame is painted. */
export const painted = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/**
 * Waits for `test` to hold, by the clock: a window out of sight gets slow
 * timers, which a count of tries would stretch. `what` names what is waited
 * for, and as a function it can tell what was there in its place.
 */
export async function until<Found>(what: string | (() => string), test: () => Found | Promise<Found>, ms = 10000): Promise<NonNullable<Found>> {
  const named = () => (typeof what === "string" ? what : what());
  for (const began = performance.now(); performance.now() < began + ms; await new Promise((resolve) => setTimeout(resolve, 20))) {
    const found = await test();
    if (!found) continue;
    waits.push([named(), performance.now() - began]);
    return found as NonNullable<Found>;
  }
  throw new Error(`timed out waiting for ${named()}`);
}

/** Waits until `read` has answered the same for `ms`, as a count that has stopped growing. */
export async function steady(what: string, read: () => unknown, ms = 200) {
  let [last, since] = [read(), performance.now()];
  await until(`${what} to settle`, () => {
    const now = read();
    if (now !== last) [last, since] = [now, performance.now()];
    return performance.now() - since >= ms;
  });
}

export function expect(holds: unknown, otherwise: string): asserts holds {
  if (!holds) throw new Error(otherwise);
}

const cases: { name: string; run: () => unknown }[] = [];
/** What readies the page for the suite's first case. */
let ready: (() => unknown) | undefined;
/** What the running case measured, in the order noted, which its report carries, each with the most it is allowed. */
let figures: [name: string, value: number, allowed: number | null][] = [];

/** Adds a case to the suite being loaded. It passes unless it throws. */
export function test(name: string, run: () => unknown) {
  cases.push({ name, run });
}

/** Has `run` ready the page before the suite's first case, as by making the map its cases start from. */
export function before(run: () => unknown) {
  ready = run;
}

/** What a figure is allowed is multiplied by this, which the runner sets for a slower machine. */
const slack = Number(new URLSearchParams(location.search).get("budget") ?? 1);

/**
 * Notes a figure the running case measured, named with its unit as `ms median`
 * or `elements`, for the report. A case with a figure over what it is
 * `allowed` fails once it has ended.
 */
export function note(name: string, value: number, allowed = Infinity) {
  figures.push([name, Math.round(value), Number.isFinite(allowed) ? allowed * slack : null]);
}

/**
 * Adds a case that times `operation`, `repeat` times, each to the frame
 * painted after it unless it `paints` nothing, and watches every frame
 * meanwhile. It notes the median, which may be up to `budget`, and the longest
 * gap between frames, up to `frame`, in milliseconds.
 */
export function measure(name: string, operation: (round: number) => unknown, { repeat = 1, budget = Infinity, frame = Infinity, paints = true } = {}) {
  test(name, async () => {
    const times: number[] = [];
    let worst = 0;
    for (let round = 0; round < repeat; round++) {
      let [last, watching] = [performance.now(), true];
      const watch = (now: number) => {
        worst = Math.max(worst, now - last);
        last = now;
        if (watching) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      const began = performance.now();
      await operation(round);
      if (paints) await painted();
      times.push(performance.now() - began);
      watching = false;
      // Work the operation left for later finishes before the next.
      if (paints) await sleep(120);
    }
    note("ms median", times.sort((a, b) => a - b)[Math.floor(times.length / 2)], budget);
    if (paints) note("ms worst frame", worst, frame);
  });
}

/** Tells the runner of a case that ended, or of the suite's end, which the program showing the page prints. */
const report = (event: object) =>
  tauri ? tauri.core.invoke("tested", { event }) : fetch("/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(event) }).catch(() => {});

/** The requests the page sent the core that are not answered yet, each with when it was sent. */
const asking = new Map<number, [to: RequestInfo | URL, request: RequestInit | undefined, since: number]>();
/** The requests of the running case that the core refused or that never reached it, each with why. */
const refused: string[] = [];

/** A request to the core in a few words: its route, its command and the pane it is about. */
function named(to: RequestInfo | URL, request?: RequestInit) {
  const { command = "", args } = typeof request?.body === "string" ? JSON.parse(request.body) : {};
  return `${String(to).slice(1)} ${command} ${args?.pane ?? ""}`.trim();
}

/** Follows the page's requests to the core, which a browser sends with `fetch`, so that a case that fails tells which it still waited on. */
function follow() {
  const { fetch } = window;
  let sent = 0;
  window.fetch = async (to, request) => {
    const id = sent++;
    asking.set(id, [to, request, performance.now()]);
    try {
      const reply = await fetch(to, request);
      if (!reply.ok) void reply.clone().json().then((body) => refused.push(`${named(to, request)}: ${body.error}`), () => refused.push(named(to, request)));
      return reply;
    } catch (error) {
      refused.push(`${named(to, request)}: ${(error as Error).message}`);
      throw error;
    } finally {
      asking.delete(id);
    }
  };
}

/**
 * What the page showed as a case failed, which usually says why: its message
 * to the person, the last line of each open tab, the start of the side
 * panel's view, and the requests the core refused or has not answered.
 */
function showed() {
  const said = $("toast").hidden ? "" : `, and the page said "${$("toast").firstChild!.textContent}"`;
  const last = (text = "") => text.trimEnd().split("\n").at(-1)!.trim().slice(-100);
  // A chat's last row, or a terminal's last line.
  const tabs = (panes as TermPane[]).map((pane) => `${pane.title.textContent} "${last(pane.reads ? pane.chat?.node.querySelector<HTMLElement>(".column")?.innerText : screenText(pane))}"`);
  const view = document.querySelector<HTMLElement>("#side-boards .side-board:not([hidden]) .view:not([hidden])");
  const beside = view ? `, beside them "${view.innerText.trim().replace(/\s+/g, " ").slice(0, 160)}"` : "";
  const unanswered = [...asking.values()].map(([to, request, since]) => `${named(to, request)} for ${Math.round(performance.now() - since)} ms`);
  const core = `${refused.length ? `, the core refused ${refused.slice(-3).join("; ")}` : ""}${unanswered.length ? `, and has not answered ${unanswered.join(", ")}` : ""}`;
  return `${said}${tabs.length ? `, with the tabs ${tabs.join(", ")}` : ""}${beside}${core}`;
}

/** Readies the page for cases: nothing of the person's disturbs them, and nothing they do outlasts them. */
function prepare() {
  // A made-up pointer cannot be captured, and a glide would move the map
  // while the next case aims at it.
  Element.prototype.setPointerCapture = () => {};
  map.still = true;
  // A Mac may ask for less motion, as GitHub's do, which would stop the marks some cases watch.
  for (const sheet of document.styleSheets) {
    const rules = [...sheet.cssRules];
    for (let at = rules.length - 1; at >= 0; at--) if ((rules[at] as CSSMediaRule).conditionText?.includes("prefers-reduced-motion")) sheet.deleteRule(at);
  }
  // The window opens on someone's desk. Their own pointer, wheel and keys are
  // kept out of the page, so a stray move cannot disturb a case: a terminal
  // follows the mouse itself, apart from the pointer, and a tooltip takes the
  // title of whatever the pointer rests on.
  const theirs = ["pointerover", "pointerout", "pointerenter", "pointerleave", "pointerdown", "pointermove", "pointerup", "mousedown", "mousemove", "mouseup", "mouseover", "mouseout", "mouseenter", "mouseleave", "click", "dblclick", "wheel", "keydown"];
  for (const type of theirs) {
    window.addEventListener(type, (event) => event.isTrusted && event.stopImmediatePropagation(), true);
  }

  // The cases move the map and hide the list, which must not replace what the
  // person left. They start from the list showing, whatever was left.
  Storage.prototype.setItem = () => {};
  follow();
  showList(true);
  setWidth("list");
  setWidth("panel");
}

const suites = import.meta.glob(["./suites/*.ts", "./perf/*.ts"]);

/** Runs the suite `name`, such as `suites/map`: each case in turn, reported as it ends, up to the first that fails. */
export async function run(name: string) {
  prepare();
  // The suites run with ADE's waits shortened, and each case that tests one waits it out. The measures keep them.
  if (name.startsWith("suites/")) Object.assign(timing, { quiet: 600, linger: 400, settle: 800, grace: 600, side: 400, chat: 400, click: 0 });
  // An error nobody caught fails the case it happened under.
  const uncaught: string[] = [];
  window.addEventListener("error", (event) => uncaught.push(event.message));
  window.addEventListener("unhandledrejection", (event) => uncaught.push(String(event.reason)));
  // Out of sight, a window gets slow timers and its monitor reads nothing, so a case that failed there says so.
  let unseen = document.hidden;
  document.addEventListener("visibilitychange", () => (unseen ||= document.hidden));

  try {
    const load = suites[`./${name}.ts`];
    expect(load, `no suite is called ${name}`);
    await load();
    expect(cases.length, "the suite has no case");
  } catch (error) {
    cases.length = 0;
    test("the suite loads", () => Promise.reject(error));
  }

  await report({ cases: cases.length });
  for (const [at, { name, run }] of cases.entries()) {
    if (document.hidden) await until("the window in sight", () => !document.hidden).catch(() => {});
    [figures, waits, refused.length] = [[], [], 0];
    const began = performance.now();
    let [error, late]: [string | undefined, number] = [undefined, 0];
    try {
      const tried = (async () => {
        if (!at) await ready?.();
        await run();
      })();
      await Promise.race([tried, new Promise((_, reject) => (late = window.setTimeout(reject, LONGEST, new Error(`it took over ${LONGEST / 1000} s`))))]);
      expect(!uncaught.length, `an error nobody caught: ${uncaught.join("; ")}`);
      const over = figures.filter(([, value, allowed]) => allowed !== null && value > allowed).map(([name, value, allowed]) => `${value} ${name}, over the ${allowed} allowed`);
      expect(!over.length, over.join("; "));
    } catch (thrown) {
      // An error nobody caught is often why something else was then waited for in vain.
      const first = uncaught.length && !(thrown as Error).message.includes(uncaught[0]) ? `, after an error nobody caught: ${uncaught[0]}` : "";
      error = `${(thrown as Error).message}${first}${showed()}${unseen ? ", with the window out of sight meanwhile" : ""}`;
    }
    clearTimeout(late);
    const slow = waits.filter(([, ms]) => ms >= SLOW).map(([what, ms]) => [what, Math.round(ms)]);
    await report({ name, ms: Math.round(performance.now() - began), error, figures: figures.length ? figures : undefined, waits: slow.length ? slow : undefined });
    [uncaught.length, unseen] = [0, document.hidden];
    if (error) return report({ done: { failed: true } });
  }
  await report({ done: { failed: false } });
}
