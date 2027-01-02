// The page as a suite drives it: what it shows, read as a person would read
// it, and a pointer and a keyboard to act on it with. The fixtures these
// name, such as the sessions Alpha and Beta, are `scripts/test/worlds.mjs`'s.

import { openSession } from "../app/panes";
import { run as ask } from "../app/snapshot";
import { choices, keyOf, refOf } from "../app/state";
import { map, panes, screenText, send, state, type TermPane } from "../main";
import { $ } from "../shared/dom";
import { mac } from "../shared/keys";
import { closeMenu } from "../shared/menu";
import type { FilesReply, Session, Snapshot } from "../shared/types";
import { coreOf } from "../terminal/xterm";
import { EditorView } from "@codemirror/view";
import type { ILink, Terminal } from "@xterm/xterm";
import { expect, sleep, until } from "./harness";

export const SCROLL_BAR = 14; // The width xterm keeps free for a terminal's scroll bar.

/** What a chat's agent runs with, as its composer names it: model, effort and mode. */
export const runsWith = (chat: HTMLElement) => [...all(".options .setting", chat), ...all(".modes .setting", chat)].map((option) => [...option.children].map((part) => part.textContent).join()).join();


/** The first element in `within` that matches, which a step expects to be there. */
export function one<Tag extends keyof HTMLElementTagNameMap>(selector: Tag, within?: ParentNode): HTMLElementTagNameMap[Tag];
export function one<Found extends Element = HTMLElement>(selector: string, within?: ParentNode): Found;
export function one(selector: string, within: ParentNode = document) {
  const found = within.querySelector(selector);
  if (!found) throw new Error(`nothing on the page matches ${selector}`);
  return found;
}

/** Every element in `within` that matches. */
export const all = <Found extends Element = HTMLElement>(selector: string, within: ParentNode = document) => [...within.querySelectorAll<Found>(selector)];

/**
 * Waits for `test` to hold of a pane that shows what its program drew: ADE
 * holds that back after a change of size, and the terminal has taken it, and
 * put the reader back, only a moment after nothing is held.
 */
export async function redrawn(pane: TermPane, what: string, test: () => unknown) {
  await until(what, () => !pane.held && test());
  await new Promise<void>((resolve) => pane.term.write("", resolve));
}

/** The pane opened last. */
export const newest = () => panes.at(-1) as TermPane;
/** Splits the active pane's group with a shell, right or down, from its strip's + menu. */
export function split(way: "right" | "down") {
  one(".add", state.active!.node.closest(".group")!).click();
  all(".side-menu.new-tab .item").find((item) => one(".label", item).textContent === `Split ${way}`)!.click();
}
/** The tabs of the side panel on screen, their names, and the one in front. */
export const sideTabs = () => all("#side-tabs .tab");
export const sideNames = () => sideTabs().map((tab) => one(".title", tab).textContent).join();
export const sideFront = () => document.querySelector<HTMLElement>("#side-tabs .tab.front");
export const sideFrontName = () => sideFront()?.querySelector(".title")?.textContent;
/** The body of the tab in front of the side panel on screen. */
export const VIEW = "#side-boards .side-board:not([hidden]) .view:not([hidden])";
export const inView = <Found extends HTMLElement = HTMLElement>(selector: string) => one(`${VIEW} ${selector}`) as Found;
/** The tabs the command center offers, and the one Return would take. */
export const offeredTabs = () => {
  const title = (row: Element) => one(".title", row).textContent;
  return `${all(".choice", $("commands-list")).map(title).join()} > ${all(".choice.on", $("commands-list")).map(title).join()}`;
};
/** Asks for the open tabs of the middle, or with `beside` of the board beside it, and answers what is offered. */
export const goTo = (beside = false) => (key("p", { metaKey: true, altKey: beside }), offeredTabs());
export const take = () => key("Enter");
/** Presses a tab, which brings it forward. */
export const press = (tab: Element) => tab.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
/** Shows the side panel, or hides it, by its toggle. */
export function side(shown = true) {
  if ($("side").hidden === shown) one(".side-toggle").click();
}
/** Opens a tab of the side panel from its + menu. */
export function sideAdd(label: string) {
  side();
  $("side-add").click();
  choose(label);
}
/** Closes every tab of the side panel on screen, and hides it. */
export function sideClear() {
  while (sideTabs().length) one(".close", sideTabs()[0]).click();
  side(false);
}
/** The pane opened last of those titled `title`. */
export const paneTitled = (title: string) => panes.findLast((pane) => pane.title.textContent === title)!;
/** The pane in front of its group, the first if several show. */
export const onTop = () => panes.find((pane) => !pane.node.hidden);

