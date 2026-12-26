// Times the interface's common operations from inside the page and reports
// them. `scripts/perf.sh` serves the page to a headless browser, or opens the
// real desktop window, on made-up records, and only then is this file loaded.
// Each operation is timed to the frame painted after it, and the longest gap
// between frames while it ran is its worst frame.

import { map, panes, send, show, showList, state, type TermPane } from "../main";
import { activate, closePane, openSession, openShell, showPane } from "../app/panes";
import { run as refresh } from "../app/snapshot";
import { choices } from "../app/state";
import type { Session } from "../shared/types";

const tauri = window.__TAURI__;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Resolves once the next frame is painted. */
const painted = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function until<Found>(what: string, test: () => Found, ms = 20000): Promise<NonNullable<Found>> {
  for (const deadline = performance.now() + ms; performance.now() < deadline; await sleep(20)) {
    const found = test();
    if (found) return found as NonNullable<Found>;
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Every operation's times, in milliseconds, and its worst frame. */
const results = new Map<string, { times: number[]; worst: number }>();

/**
 * Times `operation` `repeat` times, to the frame painted after it unless it
 * is the core's and draws nothing, watching every frame meanwhile.
 */
async function time(name: string, operation: (round: number) => unknown, repeat = 1, paints = !name.startsWith("core:")) {
  const result = results.get(name) ?? { times: [], worst: 0 };
  results.set(name, result);
  for (let round = 0; round < repeat; round++) {
    let last = performance.now();
    let watching = true;
    const watch = (now: number) => {
      result.worst = Math.max(result.worst, now - last);
      last = now;
      if (watching) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    const began = performance.now();
    await operation(round);
    if (paints) await painted();
    result.times.push(performance.now() - began);
    watching = false;
    await sleep(120); // Lets work the operation left for later finish before the next.
  }
}

/** The page's size now: elements, and the script heap where the browser tells it. */
function size() {
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  return { elements: document.getElementsByTagName("*").length, heap: heap === undefined ? null : Math.round(heap / 1048576) };
}

/** Asks the browser to collect garbage, where it lets the page. */
const collect = async () => {
  (window as Window & { gc?: () => void }).gc?.();
  await sleep(300);
};

const sessionTitled = (start: string) => state.snapshot.sessions.find((session) => session.title?.startsWith(start)) as Session;

/** Opens `session` as a chat and waits for its rows. */
async function openChat(session: Session) {
  await openSession(session, "tab", true);
  const pane = panes.find((pane) => pane.key === `${session.agent}/${session.id}`) as TermPane;
  await until("the chat's rows", () => pane.chat?.node.querySelector(".scroll > * > *"));
  return pane;
}

export async function run() {
  Storage.prototype.setItem = () => {};
  map.still = true;
  choices.wakesOn = "typed"; // A chat read here starts no agent.
  showList(true);
  const sizes: [string, ReturnType<typeof size>][] = [];
  await until("the sessions", () => state.snapshot.sessions.length > 0);
  const started = performance.now();
  const [loaded] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  results.set("load the page", { times: [loaded.loadEventEnd], worst: 0 });
  sizes.push(["started", size()]);

  // The core's answers, as the page asks for them.
  const claude = sessionTitled("Session 0:");
  const codex = sessionTitled("Codex 0:");
  await time("core: refresh the map", () => refresh("refresh"), 5);
  await time("core: usage", () => send("usage", {}), 3);
  await time("core: limits", () => send("limits", { ask: false }), 3);
  await time("core: search", () => send("search", { text: "flushes in order" }), 3);
  for (const session of [claude, codex]) {
    await time(`core: read a long ${session.agent} chat`, () => send("chat", { command: "read", args: { session: { agent: session.agent, id: session.id } } }), 3);
  }

  // Opening chats and shells, then moving between them.
  const long = await (async () => {
    let pane: TermPane | undefined;
    await time("open a long chat", async () => (pane = await openChat(claude)));
    return pane!;
  })();
  await time("open a long Codex chat", () => openChat(codex));
  for (const start of ["Session 1:", "Session 2:", "Session 7:"]) await time("open a chat", () => openChat(sessionTitled(start)));
  for (let n = 0; n < 4; n++) {
    await time("open a shell", async () => {
      const pane = await openShell(null);
      await until("the shell", () => pane?.node.querySelector(".xterm-screen"));
    });
  }
  await sleep(1000);
  sizes.push(["7 chats and shells open", size()]);

  const open = [...panes];
  await time("switch tabs", (round) => {
    const pane = open[round % open.length];
    showPane(pane);
    activate(pane);
  }, open.length * 3);
  showPane(long);
  await time("switch to the map and back", async () => {
    show("map");
    await painted();
    show("shell");
  }, 4);
  await time("open the monitor and back", async () => {
    show("monitor");
    await painted();
    show("shell");
  }, 3);
  await time("hide and show the list", async () => {
    showList(false);
    await painted();
    showList(true);
  }, 4);

  // A page beside the long chat, and its Servers menu, which asks the core whether each server runs.
  const panel = document.getElementById("side")!;
  const toggle = () => document.querySelector<HTMLElement>(".side-toggle")!.click();
  const page = async () => {
    document.getElementById("side-add")!.click();
    [...document.querySelectorAll<HTMLElement>(".side-menu .item")].find((item) => item.querySelector(".label")?.textContent === "Browser")!.click();
    await until("the page's tab", () => panel.querySelector(".page-view:not([hidden])"));
  };
  toggle();
  await time("open and close a page's tab", async () => {
    await page();
    await painted();
    document.querySelector<HTMLElement>("#side-tabs .tab .close")!.click();
  }, 3);
  await page();
  await time("open the Servers menu", async () => {
    panel.querySelector<HTMLElement>(".page-view:not([hidden]) [aria-label=Servers]")!.click();
    await until("the menu", () => document.querySelector(".side-menu"));
    await painted();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  }, 3);
  document.querySelector<HTMLElement>("#side-tabs .tab .close")!.click();
  toggle();

  // A turn's stirring mark, moved by the page's frames, costs a frame nothing.
  const column = long.chat!.node.querySelector<HTMLElement>(".column")!;
  const mark = column.lastElementChild!.appendChild(Object.assign(document.createElement("div"), { className: "activity", innerHTML: '<span class="stir"><i></i><i></i><i></i></span><span class="doing">Working</span>' }));
  await time("a second with a mark turning", () => sleep(1000), 3);
  mark.remove();

  // Reading back through the long chat, what is read stays still over the
  // frames after, as rows above take their height and the turns before come;
  // then a screen at a time, timed, and down again.
  const scroll = long.chat!.node.querySelector<HTMLElement>(".scroll")!;
  // Each flick glides up three screens, 100 px a frame as a trackpad's glide goes, then rests. A row in view
  // moves each frame by as much as the view scrolled and no more; a view the chat moves while it glides is
  // one WebKit stops gliding, so those frames are counted.
  let moved = 0; // How far what was read moved by itself, in pixels.
  let moves = 0; // The frames the chat moved the view while it glided.
  let glided = 0; // The frames it glided.
  // What a frame paints is read once its layout and the chat's own scroll anchor have run: in a size watcher
  // made after the chat's, which runs after it, on a mark that changes size at every frame.
  const tick = document.body.appendChild(Object.assign(document.createElement("div"), { style: "position: fixed; left: -10px; width: 1px; height: 1px" }));
  let painting: (() => void) | null = null;
  const ticker = new ResizeObserver(() => painting?.());
  ticker.observe(tick);
  const atPaint = () => new Promise<void>((done) => {
    const late = setTimeout(() => ((painting = null), done()), 200);
    painting = () => ((painting = null), clearTimeout(late), done());
    requestAnimationFrame(() => (tick.style.width = tick.style.width === "1px" ? "2px" : "1px"));
  });
  const inView = () => {
    const top = scroll.getBoundingClientRect().top;
    return [...column.querySelectorAll(":scope > .rows:not(.far) > *")].find((child) => child.getBoundingClientRect().top >= top);
  };
  /** Scrolls up by `by`, or rests with 0, and sees what the frame painted. */
  const step = async (by: number) => {
    const row = inView();
    const at = row?.getBoundingClientRect().top ?? 0;
    const from = scroll.scrollTop;
    const went = Math.min(by, from);
    if (went) scroll.scrollTop = from - went;
    await atPaint();
    if (!row?.isConnected) return;
    moved = Math.max(moved, Math.abs(row.getBoundingClientRect().top - (at + went)));
    if (!by) return;
    glided++;
    if (Math.abs(scroll.scrollTop - (from - went)) > 0.5) moves++;
  };
  scroll.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
  // The way up starts twelve screens from the top of what was first read, as the scroll bar goes there: rows
  // there were never drawn, the turns before come soon, and the whole way would take a minute more.
  scroll.scrollTop = 12 * scroll.clientHeight;
  await sleep(300);
  for (let flick = 0; flick < 40 && scroll.scrollTop > 0; flick++) {
    for (let frame = 0; frame < 30 && scroll.scrollTop > 0; frame++) await step(100);
    for (let frame = 0; frame < 25; frame++) await step(0);
  }
  ticker.disconnect();
  tick.remove();
  scroll.scrollTop = scroll.scrollHeight;
  await sleep(300);
  await time("scroll a long chat a screen", (round) => {
    scroll.scrollTop += (round < 30 ? -1 : 1) * scroll.clientHeight;
  }, 60);

  // Typing in its composer.
  const box = long.chat!.node.querySelector<HTMLTextAreaElement>("textarea")!;
  box.focus();
  await time("type a key in a chat", (round) => {
    box.value += "Measuring how the composer keeps up"[round % 35];
    box.dispatchEvent(new InputEvent("input", { bubbles: true, data: "x", inputType: "insertText" }));
  }, 70);
  box.value = "";
  box.dispatchEvent(new Event("input", { bubbles: true }));

  // Closing them all hands back what they held.
  await time("close a pane", () => closePane(panes.at(-1)!), panes.length);
  await collect();
  sizes.push(["all closed", size()]);
  // Opening and closing the long chat again holds no more than before.
  for (let n = 0; n < 3; n++) closePane(await openChat(claude));
  await collect();
  sizes.push(["long chat opened and closed 3 times", size()]);

  const median = (times: number[]) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
  const ms = (value: number) => `${Math.round(value)}`.padStart(6);
  const lines = ["operation                                   median   worst frame   runs"];
  for (const [name, { times, worst }] of results) lines.push(`${name.padEnd(42)}${ms(median(times))} ms${ms(worst)} ms${String(times.length).padStart(7)}`);
  lines.push("", "page                                   elements  script heap");
  for (const [when, { elements, heap }] of sizes) lines.push(`${when.padEnd(38)}${String(elements).padStart(9)}  ${heap === null ? "-" : `${heap} MB`}`);
  lines.push("", `reading up a long chat moved what was read ${Math.round(moved)} px at worst, and the view itself in ${moves} of ${glided} gliding frames`);
  lines.push("", `${state.snapshot.sessions.length} sessions, run took ${Math.round((performance.now() - started) / 1000)} s`);
  const summary = Object.fromEntries([...results].map(([name, { times, worst }]) => [name, { median: Math.round(median(times)), worst: Math.round(worst) }]));
  const outcome = { report: `${lines.join("\n")}\nJSON ${JSON.stringify({ operations: summary, sizes: Object.fromEntries(sizes), moved: Math.round(moved), moves, glided })}`, failed: false };
  if (tauri) await tauri.core.invoke("selftest_done", outcome);
  else await fetch("/selftest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(outcome) });
}