/** Opens what a right click on `node` offers. */
export const rightClick = (node: Element) => node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 90, clientY: 200 }));
/** Clicks the item of the open menu that says `label`. */
export const choose = (label: string) => all(".side-menu .item").find((node) => node.querySelector(".label")!.textContent === label)!.click();
/** Opens a shell from the sessions' own +, which offers a session or a shell. */
export function newShell() {
  $("new-session").click();
  choose("New shell");
}
/** A list's sign on the rail. */
export const sign = (name: string) => one(`#rail-lists [data-list="${name}"]`);
export const hostNames = () => all("#host-list .host .title").map((title) => title.textContent);
/** Whether the column beside the rail shows the list `name`, its sign lit. */
export const listed = (name: string) => state.listed && $("list").dataset.list === name && sign(name).classList.contains("on") && all("#rail-lists .on").length === 1;
/** What the open menu offers, in its order. */
export const offered = () => all(".side-menu .item .label").map((node) => node.textContent).join();

// Reading the page. The map is one canvas, so its domains are read from what
// the page was told to draw, and one step checks that they are in fact painted.

export const domain = (name: string) => state.snapshot.domains.find((item) => item.name === name);
export const count = (name: string) => domain(name)?.sessions.length ?? 0;
export const links = () => state.snapshot.links.length;
export const toast = () => ($("toast").hidden ? "" : $("toast").firstChild!.textContent!);
export const terminal = () => screenText(0);
export const onScreen = () => document.querySelectorAll(".pane:not([hidden])").length;
export const titles = (list: string) => all(".title", $(list)).map((node) => node.textContent);
export const row = (list: string, title: string) =>
  [...$(list).children].find((node) => node.querySelector<HTMLElement>(".title")?.textContent === title);
export const snapshot = () => send<Snapshot>("map", { command: "snapshot" });

/** Unfolds every domain in the list, as its button does. */
export function unfoldTree() {
  if ($("fold-tree").title.startsWith("Unfold")) $("fold-tree").click();
}

/** A session's row in the domain tree, and the sessions the tree shows, each once. */
export function leaf(title: string) {
  unfoldTree();
  const found = all(".leaf", $("tree")).find((node) => one(".title", node).textContent === title);
  if (!found) throw new Error(`the tree has no row for ${title}`);
  return found;
}

export function leaves() {
  unfoldTree();
  return [...new Set(all(".leaf .title", $("tree")).map((node) => node.textContent))];
}

export const treeRow = (title: string) => [...$("tree").children].find((node) => one(".title", node).textContent === title);

/** A domain on the map or an element on the page, if the step found it. */
export type Place = { x: number; y: number } | Element | undefined;

/** Middle of a domain on the map, or of an element on the page. */
export function centre(thing: Place) {
  if (!thing) throw new Error("nothing to point at");
  if (!(thing instanceof Element)) return map.toScreen(thing.x, thing.y);
  const box = thing.getBoundingClientRect();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

// Acting on the page as a pointer and keyboard would

export function pointer(target: Element, type: string, [x, y]: number[], more = {}) {
  const event = { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1, ...more };
  target.dispatchEvent(new PointerEvent(type, event));
}

/** Puts two fingers on `box` at a point of the window: `to` spreads them to so many times as far apart, and `end` lifts them. */
export function pinch(box: Element, at: { clientX: number; clientY: number }) {
  let last = 1;
  const tell = (type: string, scale: number) => box.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, ...at }), { scale }));
  const webkit = "GestureEvent" in window;
  // Elsewhere than in WebKit a pinch is the wheel turned with Control held, by how much the fingers spread.
  const turn = (by: number) => box.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 * Math.log(by), ...at }));
  if (webkit) tell("gesturestart", 1);
  return {
    to(scale: number) {
      if (webkit) tell("gesturechange", scale);
      else turn(scale / last);
      last = scale;
    },
    end: () => (webkit ? tell("gestureend", last) : turn(1)),
  };
}

/** Drags what is shown in `box` by the pointer, `by` pixels across and down, and lets go, as a click tells of too. */
export function dragBy(box: Element, [x, y]: number[]) {
  const from = centre(box);
  const on = one(".picture-sheet", box);
  pointer(on, "pointerdown", from);
  for (const part of [0.5, 1]) pointer(on, "pointermove", [from[0] + x * part, from[1] + y * part]);
  pointer(on, "pointerup", [from[0] + x, from[1] + y]);
  on.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: from[0] + x, clientY: from[1] + y }));
}

export async function clickDomain(name: string) {
  pointer($("map"), "pointerdown", centre(domain(name)));
  pointer($("map"), "pointerup", centre(domain(name)));
  await until(`the panel for ${name}`, () => $("domain-name").value === name);
}

/** Presses on one domain, moves to another and lets go. */
export async function drag(from: Place, to: Place, more?: PointerEventInit) {
  const [a, b] = [centre(from), centre(to)];
  pointer($("map"), "pointerdown", a, more);
  pointer($("map"), "pointermove", [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], more);
  pointer($("map"), "pointermove", b, more);
  pointer($("map"), "pointerup", b, more);
  await sleep(300);
}

/** Double-clicks the map at a fraction `x` across and `y` down the window. */
export function doubleClickMap(x: number, y: number) {
  const at = { bubbles: true, clientX: innerWidth * x, clientY: innerHeight * y };
  $("map").dispatchEvent(new MouseEvent("dblclick", at));
}

export async function enterName(text: string) {
  await until("the name box", () => !$("namer").hidden);
  $("namer-input").value = text;
  $("namer").requestSubmit();
}

/** Carries `node` by the pointer to a screen point and lets go. */
export async function carryTo(node: Element, [x, y]: number[]) {
  const from = centre(node);
  pointer(node, "pointerdown", from);
  for (const step of [0.3, 0.7, 1]) {
    pointer(document.body, "pointermove", [from[0] + (x - from[0]) * step, from[1] + (y - from[1]) * step]);
  }
  pointer(document.body, "pointerup", [x, y]);
  await sleep(100);
}

export async function giveName(text: string) {
  await enterName(text);
  await until(`the domain ${text}`, () => domain(text));
}

export async function addRootDomain(text: string, x: number, y: number) {
  doubleClickMap(x, y);
  await giveName(text);
}

/**
 * Presses a key, with the code a keyboard gives it, such as `KeyB` or
 * `Digit1`. False when the page took the press, so nothing else acts on it.
 */
export function key(name: string, more?: KeyboardEventInit) {
  const code = /^\d$/.test(name) ? `Digit${name}` : /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : name;
  const event = { key: name, code, bubbles: true, cancelable: true, ...more };
  return (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", event));
}

/** The links xterm.js finds on `row` of a terminal, counted from 1. */
export async function linksOn(term: Terminal, row: number) {
  const provider = coreOf(term)._linkProviderService.linkProviders.at(-1)!;
  return (await new Promise<ILink[] | undefined>((done) => provider.provideLinks(row, done))) ?? [];
}

/** Points at `link` in a terminal and clicks it with ⌘ held, and with `more` keys. Answers with what the program was sent meanwhile. */
export async function clickLink(term: Terminal, link: ILink, more: MouseEventInit = {}) {
  const screen = coreOf(term).screenElement;
  const box = screen.getBoundingClientRect();
  const cell = coreOf(term)._renderService!.dimensions!.css!.cell!;
  const at = { clientX: box.left + (link.range.start.x + 0.5) * cell.width, clientY: box.top + (link.range.start.y - term.buffer.active.viewportY - 0.5) * cell.height, bubbles: true };
  const sent: string[] = [];
  const heard = term.onData((data) => sent.push(data));
  screen.dispatchEvent(new MouseEvent("mousemove", at));
  await until("the link under the pointer", () => coreOf(term).linkifier?.currentLink?.link.text === link.text);
  screen.dispatchEvent(new MouseEvent("mousedown", { ...at, metaKey: mac, ctrlKey: !mac, button: 0, ...more }));
  heard.dispose();
  return sent.join("");
}

/** The editor open in the side panel. */
export const sideEditor = () => EditorView.findFromDOM(one(`${VIEW} .cm-editor`))!;
export const files = (command: string, args: object) => send<FilesReply>("files", { command, args });
/** What the file at `path` holds on disk. */
export const onDisk = async (path: string) => (await files("read", { path })).file?.text;

/** Types `data` into a terminal's text area, as a keyboard's text comes. */
export const typeIn = (area: Element, data: string) => area.dispatchEvent(new InputEvent("input", { data, inputType: "insertText", bubbles: true }));

/** What a chat's agent asks on its composer, if it asks. */
export const asked = (chat: HTMLElement) => chat.querySelector<HTMLElement>(".dock .ask");
/** The answers a chat's ask offers, in their order. */
export const answers = (chat: HTMLElement) => all(".choices button", asked(chat)!).map((choice) => choice.textContent).join();
/** What a chat's usage menu says is used of `name`, read from the menu, which then closes. */
export async function usageOf(chat: HTMLElement, name: string) {
  one(".ring", chat).click();
  const row = await until(`the ${name} row`, () => all(".usage-menu .quota").find((row) => one(".label", row).textContent === name));
  const used = one(".used", row).textContent;
  closeMenu();
  return used;
}

/**
 * What a chat's Context row tells its agent loaded, each list unfolded to
 * its rows by name, or what the row says in their place. The usage menu is
 * opened for it and closed after.
 */
export async function loadedOf(chat: HTMLElement) {
  one(".ring", chat).click();
  const context = await until("the Context row", () => document.querySelector<HTMLDetailsElement>(".usage-menu .context"));
  const lists = all<HTMLDetailsElement>(".loaded", context);
  for (const fold of [context, ...lists]) if (!fold.open) one("summary", fold).click();
  const line = (row: Element) => [...row.children].filter((part) => !part.classList.contains("where")).map((part) => part.textContent).filter(Boolean).join(" ");
  const told = lists.map((list) => `${line(one("summary", list))}: ${all(".row", list).map(line).join(", ")}`).join("; ");
  closeMenu();
  return told || one(".fills", context).textContent;
}

/** Clicks the choice of a chat's ask that says `label`: a button, or an option of a question, which is then submitted. */
export function answer(chat: HTMLElement, label: string) {
  const option = all(".option .label", asked(chat)!).find((choice) => choice.textContent === label);
  if (!option) return all(".choices button", asked(chat)!).find((choice) => choice.textContent === label)!.click();
  option.closest("button")!.click();
  one<HTMLButtonElement>(".choices button.primary", asked(chat)!).click();
}
/** Types `text` into a chat's composer and sends it with ⏎. */
export function tell(chat: HTMLElement, text: string) {
  const box = one("textarea", chat) as HTMLTextAreaElement;
  box.value = text;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
}

/**
 * Holds every `command` sent down `route` back by `ms`, as a busy machine
 * does, until the function answered is called. The window sends its requests
 * another way, and none is held there.
 */
export function slow(route: string, command: string, ms: number) {
  const { fetch } = window;
  window.fetch = async (to, request) => {
    if (to === `/${route}` && JSON.parse(String(request?.body)).command === command) await sleep(ms);
    return fetch(to, request);
  };
  return () => void (window.fetch = fetch);
}

/** Has the core answer each picture of a chat's rows with a plain one, as wide and tall as `size` says, until what it gives is called. */
export function pictured(size: (row: string, nth: number) => number[]) {
  const { fetch } = window;
  window.fetch = async (to, request) => {
    const asked = to === "/chat" && JSON.parse(String(request?.body));
    if (!asked || asked.command !== "picture") return fetch(to, request);
    const [width, height] = size(asked.args.row, asked.args.nth);
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const [, data] = canvas.toDataURL().split(",");
    return Response.json({ picture: { kind: "image/png", data } });
  };
  return () => void (window.fetch = fetch);
}

/** Opens New session here, chooses `agent` and starts a session named `name`. */
async function startWith(agent: string, name: string) {
  $("start-here").click();
  await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
  [...$("starter-agent").children].find((option) => option.textContent === agent)!.click();
  $("starter-name").value = name;
  $("starter").requestSubmit();
}

/**
 * Starts a session of `agent`, which `program` runs, and follows it to the ID
 * the program chose. `joined` runs before ADE reads the sessions again. Stored
 * by the agent, the session stays in Memory, then of `kept`, when its pane closes.
 */
export async function followsId(agent: string, program: string, chosen: string, kept: number, joined?: () => Promise<unknown>) {
  const kind = agent.toLowerCase();
  await startWith(agent, `${agent} start`);
  await until(`${program}'s first line`, () => terminal().includes(`fake ${program.toLowerCase()}`));
  const pane = newest();
  expect(pane.tab.querySelector(`svg.agent.${kind}`), `the pane did not show ${agent}'s sign`);
  await joined?.();
  // The window coming back reads the sessions again, as a timer also does.
  window.dispatchEvent(new Event("focus"));
  await until(`the ID ${program} chose`, () => pane.key === `${kind}/${chosen}`);
  const session = state.snapshot.sessions.find((item) => item.id === chosen);
  expect(session?.title === `${agent} start`, `the session was called ${session?.title}`);
  expect(leaf(`${agent} start`).querySelector(`svg.agent.${kind}`), `the list did not show ${agent}'s sign`);
  one(".close", pane.tab).click();
  await until("the pane to close", () => !panes.includes(pane));
  await sleep(300);
  expect(count("Memory") === kept, "the stored session left its domain");
}

/**
 * Gives the map the domains most suites start from, as `suites/map` makes them
 * by hand: Memory under System and AI with Alpha and Beta in it, CXL under
 * Memory with Alpha, and the panel on Memory.
 */
export async function seed() {
  await until("the sessions", () => state.snapshot.sessions.length === 5);
  const id = (name: string) => domain(name)!.id;
  const session = (title: string) => refOf(state.snapshot.sessions.find((session) => session.title === title)!);
  for (const [name, x, y] of [["System", 0.4, 0.3], ["AI", 0.6, 0.3], ["Memory", 0.5, 0.7]] as const) {
    await ask("add_domain", { name, position: map.toWorld(innerWidth * x, innerHeight * y) });
  }
  await ask("link", { parent: id("System"), child: id("Memory") });
  await ask("link", { parent: id("AI"), child: id("Memory") });
  await ask("add_domain", { name: "CXL", parent: id("Memory") });
  await ask("assign", { domain: id("Memory"), sessions: [session("Alpha"), session("Beta")] });
  await ask("assign", { domain: id("CXL"), sessions: [session("Alpha")] });
  await clickDomain("Memory");
}

/**
 * Readies the large world the measures run in: each project's folder becomes
 * a domain holding the sessions that ran there, and a chat read starts no
 * agent, as none runs there.
 */
export async function crowd() {
  await until("the sessions", () => state.snapshot.sessions.length);
  choices.wakesOn = "typed";
  const project = (session: Session) => session.folder!.split("/projects/")[1].split("/")[0];
  await ask("import", { folder: `${state.snapshot.sessions[0].folder!.split("/projects/")[0]}/projects`, depth: 1 });
  for (const { id, name } of state.snapshot.domains) {
    const sessions = state.snapshot.sessions.filter((session) => project(session) === name).map(refOf);
    if (sessions.length) await ask("assign", { domain: id, sessions });
  }
}

/** The session of the large world whose title starts with `start`, as `Session 0:`. */
export const titled = (start: string) => state.snapshot.sessions.find((session) => session.title.startsWith(start))!;

/** Opens `session` as a chat, and answers its pane once its last turns show. The stretch before them comes a moment later. */
export async function openChat(session: Session) {
  await openSession(session, "tab", true);
  const pane = panes.find((open) => open.key === keyOf(session)) as TermPane;
  await until("the chat's rows", () => pane.chat?.node.querySelector(".scroll > * > *"));
  return pane;
}
