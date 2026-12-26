// Drives the interface from inside the page and reports what happened.
// `scripts/selftest.sh` serves the page to a headless browser, or opens the
// real desktop window, with fixtures in place of the store, the sessions and
// the agents, and only then is this file loaded.

import { dropFiles, map, panes, reopen, screenText, send, setWidth, showList, state, type TermPane, timing } from "../main";
import { $ } from "../shared/dom";
import { shared } from "../side/panel";
import { closeMenu } from "../shared/menu";
import { binding, makeComposer } from "../chat/compose";
import { sideTiming } from "../side/side";
import { serverIn } from "../app/panes";
import { EditorView } from "@codemirror/view";
import type { ILink, Terminal } from "@xterm/xterm";
import { mac } from "../shared/keys";
import { look } from "../settings/theme";
import { recolourText, turned } from "../terminal/turn";
import type { ChatReply, FilesReply, PaneReply, Snapshot } from "../shared/types";
import { coreOf } from "../terminal/xterm";

/** The page itself, for the screenshot script. */
export * as app from "../main";
/** The timings `scripts/perf.sh` asks for in place of the steps. */
export { run as perf } from "./perf";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const SCROLL_BAR = 14; // The width xterm keeps free for a terminal's scroll bar.
const tauri = window.__TAURI__;

/** What a chat's agent runs with, as its composer names it: model, effort and mode. */
const runsWith = (chat: HTMLElement) => [...all(".options .setting", chat), ...all(".modes .setting", chat)].map((option) => [...option.children].map((part) => part.textContent).join()).join();

/** Waits for `test` to hold, by the clock: a window out of sight gets slow timers, which a count of tries would stretch. */
async function until<Found>(what: string, test: () => Found | Promise<Found>, ms = 10000): Promise<NonNullable<Found>> {
  for (const deadline = performance.now() + ms; performance.now() < deadline; await sleep(50)) {
    const found = await test();
    if (found) return found as NonNullable<Found>;
  }
  throw new Error(`timed out waiting for ${what}`);
}

function expect(holds: unknown, otherwise: string): asserts holds {
  if (!holds) throw new Error(otherwise);
}

/** The first element in `within` that matches, which a step expects to be there. */
function one<Tag extends keyof HTMLElementTagNameMap>(selector: Tag, within?: ParentNode): HTMLElementTagNameMap[Tag];
function one<Found extends Element = HTMLElement>(selector: string, within?: ParentNode): Found;
function one(selector: string, within: ParentNode = document) {
  const found = within.querySelector(selector);
  if (!found) throw new Error(`nothing on the page matches ${selector}`);
  return found;
}

/** Every element in `within` that matches. */
const all = (selector: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>(selector)];

/** The pane opened last. */
const newest = () => panes.at(-1) as TermPane;
/** Splits the active pane's group with a shell, right or down, from its strip's + menu. */
function split(way: "right" | "down") {
  one(".add", state.active!.node.closest(".group")!).click();
  all(".side-menu.new-tab .item").find((item) => one(".label", item).textContent === `Split ${way}`)!.click();
}
/** The tabs of the side panel on screen, their names, and the one in front. */
const sideTabs = () => all("#side-tabs .tab");
const sideNames = () => sideTabs().map((tab) => one(".title", tab).textContent).join();
const sideFront = () => document.querySelector<HTMLElement>("#side-tabs .tab.front");
const sideFrontName = () => sideFront()?.querySelector(".title")?.textContent;
/** The body of the tab in front of the side panel on screen. */
const VIEW = "#side-boards .side-board:not([hidden]) .view:not([hidden])";
const inView = <Found extends HTMLElement = HTMLElement>(selector: string) => one(`${VIEW} ${selector}`) as Found;
/** The tabs the command center offers, and the one Return would take. */
const offeredTabs = () => {
  const title = (row: Element) => one(".title", row).textContent;
  return `${all(".choice", $("commands-list")).map(title).join()} > ${all(".choice.on", $("commands-list")).map(title).join()}`;
};
/** Asks for the open tabs of the middle, or with `beside` of the board beside it, and answers what is offered. */
const goTo = (beside = false) => (key("p", { metaKey: true, altKey: beside }), offeredTabs());
const take = () => key("Enter");
/** Presses a tab, which brings it forward. */
const press = (tab: Element) => tab.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
/** Shows the side panel, or hides it, by its toggle. */
function side(shown = true) {
  if ($("side").hidden === shown) one(".side-toggle").click();
}
/** Opens a tab of the side panel from its + menu. */
function sideAdd(label: string) {
  side();
  $("side-add").click();
  choose(label);
}
/** Closes every tab of the side panel on screen, and hides it. */
function sideClear() {
  while (sideTabs().length) one(".close", sideTabs()[0]).click();
  side(false);
}
/** The pane opened last of those titled `title`. */
const paneTitled = (title: string) => panes.findLast((pane) => pane.title.textContent === title)!;
/** The pane in front of its group, the first if several show. */
const onTop = () => panes.find((pane) => !pane.node.hidden);

/** Clicks the item of the open menu that says `label`. */
const choose = (label: string) => all(".side-menu .item").find((node) => node.querySelector(".label")!.textContent === label)!.click();
/** Opens a shell from the sessions' own +, which offers a session or a shell. */
function newShell() {
  $("new-session").click();
  choose("New shell");
}
/** A list's sign on the rail. */
const sign = (name: string) => one(`#rail-lists [data-list="${name}"]`);
const hostNames = () => all("#host-list .host .title").map((title) => title.textContent);
/** Whether the column beside the rail shows the list `name`, its sign lit. */
const listed = (name: string) => state.listed && $("list").dataset.list === name && sign(name).classList.contains("on") && all("#rail-lists .on").length === 1;
/** What the open menu offers, in its order. */
const offered = () => all(".side-menu .item .label").map((node) => node.textContent).join();

// Reading the page. The map is one canvas, so its domains are read from what
// the page was told to draw, and one step checks that they are in fact painted.

const domain = (name: string) => state.snapshot.domains.find((item) => item.name === name);
const count = (name: string) => domain(name)?.sessions.length ?? 0;
const links = () => state.snapshot.links.length;
const toast = () => ($("toast").hidden ? "" : $("toast").firstChild!.textContent!);
const terminal = () => screenText(0);
const onScreen = () => document.querySelectorAll(".pane:not([hidden])").length;
const titles = (list: string) => all(".title", $(list)).map((node) => node.textContent);
const row = (list: string, title: string) =>
  [...$(list).children].find((node) => node.querySelector<HTMLElement>(".title")?.textContent === title);
const snapshot = () => send<Snapshot>("map", { command: "snapshot" });

/** Unfolds every domain in the list, as its button does. */
function unfoldTree() {
  if ($("fold-tree").title.startsWith("Unfold")) $("fold-tree").click();
}

/** A session's row in the domain tree, and the sessions the tree shows, each once. */
function leaf(title: string) {
  unfoldTree();
  const found = all(".leaf", $("tree")).find((node) => one(".title", node).textContent === title);
  if (!found) throw new Error(`the tree has no row for ${title}`);
  return found;
}

function leaves() {
  unfoldTree();
  return [...new Set(all(".leaf .title", $("tree")).map((node) => node.textContent))];
}

const treeRow = (title: string) => [...$("tree").children].find((node) => one(".title", node).textContent === title);

/** A domain on the map or an element on the page, if the step found it. */
type Place = { x: number; y: number } | Element | undefined;

/** Middle of a domain on the map, or of an element on the page. */
function centre(thing: Place) {
  if (!thing) throw new Error("nothing to point at");
  if (!(thing instanceof Element)) return map.toScreen(thing.x, thing.y);
  const box = thing.getBoundingClientRect();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

// Acting on the page as a pointer and keyboard would

function pointer(target: Element, type: string, [x, y]: number[], more = {}) {
  const event = { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1, ...more };
  target.dispatchEvent(new PointerEvent(type, event));
}

async function clickDomain(name: string) {
  pointer($("map"), "pointerdown", centre(domain(name)));
  pointer($("map"), "pointerup", centre(domain(name)));
  await until(`the panel for ${name}`, () => $("domain-name").value === name);
}

/** Presses on one domain, moves to another and lets go. */
async function drag(from: Place, to: Place, more?: PointerEventInit) {
  const [a, b] = [centre(from), centre(to)];
  pointer($("map"), "pointerdown", a, more);
  pointer($("map"), "pointermove", [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], more);
  pointer($("map"), "pointermove", b, more);
  pointer($("map"), "pointerup", b, more);
  await sleep(300);
}

/** Double-clicks the map at a fraction `x` across and `y` down the window. */
function doubleClickMap(x: number, y: number) {
  const at = { bubbles: true, clientX: innerWidth * x, clientY: innerHeight * y };
  $("map").dispatchEvent(new MouseEvent("dblclick", at));
}

async function enterName(text: string) {
  await until("the name box", () => !$("namer").hidden);
  $("namer-input").value = text;
  $("namer").requestSubmit();
}

/** Carries `node` by the pointer to a screen point and lets go. */
async function carryTo(node: Element, [x, y]: number[]) {
  const from = centre(node);
  pointer(node, "pointerdown", from);
  for (const step of [0.3, 0.7, 1]) {
    pointer(document.body, "pointermove", [from[0] + (x - from[0]) * step, from[1] + (y - from[1]) * step]);
  }
  pointer(document.body, "pointerup", [x, y]);
  await sleep(100);
}

async function giveName(text: string) {
  await enterName(text);
  await until(`the domain ${text}`, () => domain(text));
}

async function addRootDomain(text: string, x: number, y: number) {
  doubleClickMap(x, y);
  await giveName(text);
}

/**
 * Presses a key, with the code a keyboard gives it, such as `KeyB` or
 * `Digit1`. False when the page took the press, so nothing else acts on it.
 */
function key(name: string, more?: KeyboardEventInit) {
  const code = /^\d$/.test(name) ? `Digit${name}` : /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : name;
  const event = { key: name, code, bubbles: true, cancelable: true, ...more };
  return (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", event));
}

/** The links xterm.js finds on `row` of a terminal, counted from 1. */
async function linksOn(term: Terminal, row: number) {
  const provider = coreOf(term)._linkProviderService.linkProviders.at(-1)!;
  return (await new Promise<ILink[] | undefined>((done) => provider.provideLinks(row, done))) ?? [];
}

/** Points at `link` in a terminal and clicks it with ⌘ held, and with `more` keys. Answers with what the program was sent meanwhile. */
async function clickLink(term: Terminal, link: ILink, more: MouseEventInit = {}) {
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
const sideEditor = () => EditorView.findFromDOM(one(`${VIEW} .cm-editor`))!;
const files = (command: string, args: object) => send<FilesReply>("files", { command, args });
/** What the file at `path` holds on disk. */
const onDisk = async (path: string) => (await files("read", { path })).file?.text;

/** Types `data` into a terminal's text area, as a keyboard's text comes. */
const typeIn = (area: Element, data: string) => area.dispatchEvent(new InputEvent("input", { data, inputType: "insertText", bubbles: true }));

/** What a chat's agent asks on its composer, if it asks. */
const asked = (chat: HTMLElement) => chat.querySelector<HTMLElement>(".dock .ask");
/** The answers a chat's ask offers, in their order. */
const answers = (chat: HTMLElement) => all(".choices button", asked(chat)!).map((choice) => choice.textContent).join();
/** What a chat's usage menu says is used of `name`, read from the menu, which then closes. */
async function usageOf(chat: HTMLElement, name: string) {
  one(".ring", chat).click();
  const row = await until(`the ${name} row`, () => all(".usage-menu .quota").find((row) => one(".label", row).textContent === name));
  const used = one(".used", row).textContent;
  closeMenu();
  return used;
}

/** Clicks the choice of a chat's ask that says `label`: a button, or an option of a question, which is then submitted. */
function answer(chat: HTMLElement, label: string) {
  const option = all(".option .label", asked(chat)!).find((choice) => choice.textContent === label);
  if (!option) return all(".choices button", asked(chat)!).find((choice) => choice.textContent === label)!.click();
  option.closest("button")!.click();
  one<HTMLButtonElement>(".choices button.primary", asked(chat)!).click();
}
/** Types `text` into a chat's composer and sends it with ⏎. */
function tell(chat: HTMLElement, text: string) {
  const box = one("textarea", chat) as HTMLTextAreaElement;
  box.value = text;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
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
async function followsId(agent: string, program: string, chosen: string, kept: number, joined?: () => Promise<unknown>) {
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

// The steps, in the order a person would meet them

const steps: [name: string, step: (hold: boolean) => Promise<void>][] = [
  ["the agent's history stays out of the session list", async () => {
    await until("five sessions", () => state.snapshot.sessions.length === 5);
    const listed = [...titles("open-list"), ...titles("tree")];
    expect(!listed.length, `the list showed ${listed}`);
  }],
  ["double-clicking empty space adds a root domain", async () => {
    await addRootDomain("System", 0.4, 0.3);
    await addRootDomain("AI", 0.6, 0.3);
    await addRootDomain("Memory", 0.5, 0.7);
    expect(state.snapshot.domains.length === 3, "expected three domains");
  }],
  ["every domain is painted", async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const scale = $("map").width / $("map").clientWidth;
    const ctx = $("map").getContext("2d")!;
    const [r0, g0, b0] = ctx.getImageData(2, $("map").height - 2, 1, 1).data; // The bare map.
    for (const item of state.snapshot.domains) {
      const [x, y] = centre(item).map((at) => Math.round(at * scale));
      const { data } = ctx.getImageData(x - 6, y - 6, 13, 13);
      let marked = false;
      for (let at = 0; at < data.length; at += 4) {
        marked ||= Math.abs(data[at] - r0) + Math.abs(data[at + 1] - g0) + Math.abs(data[at + 2] - b0) > 90;
      }
      expect(marked, `nothing marks ${item.name} on the map`);
    }
  }],
  ["shift-dragging links domains, and a domain can have two parents", async () => {
    await drag(domain("System"), domain("Memory"), { shiftKey: true });
    await drag(domain("AI"), domain("Memory"), { shiftKey: true });
    expect(links() === 2, `expected 2 links, found ${links()}`);
  }],
  ["a link that would form a loop is refused", async () => {
    await drag(domain("Memory"), domain("System"), { shiftKey: true });
    expect(toast().includes("loop"), `the message was "${toast()}"`);
    expect(links() === 2, `expected 2 links, found ${links()}`);
  }],
  ["dragging a domain moves it and the move is saved", async () => {
    const saved = async () => (await snapshot()).domains.find((item) => item.name === "AI")!;
    const before = await saved();
    const [x, y] = centre(domain("AI"));
    pointer($("map"), "pointerdown", [x, y]);
    pointer($("map"), "pointermove", [x + 30, y + 20]);
    pointer($("map"), "pointermove", [x + 60, y + 40]);
    pointer($("map"), "pointerup", [x + 60, y + 40]);
    await sleep(300);
    const [nowX, nowY] = centre(domain("AI"));
    const moved = [Math.round(nowX - x), Math.round(nowY - y)];
    expect(moved[0] === 60 && moved[1] === 40, `it moved by ${moved} on screen`);
    const after = await saved();
    expect(after.x > before.x && after.y > before.y, "the new position was not saved");
  }],
  ["sessions join a domain from the history, and its parents count them once", async () => {
    await clickDomain("Memory");
    $("add-existing").click();
    await until("the history", () => titles("picker-list").length === 5);
    const sign = (title: string) => one("svg.agent", row("picker-list", title)!).classList;
    const signs = sign("Alpha").contains("claude") && sign("Delta").contains("codex") && sign("Epsilon").contains("antigravity");
    expect(signs, "the history did not show each session's agent");
    const only = (name: string) => [...$("picker-agent").children].find((option) => option.textContent === name)!.click();
    only("Codex");
    expect(titles("picker-list").join() === "Delta", `Codex's sessions were ${titles("picker-list")}`);
    only("Antigravity");
    expect(titles("picker-list").join() === "Epsilon", `Antigravity's sessions were ${titles("picker-list")}`);
    $("picker-agent").children[0].click();
    row("picker-list", "Alpha")!.click();
    row("picker-list", "Beta")!.click();
    one("form", $("picker")).requestSubmit();
    await until("the sessions in Memory", () => count("Memory") === 2 && $("picker").hidden);
    expect(count("System") === 2 && count("AI") === 2, "the parents did not count them");
    expect(leaves().sort().join() === "Alpha,Beta", `the list showed ${leaves()}`);
  }],
  ["the panel shows a domain's sessions and its parents", async () => {
    expect(titles("domain-sessions").sort().join() === "Alpha,Beta", `sessions were ${titles("domain-sessions")}`);
    pointer($("panel-edge"), "pointerdown", [innerWidth - 320, 300]);
    pointer($("panel-edge"), "pointermove", [innerWidth - 400, 300]);
    pointer($("panel-edge"), "pointerup", [innerWidth - 400, 300]);
    // Rounded, as the panel may still be sliding in, which leaves a fraction of a pixel.
    expect(Math.round($("panel").getBoundingClientRect().width) === 400, "the panel kept its width");
    setWidth("panel");
    const parents = all(".go", $("domain-links")).map((node) => node.textContent);
    expect(parents.sort().join() === "AI,System", `parents were ${parents}`);
  }],
  ["a search finds a session by what was said in it, in the Search list and in the history", async () => {
    const search = (box: "search-text" | "picker-search", text: string) => {
      $(box).focus();
      $(box).value = text;
      $(box).dispatchEvent(new Event("input", { bubbles: true }));
    };
    // A title matches as it is typed, with nothing to wait for.
    const found = () => all("#search-found .node.leaf .title").map((title) => title.textContent);
    sign("search").click();
    search("search-text", "alp");
    expect(found().length > 0 && found().every((title) => title === "Alpha"), `a title found ${found()}`);
    // What the agent answered in Beta, in other letters' case, comes a moment later with the place it was said.
    search("search-text", "REPLAYED once");
    await until("the session that said it", () => found().length > 0 && found().every((title) => title === "Beta"));
    const quote = one(".quote .said", $("search-found"));
    expect(one("mark", quote).textContent === "replayed once", `the search marked "${quote.textContent}"`);
    expect(quote.textContent === "It is replayed once per mount.", `the search quoted "${quote.textContent}"`);
    search("search-text", "");
    expect(!$("search-found").children.length, `an empty search kept ${found()}`);
    sign("sessions").click();
    expect(leaves().sort().join() === "Alpha,Beta", `the list kept ${leaves()}`);

    // The history finds a session of another agent the same way.
    $("add-existing").click();
    await until("the history", () => titles("picker-list").length === 3);
    search("picker-search", "journal");
    await until("the session that said it", () => titles("picker-list").join() === "Delta");
    const said = one(".said", row("picker-list", "Delta")!);
    expect(said.textContent === "Journal written to disk." && one("mark", said).textContent === "Journal", `the history quoted "${said.textContent}"`);
    $("picker-cancel").click();
  }],
  ["a subdomain is added from the panel, and the sessions' rows stay in place as the panel is drawn again", async () => {
    // A row made again would lose its height while out of sight, and a long list would slide under its reader.
    const rows = [...$("domain-sessions").children];
    $("add-subdomain").click();
    await giveName("CXL");
    expect(links() === 3, `expected 3 links, found ${links()}`);
    await until("the panel drawn again", () => all(".go", $("domain-links")).some((node) => node.textContent === "CXL"));
    expect(rows.length === 2 && rows.every((row, at) => $("domain-sessions").children[at] === row), "the rows were made again");
  }],
  ["the list folds its domains, and a session dropped on one there joins it", async () => {
    unfoldTree();
    const shown = () => [...$("tree").children].map((node) => one(".title", node).textContent);
    expect(shown().includes("CXL") && shown().includes("Alpha"), `the unfolded list showed ${shown()}`);
    $("fold-tree").click();
    expect(shown().sort().join() === "AI,System", `the folded list showed ${shown()}`);
    unfoldTree();
    await carryTo(leaf("Alpha"), centre(treeRow("CXL")));
    await until("Alpha in CXL", () => count("CXL") === 1);
    expect(count("Memory") === 2, "Memory counted Alpha twice");
    await sleep(300); // A click just after a carry ends opens nothing.
  }],
  ["opening a session fills the window with its terminal, and typing reaches the agent", async (hold) => {
    leaf("Alpha").click();
    await until("the agent's first line", () => terminal().includes("fake agent --resume"));
    const box = $("shell").getBoundingClientRect();
    expect(box.top === 0 && box.bottom === innerHeight && box.right === innerWidth, "the terminal left a margin");
    expect($("top").getBoundingClientRect().height === 0, "the map's strip stayed over the terminal");
    // Its tab and the buttons beside it sit in the middle of their strip, level with the view switch.
    const level = centre($("views"))[1];
    const off = all(".strip .tab, .strip button").filter((node) => node.offsetParent && Math.abs(centre(node)[1] - level) > 1);
    expect(!off.length, `${off.length} of the strip's parts sat off its middle, the first by ${off.length && centre(off[0])[1] - level}px`);
    // Whatever room a pane has, every row and column stays in sight, clear of
    // the scroll bar, and the last row sits at the pane's foot. A fit that
    // took the room around the text for room for text would cut the text off
    // at some of these sizes, which span a row's height.
    const part = (name: string) => one(`.pane:not([hidden]) ${name}`);
    for (let less = 0; less < 24; less += 3) {
      Object.assign($("shell").style, { bottom: `${less}px`, right: `${less}px` });
      await sleep(100);
      const [body, text] = [part(".term"), part(".xterm-screen")].map((node) => node.getBoundingClientRect());
      const [head, foot, side] = [text.top - body.top, body.bottom - text.bottom, body.right - text.right].map(Math.floor);
      const fits = head >= 0 && foot >= 0 && foot <= 5 && side >= SCROLL_BAR;
      expect(fits, `with ${less}px less room, the text lay ${head}px from its pane's head, ${foot}px from its foot and ${side}px from its side`);
    }
    Object.assign($("shell").style, { bottom: "", right: "" });
    // That room shows the pane's ground, not the black xterm paints behind a terminal.
    const around = getComputedStyle(part(".xterm-viewport")).backgroundColor;
    expect(around === "rgba(0, 0, 0, 0)", `the room around the text was painted ${around}`);
    const input = one(".pane .xterm-helper-textarea");
    input.focus();
    const typed = { data: "hello\r", inputType: "insertText", bubbles: true };
    input.dispatchEvent(new InputEvent("input", typed));
    await until("the agent's answer", () => terminal().includes("got hello"));
    expect(titles("open-list").join() === "Alpha", `open sessions were ${titles("open-list")}`);
    if (hold) await sleep(15000);
  }],
  ["keys switch between the map and the terminal, and hide the list", async () => {
    const press = (name: string) => key(name, { ctrlKey: true, metaKey: true });
    press("3");
    expect($("shell").hidden && state.view === "map", "⌃⌘3 did not show the map");
    press("1");
    expect(!$("shell").hidden, "⌃⌘1 did not bring the panes back");
    // The map's and the monitor's keys go back as well, as their buttons do.
    for (const [name, view] of [["3", "map"], ["4", "monitor"]]) {
      press(name);
      expect($("shell").hidden && state.view === view, `⌃⌘${name} did not show the ${view}`);
      press(name);
      expect(!$("shell").hidden, `⌃⌘${name} again did not go back from the ${view}`);
    }
    // The keys follow the layout: the switch's two views are the first numbers, and the rail's lists take ⇧⌘ and a letter, but for Search.
    const keysOf = (part: string) => all("button", $(part)).map((node) => /\((.*)\)$/.exec(node.title || node.dataset.tip || "")?.[1]).join(" ");
    expect(keysOf("views") === "⌃⌘1 ⌃⌘2", `the switch's keys were ${keysOf("views")}`);
    expect(keysOf("rail-lists") === "⇧⌘S ⇧⌘E ⇧⌘G ⇧⌘L ⌘F ⇧⌘R", `the lists' keys were ${keysOf("rail-lists")}`);
    key("h", { metaKey: true });
    expect($("shell").getBoundingClientRect().left === 44, "the list stayed");
    key("h", { metaKey: true });
    expect($("shell").getBoundingClientRect().left === 284, "the list did not come back");
    // Its button does the same, and its edge dragged to the rail hides it, and dragged out again shows it.
    $("show-list").click();
    expect($("shell").getBoundingClientRect().left === 44, "the button did not hide the list");
    $("show-list").click();
    pointer($("list-edge"), "pointerdown", [284, 300]);
    pointer($("list-edge"), "pointermove", [70, 300]);
    expect(!state.listed && $("shell").getBoundingClientRect().left === 44, "the edge dragged to the rail left the list");
    pointer($("list-edge"), "pointermove", [250, 300]);
    pointer($("list-edge"), "pointerup", [250, 300]);
    expect(state.listed && $("shell").getBoundingClientRect().left === 250, "the edge dragged out did not bring the list back");
    setWidth("list");
  }],
  ["⌃⌘4 shows what the machine is doing, and what the open pane's processes add up to", async () => {
    key("4", { ctrlKey: true, metaKey: true });
    expect(!$("monitor").hidden && $("shell").hidden, "the monitor did not take the window");
    await until("the first reading", () => /^\d+%$/.test($("cpu-figure").textContent));
    expect(/ [MG]B$/.test($("memory-figure").textContent), `memory read "${$("memory-figure").textContent}"`);
    expect($("cpu-cores").children.length > 0, "no processor was drawn");
    const listed = () => [...$("monitor-processes").tBodies[0].rows];
    expect(listed().length > 1, "no process was listed");
    // The pane's agent is a process of this machine, and counts for its pane.
    const pane = () => [...$("monitor-panes").tBodies[0].rows].find((row) => row.cells[0].textContent === "Alpha");
    await until("the pane's processes", pane);
    expect(Number(pane()!.cells[1].textContent) >= 1, "the pane had no process");
    // The filter reads the pane's name too, so it lists what runs in the pane.
    const filter = (text: string) => {
      $("process-search").value = text;
      $("process-search").dispatchEvent(new Event("input"));
    };
    filter("alpha");
    expect(listed().length && listed().every((row) => row.querySelector(".chip:not([hidden])")), "a process outside the pane stayed listed");
    filter("");
    // A reader scrolled down stays where they are as readings come in, and
    // the rows stay the same rows. With a pane open, the desktop window's
    // WebKit put the reader back at the top whenever the rows were made again.
    const body = $("monitor-body");
    const row = listed()[0];
    body.scrollTop = 140;
    const figure = $("process-count").textContent + listed().map((item) => item.textContent).join();
    await until("another reading", () => $("process-count").textContent + listed().map((item) => item.textContent).join() !== figure);
    await sleep(100);
    expect(body.scrollTop === 140, `the monitor moved its reader from 140 to ${body.scrollTop}`);
    expect(listed()[0] === row, "the rows were made again");
    one("button", pane()!).click();
    expect(!$("shell").hidden && $("monitor").hidden, "the pane's row did not open it");
  }],
  ["a session carried to a pane's right edge opens beside it, and carried onto the pane becomes a tab there", async () => {
    const alpha = one(".pane:not([hidden])").getBoundingClientRect();
    await carryTo(leaf("Beta"), [alpha.right - 20, alpha.top + alpha.height / 2]);
    await until("two terminals", () => onScreen() === 2);
    await until("both agents", () => screenText(1).includes("fake agent --resume"));

    // The edge between them moves the split, and the list's edge its width.
    const [divider, box] = [one(".divider"), $("shell").getBoundingClientRect()];
    const first = divider.previousElementSibling!;
    pointer(divider, "pointerdown", [box.left + box.width / 2, 300]);
    pointer(divider, "pointermove", [box.left + box.width * 0.3, 300]);
    pointer(divider, "pointerup", [box.left + box.width * 0.3, 300]);
    const share = first.getBoundingClientRect().width / box.width;
    expect(Math.abs(share - 0.3) < 0.02, `the first pane took ${share.toFixed(2)} of the width`);
    pointer($("list-edge"), "pointerdown", [284, 300]);
    pointer($("list-edge"), "pointermove", [300, 300]);
    pointer($("list-edge"), "pointerup", [300, 300]);
    expect($("shell").getBoundingClientRect().left === 300, "the list kept its width");
    setWidth("list");

    // Dropped on the middle of Alpha's pane, Beta joins its group as the tab in front, and Alpha runs on behind it.
    const [alphaPane, betaPane] = ["Alpha", "Beta"].map(paneTitled);
    await carryTo(betaPane.tab, centre(alphaPane.node));
    expect(onScreen() === 1 && all(".group").length === 1, `${onScreen()} terminals were on screen in ${all(".group").length} groups`);
    expect(all(".tab .title").map((node) => node.textContent).join() === "Alpha,Beta", `the tabs were ${all(".tab .title").map((node) => node.textContent)}`);
    expect(betaPane.tab.classList.contains("front") && alphaPane.node.hidden, "Beta did not come to the front of the group");
    expect(titles("open-list").length === 2, `open sessions were ${titles("open-list")}`);
  }],
  ["a session that writes out of sight is marked ready, and the open panes are kept", async () => {
    const alpha = paneTitled("Alpha");
    expect(alpha.node.hidden, "Alpha was still on screen");
    await until("Alpha to settle", () => Date.now() - alpha.born > timing.settle + 200);
    await send("pane", { command: "write", args: { pane: alpha.id, data: "ping\r" } });
    await until("Alpha to be ready", () => row("open-list", "Alpha")?.querySelector(".dot.ready"));
    expect($("show-shell").classList.contains("ready"), "the terminal button showed nothing");
    const { open, layout } = (await snapshot()).panes;
    expect(open.length === 2 && JSON.stringify(layout) === '{"tabs":[0,1],"front":1}', `the panes kept were ${JSON.stringify({ open, layout })}`);
  }],
  ["keys bring the session that needs you, and each tab of a group in turn", async () => {
    const [alpha, beta] = ["Alpha", "Beta"].map(paneTitled);
    expect(!key("a", { altKey: true, metaKey: true }), "⌥⌘A ran nothing");
    expect(onTop() === alpha && onScreen() === 1, "⌥⌘A did not bring Alpha, which finished out of sight, in Beta's place");
    key("]", { code: "BracketRight", shiftKey: true, metaKey: true });
    expect(onTop() === beta && alpha.node.hidden, "⇧⌘] did not bring the next tab");
    key("[", { code: "BracketLeft", shiftKey: true, metaKey: true });
    expect(onTop() === alpha, "⇧⌘[ did not bring the previous tab");
    // As in browsers: Control-Tab, which reaches no program, and ⌘1 to ⌘9.
    expect(!key("Tab", { ctrlKey: true }) && onTop() === beta, "⌃⇥ did not bring the next tab");
    expect(!key("Tab", { ctrlKey: true, shiftKey: true }) && onTop() === alpha, "⌃⇧⇥ did not bring the previous tab");
    expect(!key("2", { metaKey: true }) && onTop() === beta, "⌘2 did not bring the second tab");
    expect(!key("1", { metaKey: true }) && onTop() === alpha, "⌘1 did not bring the first tab");
    expect(!key("9", { metaKey: true }) && onTop() === beta && !$("shell").hidden, "⌘9 did not bring the last tab");
    key("1", { metaKey: true });
  }],
  ["the command center brings a tab by its name, and runs a command by its name", async () => {
    const [alpha, beta] = ["Alpha", "Beta"].map(paneTitled);
    const input = $("commands-input");
    const type = (text: string) => ((input.value = text), input.dispatchEvent(new Event("input")));
    const enter = () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const choices = () => all(".choice .title", $("commands-list")).map((node) => node.textContent).join();
    expect(!key("p", { metaKey: true }) && !$("commands").hidden && document.activeElement === input, "⌘P opened nothing");
    const { left, top, width, height } = $("views").getBoundingClientRect();
    expect(document.elementFromPoint(left + width / 4, top + height / 2) === $("commands"), "the view switch stood over the dimmed window");
    expect(choices() === "Alpha,Beta" && one(".choice.on .title", $("commands-list")).textContent === "Beta", `⌘P offered ${choices()}, Beta not first`);
    type("bet");
    expect(choices() === "Beta", `for "bet", ⌘P offered ${choices()}`);
    enter();
    expect($("commands").hidden && onTop() === beta, "Return did not bring Beta");
    expect(!key("p", { shiftKey: true, metaKey: true }) && input.value === ">", "⇧⌘P did not ask for commands");
    expect(all(".choice", $("commands-list")).length > 20 && !choices().includes("Tab 1"), `⇧⌘P offered ${choices()}`);
    type(">monit");
    expect(choices() === "Monitor" && one(".choice kbd", $("commands-list")).textContent === "⌃⌘4", `for "monit", ⇧⌘P offered ${choices()}`);
    enter();
    expect($("commands").hidden && !$("monitor").hidden, "Return did not run the command");
    // As in VS Code, the commands run from the center come first, the last first, and say so.
    for (const command of ["Sessions", "Monitor"]) {
      key("p", { shiftKey: true, metaKey: true });
      type(`>${command}`);
      all(".choice", $("commands-list")).find((row) => one(".title", row).textContent === command)!.click();
    }
    key("p", { shiftKey: true, metaKey: true });
    const lately = all(".choice", $("commands-list")).slice(0, 3);
    expect(lately.map((row) => one(".title", row).textContent).join() === "Monitor,Sessions," + one(".title", lately[2]).textContent && lately[0].querySelector(".lately") && lately[2].classList.contains("parted"), `⇧⌘P began with ${choices()}`);
    key("Escape");
    key("1", { ctrlKey: true, metaKey: true });
    key("p", { metaKey: true });
    key("Escape");
    expect($("commands").hidden, "Escape left the command center open");
    key("1", { metaKey: true });
    expect(onTop() === alpha, "⌘1 did not bring Alpha back");
  }],
  ["the starter stands in the middle for ⌘N and under the list's row for the list, and a strip's + opens a menu that starts a tab of its group", async () => {
    // From ⌘N the starter stands where the command center does, the same with the list shown or hidden; it settles into place as it opens.
    const place = async () => {
      await until("the starter", () => !$("starter").hidden);
      await sleep(200);
      const box = $("starter").getBoundingClientRect();
      key("Escape");
      return `${Math.round(box.left + box.width / 2 - innerWidth / 2)} ${Math.round(box.top)} ${Math.round(box.width)}`;
    };
    showList(false);
    key("n", { metaKey: true });
    const hidden = await place();
    showList(true);
    key("n", { metaKey: true });
    const listed = await place();
    expect(hidden === listed && hidden.startsWith("0 "), `the starter stood at ${listed} with the list, at ${hidden} without`);
    // The sessions' own + offers a session or a shell, and New session opens the starter under it.
    $("new-session").click();
    expect(offered() === "New session,New shell", `the + offered ${offered()}`);
    choose("New session");
    await until("the starter under the row", () => !$("starter").hidden && document.activeElement === $("starter-name"));
    const [form, row] = [$("starter").getBoundingClientRect(), $("new-session").getBoundingClientRect()];
    expect(!$("starter").classList.contains("centred") && form.top >= row.bottom && Math.abs(form.left - row.left) < 2 && $("new-session").getAttribute("aria-expanded") === "true", `the starter stood ${Math.round(form.top - row.bottom)} px under the list's row and ${Math.round(form.left - row.left)} px from its left`);
    // Escape puts it away and gives its row back the focus.
    key("Escape");
    expect($("starter").hidden && document.activeElement === $("new-session") && $("new-session").getAttribute("aria-expanded") === "false", "Escape left the starter open, or the focus nowhere");
    // A domain's own New session here aims it at that domain, and Start opens the session there.
    const listed2 = all(".node.domain")[0];
    const named = one(".title", listed2).textContent!;
    one('button[title="New session here"]', listed2).click();
    await until(`the starter on ${named}`, () => !$("starter").hidden && $("starter-domain").selectedOptions[0]?.textContent === named);
    const open = panes.length;
    $("starter-name").value = "Here";
    $("starter-folder").value = "~";
    $("starter-go").click();
    const made = await until("the session the list started", () => (panes.length === open + 1 && newest().id != null ? newest() : null));
    expect($("starter").hidden && (made.begun as { domain?: number }).domain === domain(named)!.id, `the starter left a session outside ${named}, or stayed open`);
    one(".close", made.tab).click();
    await until("that session closed", () => panes.length === open);
    // The strip's + opens a menu under it, headed by where its group works: a shell, each agent, the starter for the rest, and the splits.
    const add = one(".strip .add");
    const front = (panes as TermPane[]).find((pane) => pane.tab === one(".tab.front", add.closest(".group")!))!;
    add.click();
    const box = await until("the + menu", () => document.querySelector<HTMLElement>(".side-menu.new-tab"));
    expect(Math.abs(box.getBoundingClientRect().top - add.getBoundingClientRect().bottom - 4) < 2 && offered().startsWith("Shell,Claude Code,Codex,Antigravity") && offered().endsWith("New session…,Split right,Split down"), `the + offered ${offered()}`);
    add.click();
    expect(!box.isConnected, "a second click left the + menu open");
    // A shell and a session start at a click as tabs of that group, the session where its tab in front works and in its domain.
    const before = panes.length;
    for (const choice of ["Shell", "Claude Code"]) {
      add.click();
      all(".side-menu .item").find((item) => one(".label", item).textContent === choice)!.click();
      const made = await until(`the ${choice}`, () => (panes.length === before + 1 && newest().id != null ? newest() : null));
      const domain = state.snapshot.sessions.find((session) => `${session.agent}/${session.id}` === front.key)?.domains[0];
      const right = choice === "Shell" || (made.folder === front.folder && (made.begun as { domain?: number }).domain === domain);
      expect(add.closest(".group")!.contains(made.tab) && right, `the ${choice} opened in another group, folder or domain`);
      one(".close", made.tab).click();
      await until(`the ${choice} closed`, () => panes.length === before);
    }
    // New session… opens the starter with that folder.
    add.click();
    all(".side-menu .item").find((item) => one(".label", item).textContent === "New session…")!.click();
    await until("the starter with the group's folder", () => !$("starter").hidden && $("starter-folder").value === front.folder && document.activeElement === $("starter-name"));
    key("Escape");
    key("1", { metaKey: true });
  }],
  ["a tab comes forward at a press, moves along its strip when carried, and says how its session is doing", async () => {
    const [alpha, beta] = ["Alpha", "Beta"].map(paneTitled);
    pointer(beta.tab, "pointerdown", centre(beta.tab));
    pointer(document.body, "pointerup", centre(beta.tab));
    expect(!beta.node.hidden && alpha.node.hidden && beta.tab.classList.contains("front"), "a press on Beta's tab did not bring it forward");
    // No card hangs on a tab; its right click opens a menu of what it does, its words in line with its rules.
    expect(!beta.tab.title, `Beta's tab had a card: ${JSON.stringify(beta.tab.title)}`);
    beta.tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
    expect(!document.querySelector(".side-menu .heading") && offered().startsWith("Show,") && offered().includes("Fork,Rename…") && offered().includes("Copy resume command") && offered().endsWith("Stop and close"), `Beta's menu offered ${offered()}`);
    const [word, rule] = [one(".side-menu .label").getBoundingClientRect().left, one(".side-menu hr").getBoundingClientRect().left];
    expect(Math.abs(word - rule) <= 6, `the menu's words started ${Math.round(word - rule)} px from its rules`);
    closeMenu();
    const first = alpha.tab.getBoundingClientRect();
    await carryTo(beta.tab, [first.left + 6, first.top + first.height / 2]);
    const order = () => all(".tab .title").map((node) => node.textContent).join();
    expect(order() === "Beta,Alpha" && !beta.node.hidden, `the tabs were ${order()}`);
    await until("the order kept", async () => JSON.stringify((await snapshot()).panes.layout) === '{"tabs":[1,0],"front":1}');
    // What a session does out of sight shows on its tab.
    await send("pane", { command: "write", args: { pane: alpha.id, data: "ping\r" } });
    await until("Alpha's tab to be marked ready", () => alpha.tab.querySelector(".dot.ready"));
    // With room, every tab shows its whole name.
    const cut = () => all(".strip .tab .title").filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent);
    const widths = () => all(".strip .tab").map((node) => Math.round(node.getBoundingClientRect().width)).join();
    const wide = widths();
    expect(!cut().length, `with room to spare, the tabs cut short were ${cut()}`);
    // A strip too narrow for its tabs scrolls them: the one in front stays in sight, and so does the button for one more.
    $("shell").style.right = `${innerWidth - $("shell").getBoundingClientRect().left - 200}px`;
    pointer(alpha.tab, "pointerdown", centre(alpha.tab));
    pointer(document.body, "pointerup", centre(alpha.tab));
    const within = (node: Element, frame: Element) => {
      const [at, box] = [node.getBoundingClientRect(), frame.getBoundingClientRect()];
      return at.width > 0 && at.left >= box.left - 1 && at.right <= box.right + 1;
    };
    await until("the tab in front in sight", () => within(alpha.tab, one(".strip .tabs")) && within(one(".strip .add"), one(".strip")));
    // As in VS Code, the tabs keep their names, and the row scrolls instead.
    const tabs = one(".strip .tabs");
    expect(widths() === wide && !cut().length && tabs.scrollWidth > tabs.clientWidth, `in a narrow strip, the tabs were ${widths()}, not ${wide}, with ${cut()} cut short`);
    $("shell").style.right = "";
    // With room again, the names are whole, and each tab as wide as it was with the other in front.
    await until("the tabs at their own widths", () => widths() === wide && !cut().length).catch((error) => {
      throw new Error(`${error.message}: they were ${wide}, and are ${widths()}, with ${cut()} cut short`);
    });
  }],
  ["closing the last session returns to the map", async () => {
    for (const title of ["Alpha", "Beta"]) one(".close", row("open-list", title)!).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    expect(!$("panel").hidden, "the domain panel did not come back");
  }],
  ["a shell opens below a session, and its pane closes when the shell exits", async () => {
    leaf("Alpha").click();
    await until("the agent", () => terminal().includes("fake agent --resume"));
    split("down");
    await until("two terminals", () => onScreen() === 2 && titles("open-list").includes("Shell"));
    const [above, below] = all(".pane:not([hidden])").map((node) => node.getBoundingClientRect());
    expect(below.top >= above.bottom && below.left === above.left, "the shell did not open below");
    const input = all(".pane .xterm-helper-textarea")[1];
    const shell = () => screenText(1);
    await until("the shell's prompt", () => shell().includes("$"));
    typeIn(input, "echo ade-$((6*7))\r");
    await until("the shell's answer", () => shell().includes("ade-42"));
    // A shell shows the colours its person chose, as a prompt's, as they are: no tone, and no text darkened to read.
    typeIn(input, "printf '\\033[38;5;254;48;5;146mlilac\\033[0m\\n'\r");
    await until("the coloured word", () => shell().includes("lilac"));
    const term = (panes.find((pane) => !pane.key) as TermPane).term;
    const buffer = term.buffer.active;
    const line = [...Array(buffer.length).keys()].map((row) => buffer.getLine(row)!).findLast((line) => line.translateToString(true) === "lilac")!;
    const cell = line.getCell(0)!;
    expect(document.documentElement.dataset.mode === "light", "the shell was not in light mode");
    expect(cell.isFgPalette() && cell.getFgColor() === 254 && cell.isBgPalette() && cell.getBgColor() === 146 && term.options.minimumContrastRatio === 1, "the shell's own colours were changed");
    await sleep(timing.linger);
    typeIn(input, "exit\r");
    await until("the shell's pane to close", () => onScreen() === 1 && titles("open-list").join() === "Alpha");
  }],
  ["a program that says what it is doing marks its pane, and one that waits for an answer stands out", async () => {
    split("down");
    await until("a shell below", () => onScreen() === 2 && titles("open-list").includes("Shell"));
    const input = all(".pane .xterm-helper-textarea")[1];
    const says = (report: string) => `printf '\\033]7501;${report}\\033\\\\'`;
    const shell = () => screenText(1);
    const row = () => all(".title", $("open-list")).find((node) => node.textContent === "Shell")!.closest<HTMLElement>(".node")!;
    const mood = () => one(".dot", row()).className.replace("dot ", "");
    await until("the shell's prompt", () => shell().includes("$"));

    // A program asks whether its reports are read, and ADE answers in ten characters.
    typeIn(input, `${says("?")}; IFS= read -rs -n 10 -t 5 heard; echo "heard-\${#heard}"\r`);
    await until("ADE's answer", () => shell().includes("heard-10"));

    typeIn(input, `${says("state=working:app=stand-in")}; sleep 30\r`);
    await until("the pane at work", () => mood() === "active");
    await sleep(timing.quiet + 500); // Longer than a pane without reports takes to count as quiet.
    expect(mood() === "active", `a silent program at work shows as ${mood()}`);

    // Interrupting the sleep leaves the shell free to report again.
    typeIn(input, "\x03");
    typeIn(input, `${says(`state=blocked:kind=question:msg=${btoa("Red or blue?")}`)}\r`);
    await until("the pane waiting", () => mood() === "blocked" && $("show-shell").classList.contains("blocked"));
    const waits = one(".kind", row()).title;
    expect(waits === "Waiting for your answer: Red or blue?", `the pane waits with "${waits}"`);

    // Finished while the map is in view, it is ready, and no longer waits.
    typeIn(input, `sleep 0.3; ${says("state=done")}\r`);
    $("show-map").click();
    await until("the pane ready", () => mood() === "ready" && $("show-shell").className.includes("ready"));
    expect(!$("show-shell").classList.contains("blocked"), "the terminal's button still says a pane waits");
    $("show-shell").click();

    // A report ADE cannot read changes nothing, and clearing goes back to watching the output.
    typeIn(input, `${says("state=napping")}; ${says("state=blocked:id=a b")}; ${says("state=clear")}; echo cleared\r`);
    await until("the reports cleared", () => shell().includes("cleared") && mood() !== "blocked");
    typeIn(input, "exit\r");
    await until("the shell's pane to close", () => onScreen() === 1);
  }],
  ["a split divides only its own pane, so panes tile in rows and columns", async () => {
    split("down");
    await until("a shell below", () => onScreen() === 2);
    split("right");
    await until("a third pane", () => onScreen() === 3);
    const [alpha, left, right] = all(".group").map((node) => node.getBoundingClientRect());
    expect(left.top >= alpha.bottom && right.top === left.top && right.left >= left.right, "the shells did not sit side by side below");
    expect(Math.abs(alpha.width - (right.right - left.left)) < 2, "the session above did not keep the full width");
    expect(document.querySelectorAll(".divider").length === 2, "expected an edge between each pair");
  }],
  ["keys move between the panes on screen, by place and in turn", async () => {
    const visible = () => all(".group");
    const [alpha, left, right] = visible();
    const on = () => visible().find((node) => node.classList.contains("active"));
    const toward = (code: string) => key(code, { altKey: true, metaKey: true });
    const turn = (name: string, code: string) => key(name, { code, metaKey: true });
    expect(on() === right, "the new shell was not the active pane");
    toward("ArrowLeft");
    expect(on() === left && left.contains(document.activeElement), "⌥⌘← left the keys elsewhere than the shell on the left");
    toward("ArrowUp");
    expect(on() === alpha, "⌥⌘↑ did not reach Alpha above");
    turn("]", "BracketRight");
    expect(on() === left, "⌘] did not go on to the next pane");
    turn("]", "BracketRight");
    turn("]", "BracketRight");
    expect(on() === alpha, "⌘] did not come round to the first pane");
    turn("[", "BracketLeft");
    expect(on() === right, "⌘[ did not go back round to the last pane");
    toward("ArrowRight");
    expect(on() === right, "⌥⌘→ moved past the right edge");
  }],
  ["a pane carried onto another's top edge moves above it", async () => {
    const shell = paneTitled("Shell");
    const alpha = paneTitled("Alpha").node.getBoundingClientRect();
    await carryTo(shell.tab, [alpha.left + alpha.width / 2, alpha.top + 12]);
    expect(onScreen() === 3, `${onScreen()} terminals were on screen`);
    const [moved, under] = [shell.node.getBoundingClientRect(), paneTitled("Alpha").node.getBoundingClientRect()];
    expect(moved.bottom <= under.top + 1 && Math.abs(moved.width - under.width) < 2, "the shell did not move above Alpha");
    expect($("drop").hidden, "the drop outline stayed");
  }],
  ["a shell is renamed by a double click on its title", async () => {
    const title = all(".tab .title").find((node) => node.textContent === "Shell")!;
    title.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = one("input", title);
    input.value = "Logs";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await until("the name in the list", () => titles("open-list").includes("Logs"));
    // The name reaches the core apart from the snapshot asked for here, so it may come second.
    const kept = async () => (await snapshot()).panes.open.map((item) => item.kind === "shell" && item.name).filter(Boolean).join();
    await until("the name kept", async () => (await kept()) === "Logs");
    for (const node of all(".close", $("open-list"))) node.click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["what an input method types reaches the pane however late its text comes", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const area = pane.term.textarea!;
    const sent: string[] = [];
    const heard = pane.term.onData((data) => sent.push(data));
    // Under an input method a key that composes nothing, such as +, comes as
    // key 229, and WebKit hands its text over apart from the key.
    const down = () => area.dispatchEvent(new KeyboardEvent("keydown", { key: "Process", code: "Equal", keyCode: 229, bubbles: true, cancelable: true }));
    const up = () => area.dispatchEvent(new KeyboardEvent("keyup", { key: "+", code: "Equal", keyCode: 187, bubbles: true, cancelable: true }));
    const text = () => {
      area.value += "+";
      area.dispatchEvent(new InputEvent("input", { data: "+", inputType: "insertText", composed: true, bubbles: true }));
    };
    const shift = () => area.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", code: "ShiftLeft", keyCode: 16, shiftKey: true, bubbles: true, cancelable: true }));
    const orders = {
      "at once": async () => (down(), text(), await sleep(20), up()),
      // As WebKit hands over a character typed with ⇧, such as + or ？.
      "before its key, with ⇧ held": async () => (shift(), text(), down(), await sleep(20), up()),
      "after xterm.js looked": async () => (down(), await sleep(20), text(), await sleep(20), up()),
      "after the key was let go": async () => (down(), await sleep(20), up(), text()),
    };
    for (const [when, order] of Object.entries(orders)) {
      await order();
      await sleep(20);
      expect(sent.splice(0).join("") === "+", `a + whose text came ${when} was not sent once`);
    }
    // Words composed in Chinese, and the ？ that ends them, which comes after the words.
    const composing = (data: string, isComposing: boolean) => area.dispatchEvent(new InputEvent("input", { data, inputType: isComposing ? "insertCompositionText" : "insertText", isComposing, composed: true, bubbles: true }));
    for (const when of ["at once", "after xterm.js read the words", "after the key was let go"]) {
      const start = area.value;
      area.dispatchEvent(new CompositionEvent("compositionstart", { data: "", bubbles: true }));
      area.value = `${start}shenme`;
      composing("shenme", true);
      down();
      area.value = `${start}什么`;
      composing("什么", true);
      area.dispatchEvent(new CompositionEvent("compositionend", { data: "什么", bubbles: true }));
      const mark = () => ((area.value += "？"), composing("？", false));
      if (when === "at once") mark();
      await sleep(20);
      if (when.startsWith("after xterm")) mark();
      await sleep(20);
      up();
      if (when.startsWith("after the key")) mark();
      await sleep(20);
      const got = sent.splice(0).join("");
      expect(got === "什么？", `words ended by a ？ that came ${when} were sent as ${JSON.stringify(got)}`);
    }
    heard.dispose();
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !panes.includes(pane));
  }],
  ["⌘-click opens a path or a web address in a pane's text, also under a program with the mouse", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const { term } = pane;
    const folder = state.snapshot.sessions.find((session) => session.folder)?.folder;
    const lines = () => screenText(pane).split("\n");
    const row = (start: string) => lines().findIndex((line) => line.startsWith(start)) + 1;
    // The program then asks for the mouse, as Claude Code's full screen does.
    typeIn(term.textarea!, `cd '${folder}' && clear && echo 'made topics/os/kernel, see https://example.com/x. not topics/none' && printf '\\033[?1000h\\033[?1006h'\r`);
    await until("the text", () => row("made ") > 0);
    const links = await linksOn(term, row("made "));
    const texts = links.map((link) => link.text).join();
    expect(texts === "https://example.com/x,topics/os/kernel", `the links found were ${texts}`);

    // With ⌥ held too, a folder opens in the Finder; without, as the tree of the Files list.
    const kernel = links.find((link) => link.text === "topics/os/kernel")!;
    expect(!(await clickLink(term, kernel, { altKey: true })).includes("\x1b[<"), "the program heard the click");
    expect(!(await clickLink(term, kernel)).includes("\x1b[<"), "the program heard the click");
    await until("the folder in the Files list", () => listed("files") && $("files-pick").title.endsWith("/topics/os/kernel") && $("side").hidden);
    sign("sessions").click();

    // The opener's stand-in notes what it was given, and the shell shows it.
    typeIn(term.textarea!, `printf '\\033[?1000l\\033[?1006l' && clear && until [ -s '${folder}/opened' ]; do sleep 0.1; done && cat '${folder}/opened'\r`);
    await until("the path opened", () => lines().some((line) => line.endsWith("/topics/os/kernel")));
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a pane's Changes button shows every change against its last commit, and one can be put back and brought back", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const { term } = newest();
    const folder = state.snapshot.sessions.find((session) => session.folder)?.folder;
    typeIn(term.textarea!, `cd '${folder}/repo' && clear\r`);
    const repo = (await until("the repository", async () => (await files("changes", { folder: `${folder}/repo` })).changes?.root))!;
    const notes = `${repo}/notes.md`;

    sideAdd("Changes");
    const heads = () => all(".change-head", inView(".changes-list")).map((head) => `${head.dataset.kind} ${head.querySelector(".name")!.textContent} ${head.querySelector(".counts")!.textContent}`);
    await until("the changes", () => heads().join() === "modified notes.md +1−1,untracked new.md +1").catch((error) => {
      throw new Error(`${error.message}: [${heads().join()}] picker ${inView(".picker").textContent}`);
    });
    expect(inView(".picker").textContent!.includes("main→working tree"), `the picker says ${inView(".picker").textContent}`);
    await until("both comparisons", () => all(".change-editor", inView(".changes-list")).length === 2);
    expect(one(".cm-deletedChunk", inView(".changes-list")).textContent!.includes("Two"), "the removed line is not shown");

    // Staged changes are none; the picker goes back to everything uncommitted.
    inView(".picker").click();
    const choose = async (label: string) => {
      const item = await until(label, () => all(".side-menu .item").find((node) => node.querySelector(".label")?.textContent === label));
      item.click();
    };
    await choose("Staged changes");
    await until("no staged change", () => inView(".changes-list").querySelector(".side-empty .lead")?.textContent === "No changes");
    inView(".picker").click();
    await choose("Uncommitted changes");
    await until("the changes again", () => all(".change-editor", inView(".changes-list")).length === 2);

    // Putting a change back writes the file at once, and Undo brings it back.
    one(".cm-revert", inView(".changes-list")).dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await until("the change put back", async () => (await onDisk(notes)) === "One\nTwo\nThree\n");
    await until("the undo", () => !$("toast").hidden && $("toast").textContent!.includes("Undo"));
    all("button", $("toast")).find((button) => button.textContent === "Undo")!.click();
    await until("the change back", async () => (await onDisk(notes)) === "One\nTwo, changed\nThree\n");
    sideClear();
  }],
  ["the Files list shows a tree beside the panes, its filter finds files and Search finds text, and a file opens in a tab to preview, edit as it reads and save, with Vim's keys too", async () => {
    const pane = newest();
    const { term } = pane;
    const repo = (await files("changes", { folder: `${state.snapshot.sessions.find((session) => session.folder)?.folder}/repo` })).changes!.root!;
    const notes = `${repo}/notes.md`;
    side();
    // Everything on the panel's strip shares one middle: the button for whose tabs show, the button for one more tab, Fill the window and the panel's toggle.
    const middle = (node: Element) => {
      const box = node.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const level = (what: string, node: Element) => expect(Math.abs(middle(node) - middle($("side-scope"))) <= 1, `${what} sits ${Math.round(middle(node) - middle($("side-scope")))} px off the buttons' middle (the strip is ${$("side-strip").clientWidth} px wide, and it shows as ${getComputedStyle(node).display})`);
    // With no tab open, the panel says what to do next. The tree is the Files list's, which the rail shows in the sessions' view too.
    await until("the panel blank", () => !$("side").hidden && $("side").classList.contains("blank") && $("blank-search").offsetParent !== null && $("blank-choose").offsetParent === null);
    const offered = all(".folder-blank button span").filter((row) => row.offsetParent).map((row) => `${row.textContent} ${row.nextElementSibling!.textContent}`).join();
    expect(offered === "Changes ⇧⌘D,Browser ⇧⌘B,Search ⌘F" && all(".folder-blank button > svg").filter((sign) => sign.parentElement!.offsetParent).length === 3, `the blank panel offered ${offered}`);
    expect(listed("sessions") && $("folder-bar").offsetParent === null, "the sessions' view did not start on their list");
    sign("files").click();
    await until("the Files list", () => listed("files") && $("files-tree").offsetParent !== null && $("list-body").offsetParent === null && $("files-pick").title.endsWith("/repo"));
    for (const [what, node] of [["the button for one more tab", $("side-add")], ["Fill the window", $("side-wide")], ["the panel's toggle", one("#side-strip .side-toggle")]] as const) level(what, node);
    const tree = () => all(".side-row", $("files-tree")).map((row) => `${row.dataset.kind ?? ""} ${row.querySelector(".name")!.textContent}`.trim());
    await until("the tree", () => tree().join() === "untracked new.md,modified notes.md,README.md").catch((error) => {
      throw new Error(`${error.message}: [${tree().join()}] under ${$("files-pick").title}; changes ${JSON.stringify(shared.panel.changes?.files.map((change) => `${change.kind} ${change.path}`))} at ${shared.panel.changes?.root}`);
    });

    // A Markdown file opens as it reads, and its links open in ADE.
    all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("README.md"))!.click();
    const page = () => document.querySelector<HTMLElement>(`${VIEW} .markdown`);
    await until("the preview", () => page()?.querySelector("h1")?.textContent === "Title");
    level("a tab", sideFront()!);
    expect(page()!.querySelector("td")?.textContent === "1" && page()!.querySelector<HTMLInputElement>("li.task input")?.checked, "the table or the task did not show");
    // HTML in the file shows as plain elements, and its scripts never run.
    expect(page()!.querySelector("p[align=center] b")?.textContent === "Bold" && !page()!.querySelector("script") && !("ran" in window), "the file's HTML was not kept plain");
    // What Obsidian and GitHub add: a callout, a highlight, math, a footnote, an alignment and a diagram.
    expect(page()!.querySelector(".callout[data-callout=tip] .title")?.textContent === "Remember", "the callout did not show");
    // A blank `>` line between a callout's items is no text, and front matter's lists show as chips.
    const summary = page()!.querySelector(".callout[data-callout=summary] .callout-content")?.textContent ?? "";
    expect(summary.includes("One") && !summary.includes(">"), `the callout's list read "${summary}"`);
    expect(all(".properties .tag", page()!).map((tag) => tag.textContent).join() === "a,b", "the front matter's tags did not show");
    expect(page()!.querySelector("mark")?.textContent === "marked" && page()!.querySelector("sup.cite a")?.textContent === "1", "the highlight or the footnote did not show");
    expect(page()!.querySelector<HTMLElement>("td:nth-child(2)")?.style.textAlign === "center", "the column was not centred");
    const plain = [...page()!.querySelectorAll("p")].find((line) => line.textContent?.startsWith("Ran"));
    expect(plain?.textContent === "Ran [ -f a ] and [b]." && !plain.querySelector("a"), "brackets that lead nowhere became links");
    // Bold that ends on full-width punctuation before a Chinese letter, as agents write Chinese.
    const bold = [...page()!.querySelectorAll("strong")].map((word) => word.textContent).join();
    expect(bold.includes("卷（Volume）,分区（MP）"), `Chinese bold read as ${bold}`);
    // Math between `\(` and `\)` or `\[` and `\]` too, as agents write it, a formula set apart whose lines begin as a list's,
    // one in a quote, text after a close, and a `|` in a formula, which does not cut a table's row. Escaped brackets and prices stay text.
    await until("the math", () => page()!.querySelectorAll(".math .katex").length === 8);
    const formulas = all(".math.display", page()!).map((math) => math.textContent ?? "");
    expect(!all("li", page()!).some((item) => item.textContent?.includes("b")) && ["+ b", "- d"].every((line) => formulas.some((math) => math.includes(line))), `a formula's line became a list: ${formulas}`);
    expect(!page()!.querySelector("blockquote .math.display")?.textContent?.includes(">"), "a formula in a quote kept the quote's `>`");
    expect(all("p", page()!).some((line) => line.textContent === "for all a."), "the text after a formula's close was lost");
    const escaped = all("p", page()!).find((line) => line.textContent?.startsWith("[Breaking] stays, and $5 is no "));
    expect(escaped?.querySelectorAll(".math").length === 1, `escaped brackets or a price read as math: ${escaped?.innerHTML}`);
    const row = all("tr", page()!).at(-1) as HTMLTableRowElement;
    expect(row.cells.length === 2 && row.cells[0].querySelector(".math")?.textContent?.includes("log|X|"), `the formula's row read "${row.innerHTML}"`);
    await until("the diagram", () => page()?.querySelector(".diagram svg"), 15000);
    one("a.wiki", page()!).click();
    await until("the linked note in a tab", () => sideNames() === "README.md,notes.md");
    // ⌥⌘P offers the panel's tabs, the one not in front chosen, and ⌘P the sessions, wherever the keys are. A hidden panel shows for a tab gone to.
    expect(goTo(true) === "README.md,notes.md > README.md", `⌥⌘P offered ${offeredTabs()}`);
    expect($("commands-input").placeholder.includes("file") && one(".choice .kind svg", $("commands-list")).dataset.file === "text", "⌥⌘P did not offer files");
    take();
    await until("the other file", () => sideFrontName() === "README.md" && $("side").contains(document.activeElement));
    expect(goTo().split(" > ")[0] === panes.map((open) => open.title.textContent).join() && $("commands-input").placeholder.includes("session"), `⌘P offered ${offeredTabs()}`);
    key("Escape");
    side(false);
    expect(goTo(true) === "README.md,notes.md > README.md", `with the panel hidden, ⌥⌘P offered ${offeredTabs()}`);
    key("ArrowDown");
    take();
    await until("the panel with the note", () => !$("side").hidden && sideFrontName() === "notes.md");
    // The lit sign pressed again hides the column. Filling the window without it, the panel's tabs start after the buttons at the top left.
    sign("files").click();
    expect(!state.listed && !document.querySelector("#rail-lists .on") && $("list").offsetParent === null, "the lit sign did not hide the column");
    $("side-wide").click();
    const [start, room] = [$("side-scope").getBoundingClientRect().left, $("chrome").getBoundingClientRect().right];
    $("side-wide").click();
    sign("files").click();
    expect(listed("files"), "the sign did not bring the column back");
    expect(start >= room, `the tabs began at ${start}, under the buttons at the top left, which end at ${room}`);
    // The tab in front can be closed, by a button that shows.
    expect(getComputedStyle(one(".close", sideFront()!)).opacity === "1", "the tab in front had no close button");
    // A link to a file's line, as `notes.md:3`, opens that file.
    press(sideTabs()[0]);
    await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
    [...page()!.querySelectorAll("a")].find((link) => link.textContent === "its third line")!.click();
    await until("the note, not a file named for its line", () => sideNames() === "README.md,notes.md" && sideFrontName() === "notes.md");
    // A `file:` URL, as Antigravity links a file, opens that file; its tab then closes, and the note comes to the front again.
    press(sideTabs()[0]);
    await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
    [...page()!.querySelectorAll("a")].find((link) => link.textContent === "by its URL")!.click();
    await until("the file its URL names", () => sideFrontName() === "new.md");
    one(".close", sideFront()!).click();
    press(sideTabs().find((tab) => one(".title", tab).textContent === "notes.md")!);
    await until("the note in front", () => sideNames() === "README.md,notes.md" && sideFrontName() === "notes.md");

    // Live preview draws the Markdown in its editor, each mark shown only where the cursor is, and edits and saves.
    press(sideTabs()[0]);
    await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
    // As in Obsidian, the file's controls show only under the pointer, and one button goes from reading to editing.
    expect(getComputedStyle(one(`${VIEW} .file-tools`)).opacity === "0", "the file's controls showed with no pointer over the file");
    one(`${VIEW} .file-tools [aria-label='Live preview']`).click();
    const readme = `${repo}/README.md`;
    const written = await onDisk(readme);
    const lineOf = (text: string) => all(".cm-line", sideEditor().contentDOM).find((line) => line.textContent?.includes(text));
    await until("the heading drawn", () => document.querySelector(`${VIEW} .cm-editor`) && lineOf("Title")?.classList.contains("cm-md-h1") && lineOf("Title")!.textContent === "Title");
    expect(lineOf("是逻辑")!.textContent!.startsWith("卷（Volume）是") && sideEditor().contentDOM.querySelector(".cm-md-check") && sideEditor().contentDOM.querySelector(".cm-md-link[data-href='notes.md']"), "the bold, the task or the link was not drawn");
    sideEditor().dispatch({ selection: { anchor: sideEditor().state.doc.toString().indexOf("# Title") + 3 } });
    await until("the heading's mark where the cursor is", () => lineOf("Title")!.textContent === "# Title");
    sideEditor().dispatch({ selection: { anchor: sideEditor().state.doc.length } });
    await until("the heading's mark hidden again", () => lineOf("Title")!.textContent === "Title");
    sideEditor().dispatch({ changes: { from: sideEditor().state.doc.length, insert: "Added.\n" } });
    sideEditor().focus();
    key("s", { metaKey: true });
    await until("the live edit saved", async () => (await onDisk(readme)) === `${written}Added.\n`);
    await files("write", { path: readme, text: written, force: true });
    // ⌘E reads it again, as in Obsidian.
    sideEditor().focus();
    key("e", { metaKey: true });
    await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
    press(sideTabs().find((tab) => one(".title", tab).textContent === "notes.md")!);

    // Its source edits and saves; a change made elsewhere comes in unless typing is in the way.
    const view = (await until("the source", async () => {
      if (document.querySelector(`${VIEW} .cm-editor`)) return true;
      // Source is under More.
      document.querySelector<HTMLElement>(`${VIEW} .file-tools [aria-label=More]`)?.click();
      all("[role^=menuitem]", document.body).find((item) => item.textContent?.includes("Source"))?.click();
      return false;
    }), sideEditor());
    view.dispatch({ changes: { from: view.state.doc.length, insert: "Four\n" } });
    await until("the unsaved mark", () => document.querySelector("#side-tabs .tab.front .unsaved-dot:not([hidden])"));
    view.focus();
    key("s", { metaKey: true });
    await until("the save", async () => (await onDisk(notes)) === "One\nTwo, changed\nThree\nFour\n" && !document.querySelector("#side-tabs .tab.front .unsaved-dot:not([hidden])"));
    await files("write", { path: notes, text: "One\nFive\n", force: true });
    await until("the change made elsewhere", () => sideEditor().state.doc.toString() === "One\nFive\n", 8000);
    sideEditor().dispatch({ changes: { from: 0, insert: "Mine\n" } });
    await files("write", { path: notes, text: "Other\n", force: true });
    await until("the banner", () => !inView(".file-banner").hidden, 8000);
    all("button", inView(".file-banner")).find((button) => button.textContent === "Save mine")!.click();
    await until("my text saved", async () => (await onDisk(notes)) === "Mine\nOne\nFive\n" && inView(".file-banner").hidden);

    // With Vim's keys, chosen in Settings, `dd` cuts a line and `:w` saves.
    const editorKeys = (value: string) => one(`#editor-keys-choice [data-value=${value}]`).click();
    editorKeys("vim");
    await until("Vim's keys", () => sideEditor().scrollDOM.classList.contains("cm-vimMode"));
    sideEditor().dispatch({ selection: { anchor: 0 } });
    sideEditor().focus();
    key("d");
    key("d");
    await until("the line cut", () => sideEditor().state.doc.toString() === "One\nFive\n");
    key(":");
    const command = await until("Vim's command line", () => document.querySelector<HTMLInputElement>(`${VIEW} .cm-vim-panel input`));
    command.value = "w";
    key("Enter", { keyCode: 13 }); // Vim's command line reads the old key code.
    await until("the save by :w", async () => (await onDisk(notes)) === "One\nFive\n" && !document.querySelector("#side-tabs .tab.front .unsaved-dot:not([hidden])"));
    editorKeys("standard");
    await until("the usual keys", () => !sideEditor().scrollDOM.classList.contains("cm-vimMode"));

    // ⌘W in the editor closes its tab, not the pane.
    sideEditor().focus();
    key("w", { metaKey: true });
    await until("the tab closed", () => sideNames() === "README.md" && pane.node.isConnected);

    // The tab still open is listed above the tree, as the one in front.
    expect(all("#files-open .side-row.on .name").map((row) => row.textContent).join() === "README.md", `Open listed ${$("files-open").textContent}`);

    // The line under the Open part drags it shorter, down to a row.
    const top = $("files-open").getBoundingClientRect().top;
    pointer($("files-split"), "pointerdown", [100, top + 30]);
    pointer($("files-split"), "pointermove", [100, top + 4]);
    pointer($("files-split"), "pointerup", [100, top + 4]);
    expect(!$("files-split").hidden && $("files-open").style.maxHeight === "36px", `the Open part was dragged to ${$("files-open").style.maxHeight}`);
    $("files-open").style.maxHeight = "";
    localStorage.removeItem("noema-deck-files-open-height");

    // Search finds a file by the letters of its name, and text in the folder's files, each place under its file; a place opens the file there.
    const search = (field: HTMLInputElement, text: string) => {
      field.value = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    sign("search").click();
    await until("the Search list", () => listed("search") && document.activeElement === $("search-text") && $("files-pick").offsetParent === null);
    search($("search-text"), "nts");
    await until("the name found", () => document.querySelector("#search-found .found-name .name")?.textContent === "notes.md");
    search($("search-text"), "five");
    const place = await until("the text found", () => document.querySelector<HTMLElement>("#search-found .found-line"));
    expect(one(".found-text", place).textContent === "Five" && one("mark", place).textContent === "Five" && one("#search-found .found-file .name").textContent === "notes.md", `the search found ${$("search-found").textContent}`);
    place.click();
    await until("the file at the place", () => sideFrontName() === "notes.md" && document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).number === 2);
    one(".close", sideFront()!).click();
    await until("the tab closed again", () => sideNames() === "README.md");

    // Source Control lists the folder's commits under its changes, and one opens as what it changed, which cannot be put back.
    sign("changes").click();
    const commit = await until("the commits", () => (listed("changes") ? document.querySelector<HTMLElement>("#folder-source .side-row.commit") : null));
    expect(all("#folder-source .side-row.commit .name").map((row) => row.textContent).join() === "First" && one(".ref", commit).textContent === "main" && $("source-branch").textContent === "main", `the history read ${$("folder-source").textContent} on ${$("source-branch").textContent}`);
    commit.click();
    await until("what the commit changed", () => sideFrontName() === "Changes" && all(".change-head .name", inView(".changes-list")).map((row) => row.textContent).join() === "README.md,notes.md" && inView(".picker .from").textContent === "before");
    await until("its comparisons", () => all(".change-editor", inView(".changes-list")).length === 2);
    expect(!inView(".changes-list").querySelector(".cm-revert") && !document.querySelector(`${VIEW} .session-chip`), "a commit's change offered to be put back, or to show only the session's");
    one(".close", sideFront()!).click();
    await until("the tab closed again", () => sideNames() === "README.md");
    sign("files").click();

    // ⌘-click on a path with a line opens the file there.
    typeIn(term.textarea!, `clear && echo 'see notes.md:2'\r`);
    const lines = () => screenText(pane).split("\n");
    await until("the text", () => lines().some((line) => line.startsWith("see ")));
    const link = (await linksOn(term, lines().findIndex((line) => line.startsWith("see ")) + 1)).find((found) => found.text === "notes.md:2");
    expect(link, "no link to notes.md:2");
    await clickLink(term, link);
    await until("the file at its line", () => document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).number === 2);

    // The core tells which files a session's agent wrote.
    const alpha = state.snapshot.sessions.find((session) => session.title === "Alpha")!;
    const { changes } = await files("changes", { folder: repo, session: { agent: alpha.agent, id: alpha.id } });
    expect(changes?.written?.join() === "notes.md", `Alpha wrote ${changes?.written}`);

    // The strip's first button shows the folder's own tabs beside the pane, and the session's again; what the pane's program shows brings the session's back.
    expect(sideNames() === "README.md,notes.md" && !$("side-scope").classList.contains("on"), `the session's tabs were ${sideNames()}`);
    $("side-scope").click();
    await until("the folder's tabs", () => $("side-scope").classList.contains("on") && sideNames() === "" && $("side").classList.contains("blank") && shared.panel.root === repo);
    all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("new.md"))!.click();
    await until("a file among the folder's tabs", () => sideNames() === "new.md");
    typeIn(term.textarea!, "noema-ade show notes.md:1\r");
    await until("the session's tabs back", () => !$("side-scope").classList.contains("on") && sideFrontName() === "notes.md" && sideNames() === "README.md,notes.md");
    $("side-scope").click();
    await until("the folder's tabs kept", () => sideNames() === "new.md");
    one(".close", sideFront()!).click();
    $("side-scope").click();
    await until("the session's tabs", () => !$("side-scope").classList.contains("on") && sideNames() === "README.md,notes.md");

    sign("sessions").click();
    expect(listed("sessions") && $("list-body").offsetParent !== null, "the sessions' list did not come back");
    sideClear();
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["Folders shows the folder the active pane works in: its tree, changes, links and the sessions that wrote a file in the list, its files in the middle with the keys for search and tabs, and the panes docked beside, where a pane's `show` lands, and Sessions puts all back", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const { term } = pane;
    typeIn(term.textarea!, `cd "$(dirname "$NOEMA_ADE_STORE")/repo" && clear\r`);
    await until("the pane's folder", () => $("files-pick").title.endsWith("/repo"));
    const box = (node: Element) => node.getBoundingClientRect();
    const foldered = () => document.body.classList.contains("foldered");
    try {

    // The switch turns to Folders, which takes the folder the pane works in, and to the list that view was left on: its tree.
    $("show-folders").click();
    await until("the Folders view", () => foldered() && $("files-pick").title.endsWith("/repo") && listed("files"));
    expect($("views").dataset.view === "folders" && $("show-folders").classList.contains("on") && !$("show-shell").classList.contains("on"), "the switch did not turn to Folders");
    expect($("list-body").offsetParent === null && $("new-session").offsetParent === null, "the list still showed the sessions");
    const laid = () => Math.abs(box($("side")).left - box($("list")).right) <= 1 && Math.abs(box($("side")).right - box($("shell")).left) <= 1 && Math.abs(box($("shell")).right - innerWidth) <= 1;
    await until("the middle between the list and the panes", laid).catch((error) => {
      throw new Error(`${error.message}: the middle lies from ${box($("side")).left} to ${box($("side")).right}, the panes from ${box($("shell")).left}, the list to ${box($("list")).right}`);
    });
    expect($("side-wide").offsetParent === null && $("side-scope").offsetParent === null, "the middle kept the side panel's own buttons");
    // The edge between the two drags what stands beside wider, here the panes, and a double click gives it its usual width.
    const drag = (to: number) => ["pointerdown", "pointermove", "pointerup"].forEach((type, nth) => pointer($("board-edge"), type, [nth ? to : box($("board-edge")).left + 3, 300]));
    const dock = box($("shell")).width;
    drag(innerWidth - dock - 40);
    expect(Math.abs(box($("shell")).width - dock - 40) <= 1 && laid(), `the edge left the panes ${box($("shell")).width} px wide, from ${dock}`);
    $("board-edge").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(Math.abs(box($("shell")).width - 460) < 1 && laid(), `a double click left the panes ${box($("shell")).width} px wide`);

    // The folder heads the list, and ⌘F puts the keys in the Search list, which finds a file by its name.
    await until("the tree", () => all(".side-row", $("files-tree")).some((row) => row.textContent?.includes("README.md")));
    expect($("files-pick").offsetParent !== null && $("files-root").textContent === "repo", "the list was not headed by the folder");
    (document.activeElement as HTMLElement).blur();
    key("f", { metaKey: true });
    await until("the Search list", () => listed("search") && document.activeElement === $("search-text"));
    $("search-text").value = "notes";
    $("search-text").dispatchEvent(new Event("input", { bubbles: true }));
    await until("the file found", () => all("#search-found .found-name .name").map((row) => row.textContent).join() === "notes.md");
    sign("files").click();
    await until("the tree back", () => listed("files") && all(".side-row", $("files-tree")).some((row) => row.textContent?.includes("README.md")));

    // A file of the tree opens in the middle, its sign told by what it holds.
    const readme = all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("README.md"))!;
    expect(readme.querySelector("svg[data-file=text]"), "a Markdown file was not drawn as words");
    readme.click();
    await until("the file in the middle", () => sideFrontName() === "README.md" && document.querySelector(`${VIEW} .markdown`));
    all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("notes.md"))!.click();
    await until("the note in the middle", () => sideFrontName() === "notes.md");

    // Links: the note that links to it, each place under it with the link marked, and the session whose agent wrote it.
    const tab = (name: string) => sign(name).click();
    tab("links");
    await until("what links to it", () => listed("links") && $("files-tree").offsetParent === null && $("links-file").textContent === "notes.md" && all(".side-row:not(.link-place) .name", $("folder-linked")).map((row) => row.textContent).join() === "README,Alpha" && all(".link-place mark", $("folder-linked")).length >= 2);

    // Changes: Source Control stages a file and takes it out again, as VS Code does, and a file opens as its comparison.
    tab("changes");
    const changed = await until("the changes in the list", () => all(".side-row", $("folder-source")).find((row) => row.textContent?.includes("new.md")));
    expect(!$("source-branch").hidden && $("source-branch").textContent && one(".count", sign("changes")).textContent && $("folder-compare").offsetParent !== null && $("files-fold").offsetParent === null, "the branch, the count or the list's own tool was not shown");
    changed.querySelector<HTMLElement>('.tool[title="Stage changes"]')!.click();
    const staged = await until("the file staged", () => all(".group-head", $("folder-source")).some((head) => head.textContent?.startsWith("Staged Changes")) ? all(".side-row", $("folder-source")).find((row) => row.textContent?.includes("new.md") && row.querySelector('.tool[title="Unstage changes"]')) : undefined);
    staged.querySelector<HTMLElement>('.tool[title="Unstage changes"]')!.click();
    const back = await until("the file unstaged", () => !all(".group-head", $("folder-source")).some((head) => head.textContent?.startsWith("Staged Changes")) ? all(".side-row", $("folder-source")).find((row) => row.textContent?.includes("new.md") && row.querySelector('.tool[title="Stage changes"]')) : undefined);
    back.click();
    await until("the change in the middle", () => sideFrontName() === "new.md" && sideNames() === "README.md,notes.md,new.md");
    tab("files");

    // What the pane's own program shows lands in the middle, the pane working in the folder shown.
    typeIn(term.textarea!, "noema-ade show README.md\r");
    await until("the pane's file in the middle", () => sideFrontName() === "README.md" && screenText(pane).includes("Shown in the side panel."));
    expect(foldered() && sideNames() === "README.md,notes.md,new.md", `the tabs were ${sideNames()}`);

    // The toggle at the window's corner hides the panes and brings them back.
    one(".side-toggle").click();
    await until("the panes hidden", () => !document.body.classList.contains("beside") && getComputedStyle($("shell")).visibility === "hidden" && Math.abs(box($("side")).right - innerWidth) <= 1);
    expect(one(".side-toggle").closest("#side-strip"), "the toggle left the window's corner");
    one(".side-toggle").click();
    await until("the panes back", () => document.body.classList.contains("beside") && laid());

    // Sessions puts the panes back in the middle, with the pane's own panel, which took none of this, and the list that view was left on.
    $("show-shell").click();
    await until("the Sessions view", () => !foldered() && listed("sessions") && Math.abs(box($("shell")).left - box($("list")).right) <= 1 && $("views").dataset.view === "shell");
    expect($("side").hidden && $("list-body").offsetParent !== null, "the side panel or the list did not come back as they were");
    // The map is the sessions' own: it opens from their head, the switch still names Sessions, and its button goes back to the panes.
    $("show-map").click();
    expect($("shell").hidden && $("show-map").classList.contains("on") && $("show-shell").classList.contains("on") && $("views").dataset.view === "shell" && listed("sessions"), "the map did not open as the sessions' own");
    $("show-map").click();
    expect(!$("shell").hidden && !$("show-map").classList.contains("on") && !foldered(), "the map's button did not go back to the panes");
    side();
    expect(sideNames() === "", `the pane's own panel held ${sideNames()}`);
    // Beside the panes the panel has a width of its own, which the same edge drags.
    drag(innerWidth - 600);
    expect(Math.abs(box($("side")).width - 600) < 1, `the edge left the panel ${box($("side")).width} px wide`);
    // The panel, just shown, slides to its place beside the panes.
    await until("the panel beside the panes", () => Math.abs(box($("shell")).right - box($("side")).left) <= 1);
    $("board-edge").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(Math.abs(box($("side")).width - 560) < 1 && getComputedStyle($("board-edge")).display === "block", `a double click left the panel ${box($("side")).width} px wide`);
    side(false);
    expect(getComputedStyle($("board-edge")).display === "none", "the edge stayed with nothing beside the panes");

    // The folder keeps its tabs for the next time, and for the next run where the page can keep anything.
    key("2", { ctrlKey: true, metaKey: true });
    await until("the folder's tabs again", () => foldered() && sideNames() === "README.md,notes.md,new.md");

    // The middle's + starts a shell in the folder shown, and a right click in the tree one where the file lies; each joins the panes at the right.
    const root = $("files-pick").title;
    const beside = panes.length;
    const shells = [
      () => ($("side-add").click(), choose("Terminal")),
      () => {
        all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("README.md"))!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 90, clientY: 200 }));
        choose("Open in Terminal");
      },
    ];
    for (const open of shells) {
      open();
      const shell = await until("the shell", () => (panes.length === beside + 1 && newest().id != null ? newest() : null));
      expect(foldered() && shell.shell && root.endsWith(shell.folder!.replace(/^~/, "")), `the shell opened in ${shell.folder}, not ${root}`);
      one(".close", shell.tab).click();
      await until("the shell closed", () => panes.length === beside);
    }

    // The keys of Sessions turn round with the boards: ⌘P goes to a file of the folder, from a pane too, and ⌥⌘P to a session, showing the dock if it was hidden.
    pane.term.focus();
    const other = sideNames().split(",").find((name) => name !== sideFrontName())!;
    expect(goTo() === `README.md,notes.md,new.md > ${other}` && $("commands-input").placeholder.includes("file"), `in Folders ⌘P offered ${offeredTabs()}`);
    take();
    await until("the folder's other file", () => sideFrontName() === other && $("side").contains(document.activeElement));
    one(".side-toggle").click();
    expect(!state.docked, "the dock did not hide");
    expect(goTo(true) === `${pane.title.textContent} > ${pane.title.textContent}` && $("commands-input").placeholder.includes("session"), `in Folders ⌥⌘P offered ${offeredTabs()}`);
    take();
    await until("the session beside the files", () => foldered() && state.docked && pane.node.contains(document.activeElement));
    // From the monitor, which Folders may be left for, ⌘P comes back to a file.
    key("4", { ctrlKey: true, metaKey: true });
    expect(goTo().startsWith("README.md,notes.md,new.md > "), `on the monitor ⌘P offered ${offeredTabs()}`);
    take();
    await until("the folder's files again", () => foldered() && $("monitor").hidden && sideFrontName() === "README.md");

    // Out of a pane, the keys for tabs are for the folder's own: they cycle them and close the one in front, and the pane stays.
    (document.activeElement as HTMLElement).blur();
    const before = sideFrontName();
    key("]", { code: "BracketRight", shiftKey: true, metaKey: true });
    await until("the next tab of the folder", () => sideFrontName() !== before);
    key("1", { metaKey: true });
    await until("the folder's first tab", () => sideFrontName() === "README.md");
    (document.activeElement as HTMLElement).blur();
    key("w", { metaKey: true });
    await until("the folder's tab closed", () => sideNames() === "notes.md,new.md");
    expect(panes.includes(pane) && foldered(), "⌘W out of a pane closed the pane");
    expect(localStorage.getItem("noema-deck-view") !== "folders" || localStorage.getItem("noema-deck-folders")?.includes("notes.md"), `the folders kept were ${localStorage.getItem("noema-deck-folders")}`);
    while (sideTabs().length) one(".close", sideTabs()[0]).click();
    } finally {
      // The steps that follow start from the Sessions view, with the panes showing.
      if (!document.body.classList.contains("beside")) one(".side-toggle").click();
      $("show-shell").click();
    }
    await until("the Sessions view", () => !foldered());
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a pane takes a Mac's editing keys, ⌘K clears it, ⌘T and ⌘D open where it works, and dropped files come as paths", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const first = newest();
    const { term } = first;
    term.focus();
    const sent: string[] = [];
    const heard = term.onData((data) => sent.push(data));
    const keys: [KeyboardEventInit, string][] = [
      [{ key: "ArrowLeft", metaKey: true }, "\x01"],
      [{ key: "ArrowRight", metaKey: true }, "\x05"],
      [{ key: "Backspace", metaKey: true }, "\x15"],
      [{ key: "ArrowLeft", altKey: true }, "\x1bb"],
      [{ key: "ArrowRight", altKey: true }, "\x1bf"],
      [{ key: "Delete", altKey: true }, "\x1bd"],
      [{ key: "Enter", shiftKey: true }, "\n"],
    ];
    for (const [init, text] of keys) {
      if (!mac && !init.shiftKey) continue;
      term.textarea!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
      const got = sent.splice(0).join("");
      expect(got === text, `${JSON.stringify(init)} sent ${JSON.stringify(got)}`);
    }
    heard.dispose();

    const folder = state.snapshot.sessions.find((session) => session.folder)?.folder;
    typeIn(term.textarea!, `seq 1 100; cd '${folder}/topics'\r`);
    await until("the numbers", () => term.buffer.active.length > term.rows + 50);
    expect(!key("k", { metaKey: true }), "⌘K in the pane ran nothing");
    expect(term.buffer.active.length === term.rows, `the pane kept ${term.buffer.active.length - term.rows} lines of scrollback`);
    expect(document.activeElement !== $("search-text"), "⌘K in the pane searched instead");
    expect(!key("f", { metaKey: true }) && document.activeElement === $("search-text"), "⌘F did not open the search");
    sign("sessions").click();
    term.focus();

    key("t", { metaKey: true });
    await until("a shell beside", () => panes.at(-1) !== first && newest().id != null);
    const second = newest();
    // The new shell takes the keys from the one it opened from.
    await until("the keys in the new shell", () => second.node.contains(document.activeElement));
    expect(second.folder!.endsWith("/topics"), `the new shell opened in ${second.folder}`);
    key("v", { ctrlKey: true, metaKey: true });
    await until("a split", () => panes.at(-1) !== second && newest().id != null);
    expect(newest().folder!.endsWith("/topics"), `the split opened in ${newest().folder}`);

    // Files dropped from Finder come as their paths, escaped for a shell.
    const box = one(".xterm-screen", second.node).getBoundingClientRect();
    const dropped: string[] = [];
    const listening = second.term.onData((data) => dropped.push(data));
    expect(dropFiles(["/tmp/a b.txt", "/tmp/(c)"], box.left + 40, box.top + 40), "no pane took the dropped files");
    listening.dispose();
    expect(dropped.join("").includes("/tmp/a\\ b.txt /tmp/\\(c\\) "), `the drop typed ${JSON.stringify(dropped.join(""))}`);
    for (const node of all(".close", $("open-list"))) node.click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a pane answers what an agent asks of its terminal, and tells a program that asks of keys in full", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const { term } = pane;
    term.focus();
    await until("the shell's prompt", () => screenText(pane).includes("$"));
    // What each agent asks at start, and the letters and digits of each answer:
    // which terminal this is, whether characters are measured whole, and
    // which keys it is told of in full, having asked for some.
    const asks = [
      ["\\033[>q", "\\", "PNoemaADE"],
      ["\\033[?2027$p", "y", "20273"],
      ["\\033[>5u\\033[?u\\033[<u", "u", "5"],
    ];
    for (const [ask, last, answer] of asks) {
      // Read up to the answer's last character. The words are split so that only the answer spells them.
      typeIn(term.textarea!, `printf '${ask}'; IFS= read -rs -t 5 -d '${last}' heard; echo "hea""rd-$(printf %s "$heard" | tr -cd 'A-Za-z0-9')"\r`);
      await until(`an answer to ${ask}`, () => screenText(pane).includes("heard-"));
      expect(screenText(pane).includes(`heard-${answer}`), `${ask} was answered ${JSON.stringify(screenText(pane).split("\n").find((line) => line.includes("heard-")))}`);
      typeIn(term.textarea!, "clear\r");
      await until("a clear screen", () => !screenText(pane).includes("heard-"));
    }

    // An emoji takes two cells, as do several signs that draw as one.
    const written = (text: string) => new Promise<void>((done) => term.write(text, done));
    await until("the shell's prompt", () => screenText(pane).includes("$"));
    for (const [name, emoji] of Object.entries({ wrench: "\u{1F527}", family: "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", warning: "\u26A0\uFE0F" })) {
      await written(`\r\x1b[2K${emoji}`);
      expect(term.buffer.active.cursorX === 2, `the ${name} emoji took ${term.buffer.active.cursorX} cells`);
    }
    await written("\r\x1b[2K");

    // A program that asked hears ⇧⏎, ⌥⏎ and ⎋ as themselves, and ⌘ keys stay the Mac's.
    const sent: string[] = [];
    const heard = term.onData((data) => sent.push(data));
    const press = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      term.textarea!.dispatchEvent(event);
      return [sent.splice(0).join(""), event.defaultPrevented];
    };
    await written("\x1b[>5u");
    const full: [KeyboardEventInit, string][] = [
      [{ key: "Enter", code: "Enter", keyCode: 13, shiftKey: true }, "\x1b[13;2u"],
      [{ key: "Escape", code: "Escape", keyCode: 27 }, "\x1b[27u"],
      [{ key: "a", code: "KeyA", keyCode: 65 }, "a"],
    ];
    if (mac) full.push([{ key: "Enter", code: "Enter", keyCode: 13, altKey: true }, "\x1b[13;3u"]);
    for (const [init, text] of full) {
      const [got] = press(init);
      expect(got === text, `told of keys in full, ${JSON.stringify(init)} sent ${JSON.stringify(got)}`);
    }
    if (mac) {
      const [got, taken] = press({ key: "c", code: "KeyC", keyCode: 67, metaKey: true });
      expect(got === "" && !taken, `⌘C was sent to the program as ${JSON.stringify(got)}, or kept from the menu`);
    }
    await written("\x1b[<u");
    typeIn(term.textarea!, "\x15"); // Clears what the keys above typed at the shell's prompt.
    sent.splice(0);
    const [plain] = press({ key: "Enter", code: "Enter", keyCode: 13, shiftKey: true });
    expect(plain === "\n", `no longer told of keys in full, ⇧⏎ sent ${JSON.stringify(plain)}`);
    heard.dispose();

    for (const node of all(".close", $("open-list"))) node.click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["⇧⌘F finds text in a pane, match by match, and ⎋ puts the bar away", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const { term } = pane;
    term.focus();
    // The command spells the word apart, so only its output holds it.
    typeIn(term.textarea!, "clear; w=need; echo ${w}le one; echo plain; echo ${w}le two; echo ${w}le three\r");
    const shown = (text: string) => screenText(pane).split("\n").includes(text);
    await until("the lines", () => shown("needle three"));
    expect(!key("f", { shiftKey: true, metaKey: true }), "⇧⌘F ran nothing");
    const { input, count } = pane.find;
    expect(!pane.find.node.hidden && document.activeElement === input, "the find bar did not open with the keys in it");
    const look = (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const press = (init: KeyboardEventInit) => input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
    look("needle");
    await until("the first match", () => count.textContent === "1/3");
    press({ key: "Enter" });
    await until("the next match", () => count.textContent === "2/3");
    press({ key: "Enter", shiftKey: true });
    await until("the match before", () => count.textContent === "1/3");
    // The bar keeps ⌘G and ⇧⌘G for itself, though ⇧⌘G lists the changes elsewhere.
    press({ key: "g", code: "KeyG", metaKey: true });
    await until("⌘G's match", () => count.textContent === "2/3");
    press({ key: "g", code: "KeyG", metaKey: true, shiftKey: true });
    await until("⇧⌘G's match", () => count.textContent === "1/3");
    expect($("list").dataset.list === "sessions", `⇧⌘G in the find bar also showed the ${$("list").dataset.list} list`);
    look("Needle");
    await until("no match for a capital", () => count.textContent === "No results");
    press({ key: "Escape" });
    expect(pane.find.node.hidden && document.activeElement === term.textarea, "⎋ did not put the bar away and give the keys back");
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a reader keeps their place while hiding the list wraps the lines again and makes a program draw again", async () => {
    // Each program prints lines too long for the pane beside the list, which
    // xterm.js wraps there and joins again without it, as it does an agent's:
    // joined, the rows above the reader went, and the view slid down. Then it
    // draws again at the new width. One draws its screen as a frame of its own
    // (DEC 2026), as Claude Code does. The other clears even the scrollback and
    // prints it all, at once the first time and a while later the next, as a
    // busy agent might.
    const programs = {
      "draws its screen again": "draw() { printf '\\033[?2026h\\033[H\\033[J'; say 250; printf '\\033[?2026l'; }",
      "prints everything again": "draw() { [ $n -ge 2 ] && sleep 0.4; printf '\\033[2J\\033[3J\\033[H'; say 1; }",
    };
    for (const [does, draw] of Object.entries(programs)) {
      newShell();
      await until("a shell", () => panes.at(-1)?.id != null);
      const pane = newest();
      const { term } = pane;
      const buffer = term.buffer.active;
      const width = term.cols + 12;
      // Without job control, the shell hears of the size, not the `sleep` it waits on.
      const script = `set +m; n=0; pad=$(printf '%${width - 26}s' '' | tr ' ' .); say() { i=$1; while [ $i -le 300 ]; do printf 'line %d of what was said %s\\n' $i "$pad"; i=$((i+1)); done; }; ${draw}; trap 'n=$((n+1)); draw' WINCH; say 1; while :; do sleep 0.05; done\r`;
      typeIn(term.textarea!, script);
      const row = (start: string) => screenText(pane).split("\n").findIndex((text) => text.startsWith(start));
      await until("the lines", () => row("line 300 of") >= 0);
      // The shell may still hear of its first size, and draw again.
      await sleep(500);
      await until("the program to finish drawing", () => !pane.held && row("line 300 of") >= 0);
      const at = "line 120 of";
      term.scrollToLine(row(at));
      const top = () => buffer.getLine(buffer.viewportY)!.translateToString(true);
      await until("the view to glide up to the line", () => top().startsWith(at));
      // What the terminal last drew when the page is painted after a change of
      // size: ADE fits a pane as its box changes, and this observer comes after.
      let drawn = top();
      const draws = coreOf(term)._renderService!.onRender(() => (drawn = top()));
      let shown: string | undefined;
      let cols = term.cols;
      const sizes = new ResizeObserver(() => {
        if (term.cols !== cols) [shown, cols] = [drawn, term.cols];
      });
      sizes.observe(pane.node);
      for (const when of ["the list went", "the list came back"]) {
        let drew = false;
        const clears = term.parser.registerCsiHandler({ final: "J" }, () => {
          drew = true;
          return false;
        });
        shown = undefined;
        key("h", { metaKey: true });
        await until("the pane to change size", () => shown !== undefined);
        expect(term.cols >= width || when !== "the list went", `the pane without the list is too narrow to join the lines: ${term.cols}`);
        expect(shown!.startsWith(at), `a program that ${does}: when ${when}, the first frame showed ${JSON.stringify(shown)}`);
        await until("the program to draw again", () => drew && !pane.held);
        clears.dispose();
        expect(top().startsWith(at), `a program that ${does}: when ${when}, the view moved to ${JSON.stringify(top())}`);
      }
      sizes.disconnect();
      draws.dispose();
      one(".close", pane.tab).click();
      await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    }
    // A shell at its prompt draws nothing at a new width. xterm.js left its
    // scrollbar where the view had been before the lines were wrapped again,
    // and the wheel scrolled from there, hundreds of lines away.
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const { term } = pane;
    const buffer = term.buffer.active;
    const script = `pad=$(printf '%${term.cols}s' '' | tr ' ' .); i=1; while [ $i -le 300 ]; do echo "row $i $pad"; i=$((i+1)); done\r`;
    typeIn(term.textarea!, script);
    await until("the rows", () => buffer.baseY > 500 && !pane.held);
    for (const when of ["the list went", "the list came back"]) {
      const resized = pane.resized;
      key("h", { metaKey: true });
      await until("the pane to change size", () => pane.resized !== resized && !pane.held);
      const foot = buffer.viewportY;
      term.scrollLines(-3);
      await sleep(300);
      const up = foot - buffer.viewportY;
      term.scrollLines(3);
      await sleep(300);
      expect(up === 3 && buffer.viewportY === foot, `when ${when}, three lines up went ${up}, and three down left the view ${foot - buffer.viewportY} above the foot`);
    }
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a pane found again after ADE quit shows what its keeper kept, without answering the questions in it, and has the tabs of its side panel again", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const first = newest();
    // The terminal answers the question once, and the answer shows as typed.
    const script = "clear; printf 'kept words\\033[c'; cat -v\r";
    typeIn(first.term.textarea!, script);
    const answered = "kept words^[[?1;2c";
    await until("the answer", () => screenText(first).includes(answered));
    expect(first.keeper, "the pane has no keeper");
    // Sooner, the first pane would end as one whose program failed at once, and stay.
    await sleep(timing.linger);
    // As when ADE starts again: the pane comes back from what was kept for it.
    state.snapshot.panes = { open: [{ kind: "shell", folder: first.folder!, name: null, keeper: first.keeper, side: { tabs: [{ kind: "changes" }, { kind: "page", url: "http://localhost:9/" }], front: 0 } }], layout: 0 };
    void reopen();
    // While it is found again, which takes a while when another ADE holds it, the pane already names its keeper, so what is kept meanwhile keeps it too.
    expect(newest() !== first && newest().keeper === first.keeper, "the pane being found again named no keeper");
    await until("the pane again", () => panes.at(-1) !== first && newest().id != null && !panes.includes(first));
    const again = newest();
    expect(again.keeper === first.keeper, "the pane came back with another keeper");
    await until("what was kept", () => screenText(again).includes(answered));
    await sleep(300);
    expect(!screenText(again).includes(`${answered}^[`), `the question was answered again: ${JSON.stringify(screenText(again))}`);
    typeIn(again.term.textarea!, "live\r");
    await until("the program to hear the pane again", () => screenText(again).split("live").length > 2);
    // The tabs of its own side panel come back with it, the one in front in front, and a page is not asked for until it is looked at.
    side();
    await until("its panel's tabs", () => state.active === again && sideNames() === "Changes,localhost:9" && sideFrontName() === "Changes");
    expect(!document.querySelector("#side-boards iframe[src]"), "a page out of sight was loaded as ADE started");
    sideClear();
    one(".close", again.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a shell run in the background leaves its tab, runs on after ADE quits, and takes a tab again", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const first = newest();
    typeIn(first.term.textarea!, "clear; echo serving-$((6*7)); sleep 600\r");
    await until("the service", () => screenText(first).includes("serving-42"));
    // Sooner, the pane would end as one whose program failed at once, and stay.
    await sleep(timing.linger);
    first.tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
    expect(offered().includes("Run in background,Stop and close"), `the shell's menu offered ${offered()}`);
    choose("Run in background");
    const row = () => all(".node", $("open-list")).find((node) => one(".title", node).textContent === "Shell");
    const away = () => row()?.classList.contains("away") && getComputedStyle(one("svg", row()!)).color !== getComputedStyle(one(".title", row()!)).color;
    await until("the shell in the background", () => !first.tab.isConnected && $("shell").hidden && away());
    const kept = async (background: boolean) => {
      const { open, layout } = (await snapshot()).panes;
      const [item] = open;
      return open.length === 1 && item.kind === "shell" && !!item.background === background && (layout === null) === background ? open : null;
    };
    const open = await until("it kept without a tab", () => kept(true));

    // As when ADE starts again: its keeper ran it on, and it stays in the background.
    state.snapshot.panes = { open, layout: null };
    void reopen();
    await until("the shell found again", () => panes.at(-1) !== first && newest().id != null && !panes.includes(first));
    const again = newest();
    expect(again.away && !again.tab.isConnected && $("shell").hidden && away(), "the shell found again took a tab");
    row()!.click();
    await until("its tab again", () => again.tab.isConnected && !again.away && !$("shell").hidden && screenText(again).includes("serving-42"));
    await until("it kept as a tab", () => kept(false));
    one(".close", again.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a program that draws its own screen scrolls as far as the wheel turns, and ⌘W and ⇧⌘T close and reopen", async () => {
    expect(!key("t", { metaKey: true }), "⌘T opened no shell");
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const write = (data: string) => new Promise<void>((done) => pane.term.write(data, done));
    const sent: string[] = [];
    const heard = pane.term.onData((data) => sent.push(data));
    const screen = one(".xterm-screen", pane.node);
    // A turn of so many lines and a half, as a trackpad's is rarely whole.
    const turn = (lines: number) => {
      const box = screen.getBoundingClientRect();
      const deltaY = (lines + Math.sign(lines) / 2) * (box.height / pane.term.rows);
      screen.dispatchEvent(new WheelEvent("wheel", { deltaY, clientX: box.left + 30, clientY: box.top + 30, bubbles: true, cancelable: true }));
    };
    // On the alternate screen with the mouse asked for, as Claude Code is, each line is a report.
    await write("\x1b[?1049h\x1b[?1000h\x1b[?1006h");
    turn(3);
    const reports = sent.join("").match(/\x1b\[<65;\d+;\d+M/g) ?? [];
    expect(reports.length === 3, `three lines down sent ${reports.length} reports`);
    // Without the mouse, each line is an arrow key, and turning back drops what was left over.
    sent.length = 0;
    await write("\x1b[?1000l\x1b[?1006l");
    turn(-2);
    expect(sent.join("") === "\x1b[A\x1b[A", `two lines up sent ${JSON.stringify(sent.join(""))}`);
    await write("\x1b[?1049l");
    heard.dispose();
    // ⌘W closes the pane, and ⇧⌘T opens what it ran again.
    expect(!key("w", { metaKey: true }), "⌘W closed nothing");
    await until("the map", () => $("shell").hidden && !panes.includes(pane));
    key("t", { shiftKey: true, metaKey: true });
    await until("the shell again", () => panes[0]?.shell && panes[0].id != null && panes[0].folder === pane.folder);
    key("w", { metaKey: true });
    await until("the map again", () => $("shell").hidden && !panes.length);
  }],
  ["a new session joins its domain at once", async () => {
    expect(!key("n", { metaKey: true }) && !$("starter").hidden, "⌘N offered no new session");
    key("Escape");
    expect($("starter").hidden, "Escape left the new session open");
    $("start-here").click();
    await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
    const chosen = $("starter-domain").selectedOptions[0].textContent;
    expect(chosen === "Memory", `the domain offered was ${chosen}`);
    $("starter-name").value = "Named start";
    $("starter").requestSubmit();
    await until("the agent's first line", () => terminal().includes("fake agent --session-id"));
    expect(terminal().includes("--name Named start"), "the name did not reach the agent");
    await until("the session in Memory", () => count("Memory") === 3);
    expect(titles("domain-sessions").includes("Named start"), `sessions were ${titles("domain-sessions")}`);
  }],
  ["a new session that never got a prompt leaves its domain", async () => {
    one(".tab .close").click();
    await until("the session to leave", () => count("Memory") === 2 && titles("domain-sessions").length === 2);
    expect((await snapshot()).missing.length === 0, "it was left as a missing session");
  }],
  ["a new Codex session joins its domain, then takes the ID Codex chose", async () => {
    await followsId("Codex", "Codex", "01a20000-0000-7000-8000-00000000000a", 3, () => until("the session in Memory", () => count("Memory") === 3));
    expect(state.snapshot.last_agent === "codex", "the agent chosen was not kept");
  }],
  ["a new Antigravity session runs agy, then takes the ID agy chose", async () => {
    await followsId("Antigravity", "agy", "6b4c3a20-0000-4000-8000-00000000000a", 4);
  }],
  ["typing a folder in the name box imports its tree of domains", async () => {
    // The fixture sessions ran in the folder that also holds the fixture tree.
    const work = one(".folder", row("domain-sessions", "Beta")!).textContent;
    doubleClickMap(0.5, 0.9);
    await enterName(`${work}/topics`);
    await until("the imported domains", () => domain("topics") && domain("kernel"));
    const { domains, links: linked } = await snapshot();
    const id = (name: string) => domains.find((item) => item.name === name)?.id;
    const holds = (parent: string, child: string) => linked.some(([a, b]) => a === id(parent) && b === id(child));
    expect(holds("topics", "os") && holds("os", "kernel") && holds("os", "linux"), "the tree lost its shape");
    expect(holds("topics", "memory") && !id(".hidden"), "a folder was missed or a hidden one added");
  }],
  ["arranging lays every domain out by depth, and undoing puts them back", async () => {
    const places = () => state.snapshot.domains.map(({ x, y }) => [Math.round(x), Math.round(y)]);
    const before = JSON.stringify(places());
    $("arrange-map").click();
    await until("new places", () => JSON.stringify(places()) !== before);
    const now = places();
    for (const [at, [x, y]] of now.entries()) {
      for (const [x2, y2] of now.slice(at + 1)) expect(Math.hypot(x - x2, y - y2) > 100, "two domains landed too close");
    }
    expect(toast().startsWith("Arranged"), `the message was "${toast()}"`);
    one("button", $("toast")).click();
    await until("the old places", () => JSON.stringify(places()) === before);
  }],
  ["settings change the theme, mode and typeface, and the core keeps them", async () => {
    const root = document.documentElement;
    const kept = () => state.snapshot.appearance!;
    const page = (name: string) => one(`section[data-page="${name}"]`, $("settings"));
    $("show-settings").click();
    expect(!$("settings").hidden && !page("general").hidden, "the settings did not open at General");
    const chosen = (id: string) => one(`#${id} .on`).dataset.value;
    expect(chosen("face-choice") === "terminal" && chosen("wake-choice") === "open" && chosen("first-agent-choice") === "last", "General did not show how sessions open and start");
    one('[data-page="appearance"]', $("settings-nav")).click();
    // Chat text takes its size at once.
    const size = () => getComputedStyle(root).getPropertyValue("--chat-size");
    one('#chat-size-choice [data-value="15"]').click();
    expect(size() === "15px" && chosen("chat-size-choice") === "15", `chat text was ${size()}`);
    one('#chat-size-choice [data-value="14"]').click();
    // So does its width.
    const width = () => getComputedStyle(root).getPropertyValue("--chat-width");
    one('#chat-width-choice [data-value="1160"]').click();
    expect(width() === "1160px" && chosen("chat-width-choice") === "1160", `chat width was ${width()}`);
    one('#chat-width-choice [data-value="880"]').click();
    const card = (theme: string) => one(`[data-theme="${theme}"]`, $("theme-choice"));
    card("galaxy").click();
    await until("the Galaxy theme", () => root.dataset.theme === "galaxy" && kept().theme === "galaxy");
    expect(root.dataset.mode === "dark" && $("mode-note").textContent, "Galaxy did not keep to its dark mode");
    // Galaxy's terminals paint no ground, and its sky lies behind them. Noema's paint their own.
    const sky = () => getComputedStyle($("shell"), "::before").backgroundImage.includes("sky.svg");
    const terminals = () => `${look.terminal!.allowTransparency ? "clear" : "solid"} ${look.terminal!.theme.background}`;
    expect(terminals() === "clear #07080e00" && sky(), `in Galaxy the terminals were ${terminals()}`);
    card("noema").click();
    one('[data-mode="light"]', $("mode-choice")).click();
    await until("Noema in light", () => root.dataset.theme === "noema" && root.dataset.mode === "light");
    await until("the light mode kept", () => kept().theme === "noema" && kept().mode === "light");
    const ground = getComputedStyle(document.body).backgroundColor;
    expect(ground === "rgb(244, 243, 239)", `the page's ground is ${ground}`);
    expect(terminals() === "solid #fafaf8" && !sky(), `in Noema the terminals were ${terminals()}`);
    // Fonts are chosen from those installed, which macOS always has Menlo among.
    one('[data-page="terminal"]', $("settings-nav")).click();
    expect(page("appearance").hidden && !page("terminal").hidden, "the Terminal page did not show");
    const option = async (name: string) => {
      $("terminal-font").click();
      return until(`${name} in the menu`, () => [...$("font-list").children].find((row) => row.textContent === name));
    };
    (await option("Menlo")).click();
    await until("the typeface kept", () => kept().terminal_font === "Menlo");
    expect(getComputedStyle(root).getPropertyValue("--font-mono").includes("Menlo"), "terminals kept their typeface");
    expect($("terminal-font").textContent === "Menlo" && $("font-menu").hidden, "the menu did not show the choice");
    (await option("Theme default")).click();
    one('[data-mode="system"]', $("mode-choice")).click();
    await until("the default look", () => kept().terminal_font === null && kept().mode === "system");
    one('[data-page="about"]', $("settings-nav")).click();
    // Only the desktop app knows its version.
    if (tauri) await until("the version on the About page", () => /^Version \d+\.\d+\.\d+$/.test($("version").textContent));
    $("close-settings").click();
  }],
  ["a shortcut moves to another key, and the core keeps it", async () => {
    key("/", { code: "Slash", metaKey: true });
    expect(!$("settings").hidden && $("settings-title").textContent === "Shortcuts", "⌘/ did not open the shortcuts");
    const cap = (label: string) =>
      one(".keycap", all("dt", $("key-list")).find((node) => node.textContent === label)!.nextElementSibling!);
    cap("Sidebar").click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", code: "KeyT", metaKey: true, bubbles: true, cancelable: true }));
    expect($("key-note").textContent.includes("already"), "a key in use was taken");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "l", code: "KeyL", metaKey: true, bubbles: true, cancelable: true }));
    await until("the moved key kept", () => state.snapshot.shortcuts?.list === "mod+KeyL");
    expect(cap("Sidebar").textContent === "⌘L", `the key read ${cap("Sidebar").textContent}`);
    $("close-settings").click();
    key("h", { metaKey: true });
    expect(document.body.classList.contains("listed"), "the old key still hid the list");
    key("l", { metaKey: true });
    expect(!document.body.classList.contains("listed"), "the new key did not hide the list");
    key("l", { metaKey: true });
    $("show-settings").click();
    one(".reset", cap("Sidebar").parentElement!).click();
    await until("the key put back", () => !Object.keys(state.snapshot.shortcuts ?? {}).length);
    $("close-settings").click();
  }],
  ["⌘= and ⌘− zoom the window a step at a time, ⌘0 puts it back, and ⇧⌘0 shows every domain", async () => {
    const zoom = (name: string, code: string) => key(name, { code, metaKey: true });
    if (tauri) {
      const width = innerWidth;
      zoom("=", "Equal");
      await until("the window drawn larger", () => innerWidth < width);
      // The map is drawn at the screen's pixels, not stretched to them.
      await until("the map drawn sharp", () => $("map").width === Math.round($("map").clientWidth * devicePixelRatio));
      zoom("-", "Minus");
      zoom("-", "Minus");
      await until("the window drawn smaller", () => innerWidth > width);
      zoom("0", "Digit0");
      await until("the window at its actual size", () => innerWidth === width);
    } else {
      // A browser zooms its own page, so the page leaves these keys to it.
      expect(zoom("=", "Equal") && zoom("-", "Minus") && zoom("0", "Digit0"), "the page kept a zoom key from the browser");
    }
    expect(!key("0", { metaKey: true, shiftKey: true }), "⇧⌘0 ran nothing");
  }],
  ["an agent that keeps its theme has its colours turned over for the new mode, and back, and can reopen in its own", async () => {
    const mode = async (name: string) => {
      one(`[data-mode="${name}"]`, $("mode-choice")).click();
      await until(`the ${name} mode`, () => state.snapshot.appearance!.mode === name);
    };
    await mode("light");
    leaf("Alpha").click();
    await until("Alpha's agent", () => terminal().includes("fake agent --resume"));
    expect(terminal().includes('"theme":"light"'), `the agent was not given the light theme: ${terminal()}`);
    const first = panes[0] as TermPane;
    // The agent writes a word in a colour of its own on one of the 256, as it would for a light ground,
    // and the light mode softens both: the text toward a grey as dark, the pale ground nearer the page.
    const say = (word: string) => send("pane", { command: "write", args: { pane: first.id, data: `\x1b[38;2;10;20;30;48;5;255m${word}\x1b[0m\r` } });
    const colours = (word: string) => {
      const buffer = first.term.buffer.active;
      for (let row = buffer.length - 1; row >= 0; row -= 1) {
        const line = buffer.getLine(row)!;
        const text = line.translateToString(true);
        if (!text.startsWith("got ") || !text.includes(word)) continue;
        const cell = line.getCell(text.indexOf(word))!;
        return `${cell.isFgRGB() && cell.getFgColor().toString(16)} on ${cell.isBgRGB() ? cell.getBgColor().toString(16) : cell.getBgColor()}`;
      }
      return null;
    };
    await say("ink");
    await until("the agent's colours", () => colours("ink") === "15191d on f4f4f4").catch((error) => {
      throw new Error(`${error.message}: ${colours("ink")}`);
    });
    const palette = () => first.term.options.theme!;
    const lightBlack = palette().black;

    // On a dark ground the same word is pale on deep, at once, with the agent still running;
    // its pale ground turns to a faint one, not black, as grounds turn more gently than text.
    await mode("dark");
    await until("the colours turned over", () => colours("ink") === "e1ebf5 on 2e2e2e").catch((error) => {
      throw new Error(`${error.message}: ${colours("ink")}`);
    });
    expect(first.term.options.minimumContrastRatio === 4.5, "text too faint to read was left so");
    expect(palette().black === "#bdc6d3" && lightBlack === "#2c3542", `the light mode's black, ${lightBlack}, was drawn as ${palette().black}`);
    expect(!toast().includes("colours"), `the page said "${toast()}"`);
    // What it writes from now on is turned as it comes, even a sequence that comes in two pieces.
    await say("more");
    await until("its new text turned over", () => colours("more") === "e1ebf5 on 2e2e2e");
    const piece = recolourText("a\x1b[38;2;10;20", turned);
    const whole = recolourText(`${piece.rest};30;48:5:255;31;48;5;7mb`, turned).text;
    expect(piece.text === "a" && whole === "\x1b[38;2;225;235;245;48:2::46:46:46;31;48;5;7mb", `a sequence in two pieces came to ${JSON.stringify(whole)}`);

    // Back in the light, every colour is the agent's own again, softened as before.
    await mode("light");
    await until("the colours back", () => colours("ink") === "15191d on f4f4f4" && colours("more") === "15191d on f4f4f4").catch((error) => {
      throw new Error(`${error.message}: ${colours("ink")}, ${colours("more")}`);
    });
    expect(palette().black === lightBlack && first.again.hidden, "the pane was still treated as out of step");

    // Its pane offers the agent's own dark colours, which take a reopening in place.
    await mode("dark");
    await until("the offer to reopen", () => !first.again.hidden && first.again.title === "Reopen in the agent's own dark colours");
    first.again.click();
    await until("Alpha again", () => !panes.includes(first) && terminal().includes("fake agent --resume"));
    expect(!terminal().includes("theme"), "the agent kept the light theme");
    expect(onScreen() === 1 && panes.length === 1, `${panes.length} panes were open`);
    const reopened = panes[0] as TermPane;
    expect(reopened.term.options.minimumContrastRatio === 1 && reopened.again.hidden && !reopened.turned, "the reopened agent was still treated as out of step");
    await mode("system");
    one(".close", panes[0].tab).click();
    await until("the map", () => $("shell").hidden);
  }],
  ["a session is renamed by a double click on its row, in the agent's own records", async () => {
    const title = one(".title", leaf("Beta")!);
    for (const detail of [1, 2]) title.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
    title.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = title.querySelector("input");
    expect(input, "no name box appeared");
    input.value = "  Beta   renamed ";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await until("the new name", () => leaves().includes("Beta renamed"));
    await sleep(400);
    expect(!document.querySelector(".pane"), "the double click also opened the session");
    const named = (await snapshot()).sessions.find((session) => session.title === "Beta renamed");
    expect(named, "the name did not reach the agent's records");
  }],
  ["Settings › Usage shows each agent's plan limits, as the agent reports them", async () => {
    $("show-settings").click();
    one('[data-page="usage"]', $("settings-nav")).click();
    one('[data-tab="overview"]', $("usage-tabs")).click();
    const plan = (name: string) =>
      [...$("usage-plans").children].find((card) => one("h4", card).textContent === name)?.textContent ?? "";
    await until("every agent's answer", () => plan("Antigravity").includes("Weekly · Gemini") && !$("limits-again").disabled);
    expect(plan("Claude Code").includes("5-hour") && plan("Claude Code").includes("8% used"), `Claude Code's plan read "${plan("Claude Code")}"`);
    expect(plan("Codex").includes("Weekly") && plan("Codex").includes("25% used"), `Codex's plan read "${plan("Codex")}"`);
    expect(plan("Antigravity").includes("25% used"), `Antigravity's plan read "${plan("Antigravity")}"`);
    $("close-settings").click();
  }],
  ["Settings › Usage adds up every agent's tokens, by agent and by session", async () => {
    const stat = (label: string) =>
      all("dt", $("usage-stats")).find((node) => node.textContent === label)?.previousElementSibling!.textContent;
    const pick = (agent: string) => {
      $("usage-agent").value = agent;
      $("usage-agent").dispatchEvent(new Event("change"));
    };
    $("show-settings").click();
    one('[data-tab="analytics"]', $("usage-tabs")).click();
    await until("the tokens", () => stat("Tokens") === "7.0K");
    expect(stat("Replies") === "3", `the replies came to ${stat("Replies")}`);
    expect($("usage-chart").querySelectorAll(".fill").length === 3, "a day's bar did not stack all three agents");
    expect($("usage-legend").children.length === 3, "the legend did not give each agent's share");
    const top = $("usage-top").textContent;
    expect(["Alpha", "Delta", "Epsilon"].every((title) => top.includes(title)), `the sessions were "${top}"`);
    pick("codex");
    await until("Codex alone", () => stat("Tokens") === "2.0K");
    expect(stat("From cache") === "66.7%", `the share from cache was ${stat("From cache")}`);
    pick("");
    $("close-settings").click();
  }],
  ["the profile keeps a name, shows it at the foot of the list, and adds up every day", async () => {
    $("show-profile").click();
    expect(!one('section[data-page="profile"]', $("settings")).hidden, "the profile did not open");
    $("profile-name").value = " Ada Lovelace ";
    $("profile-name").dispatchEvent(new Event("change"));
    await until("the name kept", () => state.snapshot.profile?.name === "Ada Lovelace");
    const foot = `${$("footer-avatar").textContent} ${$("show-profile").title}`;
    expect(foot === "AL Ada Lovelace", `the foot of the rail read "${foot}"`);
    const figure = (label: string) =>
      all("dt", $("profile-stats")).find((node) => node.textContent === label)?.previousElementSibling!.textContent;
    await until("the lifetime figure", () => figure("Lifetime tokens") === "7.0K");
    expect(figure("Current streak") === "1 day", `the streak was ${figure("Current streak")}`);
    expect($("usage-activity").querySelectorAll(".day:not(.shade-0)").length === 1, "the year did not shade today");
    // A picture chosen is drawn, which the window's content policy must allow.
    const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
    canvas.getContext("2d")!.fillRect(0, 0, 40, 30);
    const chosen = new DataTransfer();
    chosen.items.add(new File([(await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png")))!], "me.png", { type: "image/png" }));
    $("avatar-file").files = chosen.files;
    $("avatar-file").dispatchEvent(new Event("change"));
    await until("the picture kept", () => state.snapshot.profile?.avatar?.startsWith("data:image/jpeg;base64,"));
    const drawn = (id: string) => $(id).querySelector("img")?.naturalWidth;
    await until("the picture drawn", () => drawn("avatar-choice") === 256 && drawn("footer-avatar") === 256);
    expect(!$("avatar-remove").hidden, "there was no way to remove the picture");
    $("avatar-remove").click();
    await until("the picture removed", () => !state.snapshot.profile?.avatar && $("footer-avatar").textContent === "AL");
    $("close-settings").click();
  }],
  ["a host of the ssh config shows in the list, and a click opens a shell on it in a tab", async () => {
    const row = () => one('[data-host="lab"]', $("host-list"));
    expect(hostNames().join() === "lab" && one(".meta", row()).textContent === "me@lab.example:2222", `the hosts were ${hostNames()}`);
    row().click();
    await until("the shell there", () => newest()?.host === "lab" && screenText(newest()).includes("reached lab"));
    const pane = newest();
    await until("its tab to name the host", () => pane.title.textContent === "lab" && pane.host === "lab");
    // Hosts is a list of its own on the rail, where the shell stands under its host.
    sign("hosts").click();
    expect(listed("hosts") && row().offsetParent !== null && row().nextElementSibling?.matches(".node.leaf"), "the Hosts list did not show the shell under its host");
    sign("sessions").click();
    await until("no files of this machine for it", () => one(".corner-tools").hidden);
    // It is kept with its host, so the next run reaches the host again.
    await until("the pane kept with its host", async () => (await snapshot()).panes.open.some((item) => item.kind === "shell" && item.host === "lab"));
    // A new tab beside it opens on the same host.
    key("t", { metaKey: true });
    await until("a second shell there", () => panes.at(-1) !== pane && newest().host === "lab" && newest().id != null);
    one(".close", newest().tab).click();
    await until("the host marked as connected", () => row().querySelector(".dot.active"), 20000);
  }],
  ["⇧⌘K offers the hosts, and an address as typed", async () => {
    expect(!key("k", { shiftKey: true, metaKey: true }) && !$("connect").hidden, "⇧⌘K offered no host");
    const choices = () => all(".choice .title", $("connect-list")).map((node) => node.textContent).join();
    expect(choices() === "lab" && document.activeElement === $("connect-input"), `the palette offered ${choices()}`);
    $("connect-input").value = "root@new.example";
    $("connect-input").dispatchEvent(new Event("input"));
    expect(choices() === "Connect to root@new.example", `for an address, the palette offered ${choices()}`);
    $("connect-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await until("a shell at the address", () => $("connect").hidden && newest().host === "root@new.example" && screenText(newest()).includes("reached root@new.example"));
    one(".close", newest().tab).click();
    key("k", { shiftKey: true, metaKey: true });
    key("Escape");
    expect($("connect").hidden, "Escape left the palette open");
  }],
  ["Settings › Hosts tests a host, keeps one added in ADE, deletes it and takes that back, and hides one of the config's", async () => {
    $("add-host").click();
    await until("the form", () => !$("settings").hidden && !$("host-form").hidden && document.activeElement === $("host-name"));
    const rows = () => all("#hosts-table li").map((node) => node.dataset.host).join();
    const tool = (host: string, title: string) => one(`#hosts-table [data-host="${host}"] [title="${title}"]`);
    expect(rows() === "lab", `the page listed ${rows()}`);
    // The page says little: its rows, and no paragraph over them.
    expect(!one('[data-page="hosts"]').querySelector("p:not(#hosts-none)"), "the page explained itself at length");
    $("host-name").value = "Bench";
    $("host-address").value = "-oProxyCommand=evil";
    $("host-save").click();
    await until("the refusal", () => toast().includes("not an address"));
    $("host-address").value = "me@bench.example";
    $("host-folder").value = "~/work";
    $("host-save").click();
    await until("the host kept", () => state.snapshot.hosts?.some((host) => host.name === "Bench" && host.folder === "~/work" && !host.config));
    expect($("host-form").hidden && rows() === "Bench,lab" && hostNames().join() === "Bench,lab", `the hosts were ${rows()}`);
    tool("Bench", "Test").click();
    await until("its answer", () => one('#hosts-table [data-host="Bench"]').querySelector(".note.reached")?.textContent!.startsWith("Answered in "));
    tool("Bench", "Edit").click();
    expect($("host-name").value === "Bench" && !$("host-name").disabled && $("host-form-title").textContent === "Edit Bench", "the form did not show Bench");
    $("host-cancel").click();

    // Deleted from its row, and taken back from the message that says so.
    tool("Bench", "Delete").click();
    await until("the host deleted", () => state.snapshot.hosts?.length === 1 && toast() === "Deleted Bench");
    one("button", $("toast")).click();
    await until("the host back", () => state.snapshot.hosts?.some((host) => host.name === "Bench" && host.folder === "~/work"));
    // A look at the connections while it was deleted left it out, so it is asked again as it comes back.
    await until("its connection marked again", () => document.querySelector('#hosts-table [data-host="Bench"] .dot.active'), 20000);
    // Its menu holds the rest, among it a copy to change.
    tool("Bench", "More").click();
    expect(offered() === "New shell,New session,Monitor,Test,Edit,Duplicate,Copy ssh command,Disconnect,Delete", `the menu offered ${offered()}`);
    choose("Duplicate");
    await until("the copy in the form", () => !$("host-form").hidden && $("host-name").value === "Bench copy");
    expect($("host-address").value === "me@bench.example" && $("host-form-title").textContent === "New host", "the copy was not Bench's");
    $("host-cancel").click();
    tool("Bench", "Delete").click();
    await until("the host deleted again", () => state.snapshot.hosts?.length === 1);

    // A host of the ssh config is changed in the config. ADE keeps a folder and a password for it, and hides it.
    tool("lab", "Edit").click();
    expect($("host-name").disabled && !$("host-password").disabled && $("host-form-title").textContent === "lab · ssh config", "the config's host could be renamed");
    $("host-cancel").click();
    tool("lab", "Hide").click();
    await until("lab out of the lists", () => !hostNames().includes("lab") && rows() === "" && $("hosts-hidden").textContent === "1 hidden");
    $("hosts-hidden").click();
    all("button", one('#hosts-table [data-host="lab"]')).find((node) => node.textContent === "Show")!.click();
    await until("lab back", () => hostNames().join() === "lab" && $("hosts-hidden").hidden);
    $("close-settings").click();
  }],
  ["a host's password is kept in the Keychain, opens the host unasked, and is forgotten", async () => {
    $("add-host").click();
    await until("the form", () => !$("host-form").hidden && document.activeElement === $("host-name"));
    const row = () => one('#hosts-table [data-host="Vault"]');
    const tool = (title: string) => one(`[title="${title}"]`, row());
    const answer = () => row().querySelector(".note.reached, .note.refused")?.textContent ?? "";
    const vault = () => state.snapshot.hosts?.find((host) => host.name === "Vault");
    $("host-name").value = "Vault";
    $("host-address").value = "me@vault.example";
    $("host-password").value = "not the word";
    $("host-save").click();
    await until("the host kept with a password", () => vault()?.password && $("host-form").hidden);
    // The page is told that one is kept, and never which.
    expect(!JSON.stringify(state.snapshot).includes("not the word") && $("host-password").value === "", "the password came back to the page");
    tool("Test").click();
    await until("the refusal", () => answer() === "Vault refused the password ADE keeps for it");
    tool("Edit").click();
    expect($("host-password").placeholder === "Kept in Keychain" && !$("host-forget").hidden, "the form did not say a password is kept");
    $("host-password").value = "open sesame";
    $("host-save").click();
    await until("the form put away", () => $("host-form").hidden);
    tool("Test").click();
    await until("its answer", () => answer().startsWith("Answered in ") && row().querySelector(".dot.active"));

    // With its connection closed, a shell there opens it again with the password, and is asked for none.
    tool("More").click();
    choose("Disconnect");
    await until("the connection closed", () => !row().querySelector(".dot.active"));
    all("button", row()).find((node) => node.textContent === "Connect")!.click();
    await until("a shell there", () => newest()?.host === "Vault" && screenText(newest()).includes("reached me@vault.example"));
    expect($("settings").hidden && !toast().includes("refused"), `the page said "${toast()}"`);
    one(".close", newest().tab).click();

    // Forgotten, the host is asked nothing in the background, and waits for the person.
    one('[data-host="Vault"] [title="More"]', $("host-list")).click();
    choose("Edit");
    await until("the form again", () => !$("settings").hidden && !$("host-form").hidden);
    $("host-forget").click();
    expect($("host-password").placeholder === "Will be forgotten" && $("host-forget").hidden, "the form did not say the password goes");
    $("host-save").click();
    await until("the password forgotten", () => vault() && !vault()!.password && $("host-form").hidden);
    await until("the host marked connected", () => row().querySelector(".dot.active"), 20000);
    tool("More").click();
    choose("Disconnect");
    await until("the connection closed again", () => !row().querySelector(".dot.active"));
    tool("Test").click();
    await until("the host waiting for the person", () => answer().includes("needs you first"));
    tool("Delete").click();
    await until("the host deleted", () => !vault() && toast() === "Deleted Vault");
    $("close-settings").click();
  }],
  ["the list's parts move by a drag and from their menu, and one taken out comes back", async () => {
    const order = () => all("#list-body .part").filter((node) => !node.hidden).map((node) => node.dataset.part).join();
    const rightClick = (node: Element) => node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 200 }));
    expect(order() === "open,tree,scheduled", `the parts were ${order()}`);
    // Scheduled's heading, dragged to above Domains, shows where it would land and lands there.
    const [from, domains] = [centre(one(".fold", $("scheduled-head"))), $("tree-head").getBoundingClientRect()];
    pointer(one(".fold", $("scheduled-head")), "pointerdown", from);
    pointer(document.body, "pointermove", [from[0], from[1] - 10]);
    pointer(document.body, "pointermove", [from[0], domains.top]);
    expect(one('.part[data-part="tree"]').classList.contains("before") && one('.part[data-part="scheduled"]').classList.contains("moving"), "the drag showed no place to land");
    pointer(document.body, "pointerup", [from[0], domains.top]);
    expect(order() === "open,scheduled,tree" && !document.querySelector(".part.before, .part.moving"), `after the drag the parts were ${order()}`);
    const top = (id: "tree" | "routine-list") => $(id).getBoundingClientRect().top;
    // It glides to its place.
    await until("the routines above the domains", () => top("routine-list") < top("tree"));

    // A press that goes nowhere still folds a part.
    one(".fold", $("scheduled-head")).click();
    expect($("routine-list").hidden && $("scheduled-head").classList.contains("folded"), "a click on the heading did not fold its part");
    one(".fold", $("scheduled-head")).click();
    expect(!$("routine-list").hidden, "a second click did not unfold it");

    // The heading's menu moves the part too, and takes it out.
    rightClick($("scheduled-head"));
    expect(offered().includes("Move down") && offered().endsWith("Open,Scheduled,Domains,Reset"), `the menu offered ${offered()}`);
    choose("Move down");
    expect(order() === "open,tree,scheduled", `after the menu the parts were ${order()}`);
    // The button on the heading opens the same menu.
    one(".more", $("scheduled-head")).click();
    expect(offered().includes("Move up") && offered().endsWith("Open,Domains,Scheduled"), `the heading's button offered ${offered()}`);
    choose("Scheduled");
    expect(order() === "open,tree" && !$("parts-hidden").hidden && $("parts-hidden").textContent === "1 hidden", `with Scheduled taken out the parts were ${order()}`);
    // It comes back from the line that says one is out.
    $("parts-hidden").click();
    expect(one('.side-menu .item[aria-checked="false"] .label').textContent === "Scheduled", "the menu did not show Scheduled as taken out");
    choose("Scheduled");
    expect(order() === "open,tree,scheduled" && $("parts-hidden").hidden, `with Scheduled back the parts were ${order()}`);
  }],
  ["the monitor reads a host over ssh, and comes back to this machine", async () => {
    one('[data-host="lab"] [title="Monitor"]', $("host-list")).click();
    await until("the host's reading", () => $("monitor-where").value === "lab" && !$("monitor-body").classList.contains("waiting") && $("monitor-name").textContent, 20000);
    expect($("memory-figure").textContent !== "–" && all("#monitor-processes tbody tr").length > 5, "the host's reading was empty");
    expect($("monitor-panes-part").hidden, "the host's reading listed this machine's panes");
    $("monitor-where").value = "";
    $("monitor-where").dispatchEvent(new Event("change"));
    await until("this machine's reading", () => !$("monitor-body").classList.contains("waiting"), 20000);
    key("3", { ctrlKey: true, metaKey: true });
  }],
  ["a session started on a host joins its domain, and opens there again", async () => {
    await clickDomain("Memory");
    const before = count("Memory");
    $("start-here").click();
    await until("the starter", () => !$("starter").hidden);
    const places = [...$("starter-host").options].map((option) => option.value).join();
    expect(!$("starter-host").hidden && places === ",lab", `the starter offered ${places || "no host"}`);
    $("starter-host").value = "lab";
    $("starter-host").dispatchEvent(new Event("change"));
    const free = all("button", $("starter-agent")).filter((node) => !(node as HTMLButtonElement).disabled);
    expect(free.length === 1 && $("starter-folder").value === "~", "on a host, the starter offered more than Claude Code in its home");
    $("starter-name").value = "On the lab";
    $("starter").requestSubmit();
    await until("the agent there", () => newest()?.host === "lab" && screenText(newest()).includes("fake agent --session-id"));
    const pane = newest();
    expect(screenText(pane).includes("reached lab") && screenText(pane).includes("--name On the lab"), "the agent did not start on the host under its name");
    await until("the session in Memory", () => count("Memory") === before + 1);
    const kept = () => state.snapshot.sessions.find((session) => session.title === "On the lab");
    expect(kept()?.host === "lab" && kept()?.folder === "~", `the session was kept as ${JSON.stringify(kept())}`);
    // Closing its pane leaves it in its domain, though nothing on this machine lists it.
    one(".close", pane.tab).click();
    await until("the pane closed", () => !panes.includes(pane));
    expect(!(await snapshot()).missing.length && kept(), "the session did not stay in its domain");
    leaf("On the lab").click();
    await until("the session again", () => newest()?.host === "lab" && screenText(newest()).includes(`fake agent --resume ${kept()!.id}`));
    for (const node of all(".close", $("open-list"))) node.click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a session reads as a chat from its record and starts its agent with no terminal, its work unfolds to a step's own, and its terminal starts it", async () => {
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden]) .column"));
    const rows = () => [...chat.querySelectorAll(":scope > * > *")].map((row) => row.className.split(" ")[0]).join();
    await until("the turn", () => rows() === "you,work,reply,changed,turn");
    const pane = newest();
    await until("its agent, started as the chat showed", () => pane.runs === "chat" && pane.id !== null && pane.body.hidden);
    expect(one(".you", chat).textContent === "Change the second line of the note.", "the chat did not show what was typed");
    // The picture that came with it is read from the record once its row shows.
    await until("the picture that was sent", () => chat.querySelector<HTMLImageElement>(".you .pictures img")?.naturalWidth === 1);
    expect(one(".reply strong", chat).textContent === "Two, changed", "the reply was not drawn as Markdown");
    const did = one(".sum .did", chat).textContent;
    expect(did === "Thought 2s · read notes.md · edited notes.md · ran 1 command", `the work was told as "${did}"`);
    expect(one(".sum .counts", chat).textContent === "+1−1", `the work's lines were counted as ${one(".sum .counts", chat).textContent}`);
    // The files it changed are a card above the line that ends it, which tells how long it took.
    const card = one(".changed", chat);
    expect(one(".name", card).textContent === "notes.md" && one(".counts", card).textContent === "+1−1", `the changed files read "${card.textContent}"`);
    expect(one(".turn", chat).textContent === "10s", `the turn ended as "${one(".turn", chat).textContent}"`);
    // The last turn's files can be put back from the card, once the person says so there.
    await until("its Undo", () => card.isConnected && card.querySelector(".undo"));
    one(".undo", card).click();
    const whole = chat.closest<HTMLElement>(".chat")!;
    await until("putting back asked", () => asked(whole)?.textContent!.startsWith("Put back the files the agent changed since this message?"));
    answer(whole, "Cancel");
    await until("putting back left", () => !asked(whole));

    // The line unfolds to its steps, and a step to what it was given and answered.
    one(".sum", chat).click();
    const steps = () => all(".steps .line", chat);
    await until("the steps", () => steps().length === 4);
    // The fixture's folder is reached through a link, so its files' paths are told in full: only their ends are compared.
    const told = steps().map((line) => one(".what", line).textContent!.replace(/\S*\/(repo\/notes\.md)/, "$1")).join(" | ");
    expect(told === "ThoughtThe note has three lines. | Read repo/notes.md | Edited repo/notes.md+1−1 | Show the note", `the steps were told as "${told}"`);
    steps()[2].click();
    await until("the edit's lines", () => all(".hunk div", chat).map((line) => line.textContent).join() === "-Two,+Two, changed");
    steps()[3].click();
    await until("the command and what it printed", () => all(".detail pre", chat).map((box) => box.textContent).join(" | ") === "cat notes.md | One\nTwo, changed\nThree");
    // What is unfolded stays so while the record is read again.
    await sleep(1800);
    expect(steps().length === 4 && all(".detail", chat).length === 2, "reading the record again folded the work");

    // A file's name opens the file in the side panel, and the edit's lines show its changes.
    one(".path", steps()[1]).click();
    await until("the note in a tab", () => !$("side").hidden && sideNames().includes("notes.md"));
    one(".counts", steps()[2]).click();
    await until("Changes", () => sideFrontName() === "Changes");

    // Its terminal starts the session on the same tab, and the chat is one switch away.
    const [asChat, asTerminal] = all(".faces button", pane.tools);
    asTerminal.click();
    await until("its agent", () => screenText(pane).includes("fake agent --resume 00000001"));
    expect(!pane.body.hidden && chat.closest<HTMLElement>(".chat")!.hidden && panes.length === 1, "the terminal did not take the chat's place");
    asChat.click();
    await until("the chat again", () => !chat.closest<HTMLElement>(".chat")!.hidden && pane.body.hidden);
    expect((await snapshot()).panes.open.some((kept) => kept.kind === "session" && kept.chat), "the tab was not kept as a chat");
    // An agent found running after ADE quit tells again all it printed since it started, earlier turns among it, which go above the record's last turn already shown.
    const [agent, id] = pane.key!.split("/");
    const { events } = await send<ChatReply>("chat", { command: "read", args: { session: { agent, id } } });
    pane.chat!.tell([{ event: "item", id: "earlier", row: "said", by: "agent", text: "Said before" }, ...events, { event: "turn", failed: false }]);
    await until("the earlier turn above the last", () => chat.querySelector(":scope > * > *")?.textContent === "Said before" && rows() === "reply,you,work,reply,changed,turn");
    // A reply's diagram stays drawn while the agent takes the next turn, or works on after it.
    pane.chat!.tell([{ event: "item", id: "drawn", row: "said", by: "agent", text: "```mermaid\nflowchart LR\n  A --> B\n```" }, { event: "turn", failed: false }]);
    const diagram = await until("the reply's diagram", () => chat.querySelector(".diagram svg"), 15000);
    pane.chat!.tell([{ event: "item", id: "next", row: "said", by: "you", text: "And then?" }]);
    await sleep(800);
    expect(diagram.isConnected, "the reply before the next turn lost its diagram");
    pane.chat!.tell([{ event: "turn", failed: false }]);
    const kept = rows();
    // Word that another app runs the session takes the composer's place, not a row, and Retry gives it back.
    const foot = one(".foot", pane.chat!.node);
    pane.chat!.set({ live: false, held: false });
    pane.chat!.tell([{ event: "item", id: "held", row: "note", note: "elsewhere", text: "thread t already has an active writer" }, { event: "turn", failed: true }]);
    const bar = one(".handed.elsewhere", foot);
    expect(foot.classList.contains("elsewhere") && getComputedStyle(bar).display === "flex" && getComputedStyle(one(".composer", foot)).display === "none", "the chat run elsewhere kept its composer");
    expect(rows() === kept && bar.textContent!.includes("Open in another app"), `the chat run elsewhere showed ${rows()}`);
    one(".retry", bar).click();
    expect(!foot.classList.contains("elsewhere"), "Retry left the chat run elsewhere");
    // Word of a limit reached stands on the composer, not a row, and goes as the limit resets.
    pane.chat!.tell([{ event: "item", id: "limit", row: "limit", text: "Reached your five-hour limit", resets: Date.now() + 1500 }]);
    await until("word of the limit", () => one(".foot", pane.chat!.node).querySelector(".reached")?.textContent === "Reached your five-hour limit");
    expect(rows() === kept, "word of a limit became a row");
    await until("the limit reset", () => !one(".foot", pane.chat!.node).querySelector(".reached"));
    sideClear();
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a chat runs the agent itself: its asks are answered on the composer, a turn stops, and its terminal takes over and gives back", async () => {
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => chat.querySelector(".turn"));
    const pane = newest();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    const mood = () => pane.mood.className.split(" ")[1];
    await until("the agent, started with no terminal", () => pane.runs === "chat" && pane.id !== null && pane.body.hidden && !box.disabled);

    // Its question waits on the composer, and marks the tab.
    tell(chat, "Add a word to the notes");
    await until("its question", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
    await until("the tab to say it waits", () => mood() === "blocked");
    const typed = all(".you", chat).at(-1)!;
    expect(!typed.classList.contains("sent") && typed.textContent!.startsWith("Use the AskUserQuestion tool"), "what the agent repeated did not take the place of what was typed");
    await until("the tab kept with its chat's agent", async () => (await snapshot()).panes.open.some((kept) => kept.kind === "session" && kept.driven));

    // A choice answers it, and the agent goes on until it asks leave to change a file.
    answer(chat, "alpha");
    await until("its request", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
    expect(answers(chat) === "Allow,Allow edits this session,Deny", `the request offered ${answers(chat)}`);
    answer(chat, "Allow");
    await until("the turn's end", () => !asked(chat) && mood() !== "blocked" && all(".reply", chat).at(-1)?.textContent!.startsWith("I appended") && one(".go", chat).title === "Send");
    const did = all(".sum .did", chat).at(-1)!.textContent;
    expect(did === "Read notes.txt · thought 1s · edited notes.txt · ran 1 command", `the agent's work was told as "${did}"`);
    // The question stands in the transcript with its answer, not among the work.
    const pair = all(".asked .pair", chat).at(-1);
    expect(pair?.querySelector(".question")?.textContent === "Which word should I add to notes.txt?" && pair.querySelector(".answer")?.textContent === "alpha", `the answered question read "${pair?.textContent}"`);
    expect(!chat.querySelector(".activity") && chat.lastElementChild !== null, "the chat still said the agent was at work");

    // Typed to again, it asks again, and Stop ends the turn where it waits.
    tell(chat, "Once more");
    await until("its question again", () => asked(chat));
    expect(one(".go", chat).title === "Stop", "an agent at work could not be stopped");
    // Its terminal, turned to while the agent works, shows at once, and runs the session in the chat's place once the turn ends.
    // The chat then only reads, until it takes the session back.
    const [asChat, asTerminal] = all(".faces button", pane.tools);
    pane.status.take("state=working");
    asTerminal.click();
    await until("the terminal face", () => chat.hidden && !pane.body.hidden);
    expect(pane.runs === "chat" && pane.handing === true, "the agent at work was ended for its terminal");
    one(".go", chat).click();
    await until("its agent in the terminal", () => pane.runs === "terminal" && screenText(pane).includes("fake agent --resume 00000001"));
    const size = () => `${pane.term.cols}x${pane.term.rows}`;
    const fitted = size();
    asChat.click();
    await until("the chat, which only reads", () => !chat.hidden && box.disabled && one(".handed", chat).offsetParent !== null);
    // The terminal behind it keeps its size, as its agent goes on drawing for it.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    expect(size() === fitted, `the terminal behind the chat came to ${size()} from ${fitted}`);
    // Its bar turns to the terminal, or takes the session back.
    one(".handed .show", chat).click();
    await until("the terminal again", () => chat.hidden && !pane.body.hidden);
    asChat.click();
    await until("the chat again", () => !chat.hidden);
    one(".take", chat).click();
    await until("the composer again", () => !box.disabled && pane.id === null && panes.length === 1);
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a page the agent serves in the desktop app's browser is a card with its screenshot that opens it in Web, until the agent stops it", async () => {
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => chat.querySelector(".turn"));
    const pane = newest();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    await until("the agent", () => pane.runs === "chat" && pane.id !== null && !box.disabled);
    tell(chat, "Serve the preview");
    const card = await until("the page's card", () => chat.querySelector<HTMLElement>(".work .page"));
    // As in Claude's desktop app, its screenshot over the title its tab told and where it is served.
    await until("the page's title", () => one(".said b", card).textContent === "The site");
    expect(one(".said span", card).textContent === "localhost:4999, opened in browser pane" && !!card.querySelector(".look"), `the card showed "${card.textContent}" with no screenshot`);
    one(".open", card).click();
    await until("its page in Web", () => inView<HTMLIFrameElement>("iframe").src === "http://localhost:4999/");
    sideClear();
    // Once the agent stops it, the card stays with nothing to open.
    tell(chat, "Stop the preview");
    await until("the card closed", () => chat.querySelector(".work .page.closed")?.textContent === "localhost:4999Closed");
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a turn Claude's desktop app wraps up checks off its task list, which then goes, and ends with a box whose buttons answer it", async () => {
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => chat.querySelector(".turn"));
    const pane = newest();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    await until("the agent", () => pane.runs === "chat" && pane.id !== null && !box.disabled);
    tell(chat, "Wrap up");
    const next = await until("the next-step box", () => chat.querySelector<HTMLElement>(".next"));
    expect(one(".recap", next).textContent === "The fix is in and its tests pass." && one(".asking", next).textContent === "Commit it?", `the box showed "${next.textContent}"`);
    // The task list, all checked off, goes with the turn.
    await until("the finished task list gone", () => !chat.querySelector(".todo"));
    // A button answers as a reply, and the box then asks no more.
    one(".reply.primary", next).click();
    await until("the reply sent", () => [...chat.querySelectorAll(".you")].some((you) => you.textContent?.includes("Commit it")));
    await until("the box quiet", () => !chat.querySelector(".next .reply"));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a turn's mark keeps turning as the agent goes from thinking to work, a visual an agent draws with ADE's tools stands in the chat with nothing in it run, and its recap's buttons answer", async () => {
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    const pane = newest();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    await until("the agent", () => pane.runs === "chat" && pane.id !== null && !box.disabled);
    // What the agent does changes under one mark, whose animation goes on rather than starting over.
    tell(chat, "Think it over");
    const mark = await until("the agent thinking", () => (chat.querySelector(".activity .doing")?.textContent === "Thinking" ? chat.querySelector(".activity") : null));
    // Its animation is paused and set by the page's frames, which WebKit shows where it may leave a running one unshown.
    const turning = mark!.querySelector(".stir")!.getAnimations()[0];
    await until("the mark moved by the page's frames", () => turning?.playState === "paused");
    const from = Number(turning.currentTime);
    await sleep(300);
    expect(Number(turning.currentTime) - from > 200, `the mark moved ${Number(turning.currentTime) - from} ms in 300 ms`);
    // Taken out and put back, even as itself, the mark's animation would start over.
    let moved = 0;
    const watch = new MutationObserver((changes) => (moved += changes.filter((change) => [...change.removedNodes].includes(mark!)).length));
    watch.observe(mark!.parentElement!, { childList: true });
    await until("the agent reading", () => chat.querySelector(".activity .doing")?.textContent === "Reading notes.txt…");
    watch.disconnect();
    expect(chat.querySelector(".activity") === mark, "the mark was made again as the agent went from thinking to work");
    expect(moved === 0, `the mark was taken out and put back ${moved} times as the agent worked`);
    await until("the turn ended", () => !chat.querySelector(".activity"));
    tell(chat, "Draw it");
    const drawn = await until("the visual", () => chat.querySelector<HTMLElement>(".visual")?.shadowRoot?.querySelector("svg") && chat.querySelector<HTMLElement>(".visual"));
    const root = drawn.shadowRoot!;
    expect(drawn.getAttribute("aria-label") === "two views" && root.querySelector("text")?.textContent === "Two views", `the visual showed "${root.textContent}"`);
    expect(!root.querySelector("script") && !root.querySelector("svg")!.hasAttribute("onload") && !root.querySelector("img")!.hasAttribute("src"), "the visual kept a script, a handler or an outside address");
    // A file written new counts every line it holds as added.
    const written = await until("the file it wrote", () => [...chat.querySelectorAll<HTMLElement>(".changed")].find((card) => card.querySelector(".name")?.textContent === "sketch.md"));
    expect(one(".counts", written).textContent === "+3", `the new file was counted as "${written.textContent}"`);
    // A scratch file written outside the session's folder is not one of its changes.
    expect(![...chat.querySelectorAll(".changed .name")].some((name) => name.textContent === "noema-ade-scratch.py"), "the card listed a scratch file outside the session's folder");
    const next = await until("the recap", () => chat.querySelector<HTMLElement>(".next"));
    expect(one(".recap", next).textContent === "The design is drawn; nothing is built." && one(".asking", next).textContent === "Build it?", `the recap showed "${next.textContent}"`);
    one(".reply.primary", next).click();
    await until("the reply sent", () => [...chat.querySelectorAll(".you")].some((you) => you.textContent?.includes("Build it")));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a chat carried beside another pane keeps its place, and its diagram keeps its size", async () => {
    await clickDomain("Memory");
    $("add-existing").click();
    await until("the history", () => row("picker-list", "Gamma"));
    row("picker-list", "Gamma")!.click();
    one("form", $("picker")).requestSubmit();
    await until("Gamma in Memory", () => leaves().includes("Gamma") && $("picker").hidden);
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    one('[aria-label="Read as a chat"]', leaf("Gamma")).click();
    const pane = await until("Gamma's chat", () => (panes as TermPane[]).find((open) => open.title.textContent === "Gamma" && open.chat));
    const scroll = one(".scroll", pane.chat!.node);
    // WebKit scrolls a chat to its top as its pane hides, which brings no turns before: the reader did not ask.
    await until("Gamma's turns", () => all(".you", pane.chat!.node).length);
    await sleep(500);
    const asked: string[] = [];
    const fetched = window.fetch;
    window.fetch = (input, init) => (asked.push(String(init?.body ?? "")), fetched(input, init));
    pane.node.hidden = true;
    scroll.dispatchEvent(new Event("scroll"));
    await sleep(500);
    pane.node.hidden = false;
    window.fetch = fetched;
    expect(!asked.some((body) => body.includes('"before"')), "a hidden chat read the turns before");
    // The diagram is in earlier turns, which come as the reader scrolls up.
    scroll.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
    const svg = await until("the diagram", () => {
      const found = pane.chat!.node.querySelector<SVGSVGElement>(".diagram svg");
      if (!found) scroll.scrollTop = Math.max(0, scroll.scrollTop - 600);
      return found;
    }, 15000);
    // Rows far from the view are out of the page's layout, as the diagram's may be by now: the view goes to their group first.
    svg.closest(".rows")!.scrollIntoView({ block: "center" });
    await until("the diagram laid out", () => svg.getBoundingClientRect().width > 0);
    svg.scrollIntoView({ block: "center" });
    await sleep(300);
    const [top, wide] = [scroll.scrollTop, svg.getBoundingClientRect().width];
    expect(top > 0 && wide > 100, `the diagram was ${wide}px wide at ${top}`);
    const box = pane.node.getBoundingClientRect();
    await carryTo(pane.tab, [box.right - 20, box.top + box.height / 2]);
    await until("two panes", () => onScreen() === 2);
    await sleep(300);
    const shown = pane.chat!.node.querySelector<SVGSVGElement>(".diagram svg")!;
    // The narrower pane wraps the replies again, but the diagram stays in view.
    const [at, view] = [shown.getBoundingClientRect(), scroll.getBoundingClientRect()];
    expect(at.bottom > view.top && at.top < view.bottom, `the chat moved to ${scroll.scrollTop} from ${top}`);
    const now = shown.getBoundingClientRect().width;
    expect(now > Math.min(wide, pane.node.clientWidth) / 2, `the diagram came to ${now}px from ${wide}px`);
    for (const open of [...panes]) one(".close", open.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    one('[aria-label="Remove from this domain"]', leaf("Gamma")).click();
    await until("Gamma gone", () => !leaves().includes("Gamma"));
  }],
  ["an agent typed in a shell makes its tab the session's, whose chat takes over, and ⌃C there or in the terminal gives the shell back", async () => {
    leaf("Alpha").click();
    await until("the agent", () => terminal().includes("fake agent --resume"));
    split("down");
    const shell = await until("a shell below", () => panes.find((pane) => pane.shell) as TermPane | undefined);
    one(".close", panes.find((pane) => !pane.shell)!.tab).click();
    await until("the shell alone", () => panes.length === 1 && screenText(shell).includes("$"));
    const input = one(".xterm-helper-textarea", shell.node);
    const sign = () => one(".kind .agent", shell.tab).getAttribute("aria-label");
    const faces = () => shell.tools.querySelector<HTMLElement>(".faces");
    const asShell = async (what: string) => {
      await until(what, () => sign() === "Shell" && !shell.key && !faces() && shell.title.textContent === "Shell" && shell.runs === "terminal");
      typeIn(input, "echo ade-$((6*7))\r");
      await until("the shell's answer", () => screenText(shell).includes("ade-42"));
      shell.term.clear();
    };

    // Typed at the prompt, the agent makes the tab its session's, with the
    // switch to its chat, found as the agent notes it with nothing typed to
    // name it, and drawn as an agent's: Claude Code's dark theme turned over.
    typeIn(input, '"$NOEMA_ADE_CLAUDE"\r');
    await until("the session's tab", () => sign() === "Claude Code" && shell.key === "claude/00000001-0000-4000-8000-000000000000" && shell.title.textContent === "Alpha" && faces()?.hidden === false);
    await until("the session in the list", () => titles("open-list").join() === "Alpha");
    expect(shell.turned === true && shell.light === false, "the agent was drawn as a shell");
    all("button", faces()!)[0].click();
    const chat = await until("the chat, which only reads", () => shell.node.querySelector<HTMLElement>(".chat:not([hidden])"));
    const box = one("textarea", chat) as HTMLTextAreaElement;
    await until("its bar", () => box.disabled && one(".handed", chat).offsetParent !== null);
    // Taking it over stops the agent in the shell, which stays beneath the chat.
    one(".take", chat).click();
    await until("the chat's agent", () => shell.runs === "chat" && !box.disabled && shell.beneath !== undefined);
    // ⌃C ends the session and gives the tab back to the shell, drawn as one.
    box.focus();
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true }));
    await asShell("the shell again");
    expect(!shell.turned && titles("open-list").join() === "Shell", "the shell kept the agent's look or name");

    // Its terminal runs the session in the shell again, and ⌃C there ends it.
    typeIn(input, '"$NOEMA_ADE_CLAUDE" --resume 00000001-0000-4000-8000-000000000000\r');
    await until("the session's tab again", () => shell.key === "claude/00000001-0000-4000-8000-000000000000" && faces()?.hidden === false);
    all("button", faces()!)[0].click();
    const again = await until("the chat again", () => shell.node.querySelector<HTMLElement>(".chat:not([hidden])"));
    one(".take", again).click();
    await until("the chat's agent again", () => shell.runs === "chat");
    shell.term.clear();
    all("button", faces()!)[1].click();
    await until("the agent resumed in the shell", () => shell.runs === "terminal" && screenText(shell).includes("fake agent --resume 00000001") && shell.key === "claude/00000001-0000-4000-8000-000000000000");
    await sleep(timing.linger);
    typeIn(input, "\x03");
    await asShell("the shell after ⌃C");
    expect((await snapshot()).panes.open.some((kept) => kept.kind === "shell"), "the tab was not kept as a shell");
    one(".close", shell.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a chat's composer finishes a command and a file's name, sends a picture, holds what is typed while the agent works, names what the agent runs with, and keeps a draft", async () => {
    // What the agent last started with shows at once. It is read as the chat comes, as the agent that starts then tells of itself in parts.
    const opened = () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])");
    let first: string | undefined;
    const watch = new MutationObserver(() => {
      const chat = opened();
      if (chat) first ??= runsWith(chat);
    });
    watch.observe($("shell"), { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", opened);
    watch.disconnect();
    await until("the record's turn", () => chat.querySelector(".turn"));
    const pane = newest();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    const type = (text: string) => {
      box.value = text;
      box.setSelectionRange(text.length, text.length);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const press = (key: string) => box.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const typed = (): string => box.value; // Asked anew each time, as what is typed changes.
    const offers = () => all(".offers:not([hidden]) .offer .name", chat).map((name) => name.textContent).join();
    const queued = () => all(".queued .text", chat).map((row) => row.textContent).join();

    // The agent starts as the chat showed.
    expect(first === "Sonnet 5.5,Medium,Ask before edits", `the chat showed "${first}" before its agent ran`);
    await until("the agent", () => pane.runs === "chat" && pane.id !== null);
    await until("what it runs with", () => runsWith(chat) === "Sonnet 5.5,Medium,Ask before edits");
    // The Enter that picks an input method's candidate only puts it in the box:
    // WebKit hands that key over once the composition has ended, not composing.
    const before = all(".you", chat).length;
    type("check");
    box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    box.dispatchEvent(new CompositionEvent("compositionend", { data: "check", bubbles: true }));
    press("Enter");
    await sleep(50);
    expect(typed() === "check" && all(".you", chat).length === before, `the Enter that picked a candidate sent "${typed()}"`);
    type("");
    // Its ring fills with the limit that binds the model in use, as Claude's desktop app's does: Opus by every model's, Fable by its own.
    const limits = [{ name: "5-hour", used: 53, resets: null }, { name: "Weekly · All models", used: 90, resets: null }, { name: "Weekly · Fable", used: 100, resets: null }];
    expect(binding(limits, "Opus 5.5 opus").name === "Weekly · All models" && binding(limits, "Fable 5.2 fable").name === "Weekly · Fable", "the ring took the wrong limit for the model");
    await until("the plan's limit on the ring", () => one(".ring", chat).title.startsWith("5-hour: 8%"));
    // Its usage menu holds the plan's limits, as Claude's desktop app shows them.
    one(".ring", chat).click();
    await until("its plan's limits", () => document.querySelector(".usage-menu .quota")?.textContent?.includes("8%"));
    // Filled in after it opened, and wider than it began, as long limits make it, it still ends where the ring does, above the box and inside the window.
    one(".usage-menu .quotas").append(Object.assign(document.createElement("div"), { style: "width: 440px; height: 1px" }));
    const [shown, at, frame] = [one(".usage-menu").getBoundingClientRect(), one(".ring", chat).getBoundingClientRect(), one(".composer .frame", chat).getBoundingClientRect()];
    expect(Math.abs(shown.right - at.right) < 1 && shown.left >= 0 && shown.top >= 0 && shown.bottom <= frame.top, `the usage menu lay at ${JSON.stringify(shown)}, its ring at ${at.right}`);
    closeMenu();
    // A `/` lists the agent's commands, and Tab finishes the one chosen.
    type("/co");
    await until("its commands", () => offers() === "/compact,/context");
    press("ArrowDown");
    press("Tab");
    expect(typed() === "/context " && !offers(), `the command was finished as "${typed()}"`);
    // An `@` finds a file by its name, as Files does, and ⏎ finishes it without sending.
    type("See @readme.m");
    // The file whose name fits best comes first.
    await until("the file", () => offers().startsWith("README.md,"));
    press("Enter");
    expect(typed() === "See @repo/README.md " && !offers() && pane.status.now?.state !== "working", `the file was mentioned as "${typed()}"`);

    // A picture chosen is attached, and goes with what is typed.
    const dot = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
    const chosen = new DataTransfer();
    chosen.items.add(new File([dot], "dot.png", { type: "image/png" }));
    const chooser = one<HTMLInputElement>('input[type="file"]', chat);
    chooser.files = chosen.files;
    chooser.dispatchEvent(new Event("change"));
    await until("the picture attached", () => chat.querySelector(".attached img"));
    // A picture attached is carried to another chat's composer, which holds it in its place.
    const again = new DataTransfer();
    again.items.add(new File([dot], "dot.png", { type: "image/png" }));
    chooser.files = again.files;
    chooser.dispatchEvent(new Event("change"));
    await until("the picture attached again", () => all(".attached img", chat).length === 2);
    const other = makeComposer({ agent: "other", icon: () => document.createElementNS("http://www.w3.org/2000/svg", "svg"), names: async () => [], read: async () => null, set() {}, submit() {}, stop() {}, changed() {}, tell() {} });
    const beside = Object.assign(document.createElement("div"), { className: "chat", style: "position: fixed; top: 0; left: 0; z-index: 10; width: 320px" });
    document.body.append(beside);
    beside.append(other.node);
    await carryTo(all(".attached .thumb", chat)[1], centre(other.node));
    beside.remove();
    expect(beside.querySelector(".attached img") && all(".attached img", chat).length === 1 && !document.querySelector(".carried-picture"), "the picture carried did not move to the other chat");
    press("Enter");
    const sent = all(".you", chat).at(-1)!;
    expect(sent.classList.contains("sent") && sent.textContent === "See @repo/README.md" && sent.querySelector("img"), "what was sent did not show with its picture");
    expect(typed() === "" && !chat.querySelector(".attached img"), "what was sent stayed in the composer");

    // What is typed while the agent works waits for the turn's end. It can be taken back, and Stop gives it back.
    type("Then this");
    press("Enter");
    type("And this");
    press("Enter");
    expect(queued() === "Then this,And this" && typed() === "", `what waited was "${queued()}"`);
    one('.queued [aria-label="Edit"]', chat).click();
    expect(queued() === "And this" && typed() === "Then this", "a waiting message was not given back to change");
    type("");
    await until("the agent's question", () => asked(chat));
    press("Escape");
    await until("the turn stopped", () => !asked(chat) && one(".go", chat).title === "Send");
    expect(!queued() && typed() === "And this", `stopping left "${queued()}" waiting and "${typed()}" typed`);
    // ⌘⏎ sends at once, though the agent works. What waits when a turn ends is sent then.
    press("Enter");
    type("Now");
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true }));
    expect(!queued() && all(".you.sent", chat).some((row) => row.textContent === "Now"), "⌘⏎ did not send at once");
    type("Last");
    press("Enter");
    expect(queued() === "Last", `what waited was "${queued()}"`);
    await until("the agent's question", () => asked(chat));
    answer(chat, "alpha");
    await until("its request", () => asked(chat)?.textContent!.startsWith("Allow Edit"));
    const turns = all(".turn", chat).length;
    answer(chat, "Allow");
    await until("the next turn, with what waited", () => !queued() && all(".turn", chat).length === turns + 1 && asked(chat));
    press("Escape");
    await until("that turn stopped", () => !asked(chat) && one(".go", chat).title === "Send");

    // The agent's model and effort are one chip, as in Claude's desktop app, its effort a row of the model's menu,
    // and its mode another. A model or effort shows at once and goes with the next message; a mode once the agent has it.
    const item = (label: string) => until(`the choice ${label}`, () => all(".side-menu .item").find((item) => one(".label", item).textContent === label));
    const choose = async (setting: string, label: string) => {
      one(`.composer [data-setting="${setting === "effort" ? "model" : setting}"]`, chat).click();
      if (setting === "effort") (await item("Effort")).click();
      (await item(label)).click();
    };
    one('.composer [data-setting="model"]', chat).click();
    const models = all('.side-menu [role="menuitemcheckbox"]').map((item) => one(".label", item).textContent + (item.getAttribute("aria-checked") === "true" ? "*" : ""));
    expect(models.join() === "Opus 5.5,Fable 5.2,Sonnet 5.5*,Haiku 4.5", `the models offered were ${models}`);
    // A second click on the menu's button puts it away, and leaves the keys to the composer.
    one('.composer [data-setting="model"]', chat).click();
    expect(!document.querySelector(".side-menu"), "a second click left the menu open");
    await choose("model", "Haiku 4.5");
    await until("a model with no effort to choose", () => runsWith(chat) === "Haiku 4.5,Ask before edits");
    await choose("model", "Opus 5.5");
    await until("the efforts of a model that has some", () => runsWith(chat) === "Opus 5.5,Medium,Ask before edits");
    await choose("effort", "High");
    await choose("mode", "Plan");
    await until("what it runs with now", () => runsWith(chat) === "Opus 5.5,High,Plan");
    // ⇧⇥ turns to the agent's next mode, and ↑ in an empty box brings back what was said, the latest first.
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    await until("the next mode", () => runsWith(chat).startsWith("Opus 5.5,High,") && !runsWith(chat).endsWith(",Plan"));
    // The next message takes them to the agent before its turn, which then runs with them, as the agent tells after it.
    await choose("model", "Fable 5.2");
    await until("the model chosen, before any turn", () => runsWith(chat).startsWith("Fable 5.2,High,"));
    tell(chat, "Last");
    await until("the agent's question", () => asked(chat));
    press("Escape");
    await until("that turn stopped", () => !asked(chat) && one(".go", chat).title === "Send");
    await sleep(300);
    expect(runsWith(chat).startsWith("Fable 5.2,High,"), `the turn ran with "${runsWith(chat)}"`);
    type("");
    press("ArrowUp");
    expect(typed() === "Last", `↑ brought back "${typed()}"`);
    // ↑ again goes further back through what was said, the transcript's too, and ↓ comes forward to the empty box.
    // The stand-in records a turn it replays, so the transcript's latest message, as its bubble shows it without code marks, is the one before.
    const said = [...chat.querySelectorAll(".you .bubble")].map((bubble) => bubble.textContent).filter((text, at, all) => text && text !== all[at + 1]);
    const earlier = said.at(-1) === "Last" ? said.at(-2) : said.at(-1);
    press("ArrowUp");
    expect(typed().replaceAll("`", "") === earlier, `a second ↑ brought back "${typed()}", not "${earlier}"`);
    press("ArrowDown");
    expect(typed() === "Last", `↓ brought back "${typed()}"`);
    press("ArrowDown");
    expect(typed() === "", `↓ past the latest left "${typed()}"`);
    type("");

    // What is typed and not sent is kept with the tab.
    type("Half a thought");
    await until("the draft kept", async () => (await snapshot()).panes.open.some((kept) => kept.kind === "session" && kept.draft === "Half a thought"));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["a Codex session reads as a chat from its rollout and runs through Codex's app server: its asks name the command, a mode shows at once, and a turn stops", async () => {
    // Delta joins a domain for this step, to be read from the tree.
    await clickDomain("Memory");
    $("add-existing").click();
    await until("the history", () => row("picker-list", "Delta"));
    row("picker-list", "Delta")!.click();
    one("form", $("picker")).requestSubmit();
    await until("Delta in Memory", () => $("picker").hidden && leaves().includes("Delta"));
    one('[aria-label="Read as a chat"]', leaf("Delta")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the rollout's turn", () => chat.querySelector(".turn"));
    const pane = newest();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    const told = `${all(".you", chat).map((said) => said.textContent)} | ${one(".sum .did", chat).textContent} | ${one(".reply", chat).textContent}`;
    expect(told === "Delta | Thought · read notes.md | Journal written to disk, as notes.md asked.Browser Checked the page", `the rollout read as "${told}"`);
    const cited = one<HTMLAnchorElement>(".reply a.file", chat);
    expect(cited.title.endsWith("/repo/notes.md") && one(".reply p.directive .what", chat).textContent === "Browser", "the citation or the browser note did not show");
    expect(box.placeholder === "Message Codex", "a Codex chat did not name Codex");
    // Codex heads each part of a thought in bold: the heading is its title, its other parts lie under it, and a thought that is only its heading has nothing to unfold.
    one(".sum", chat).click();
    const thoughts = await until("its thoughts", () => (all(".step .line", chat).length === 3 ? all(".step .line", chat).slice(0, 2) : null));
    const titles = thoughts.map((line) => one(".what", line).textContent);
    expect(titles.join() === "ThoughtChecking the note,ThoughtPlanning the write", `the thoughts were titled ${titles}`);
    expect((thoughts[0] as HTMLButtonElement).disabled && !(thoughts[1] as HTMLButtonElement).disabled, "which thoughts unfold was wrong");
    thoughts[1].click();
    const words = await until("its words", () => chat.querySelector(".thinking"));
    expect(words.textContent === "The journal goes to disk.Writing the journal" && one("strong", words).textContent === "Writing the journal", `the thought said "${words.textContent}"`);
    one(".sum", chat).click();

    // The app server starts as the chat shows, and tells what the thread runs with.
    await until("the app server", () => pane.runs === "chat" && pane.id !== null && pane.body.hidden);
    await until("what it runs with", () => runsWith(chat) === "GPT-6.2-Sol,Low,Read only");
    tell(chat, "Add a word");
    // Codex asks before each command, and the ask names it.
    await until("its first ask", () => asked(chat)?.textContent!.startsWith("Allow Command · cat notes.txt?"));
    expect(answers(chat) === "Allow,Always allow cat notes.txt,Deny", `the ask offered ${answers(chat)}`);
    answer(chat, "Allow");
    await until("its edit", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
    expect(answers(chat) === "Allow,Allow edits this session,Deny", `the edit offered ${answers(chat)}`);
    answer(chat, "Allow edits this session");
    await until("its command", () => asked(chat)?.textContent!.startsWith("Allow Command · touch stamp.txt?"));
    expect(!asked(chat)!.querySelector("pre"), "a command the ask names was shown twice");
    answer(chat, "Allow");
    await until("the turn's end", () => !asked(chat) && all(".reply", chat).at(-1)?.textContent!.startsWith("I read notes.txt, added alpha"));
    const did = all(".sum .did", chat).at(-1)!.textContent;
    expect(did === "Read notes.txt · edited notes.txt · ran 1 command", `the agent's work was told as "${did}"`);
    expect((await usageOf(chat, "Context")) === "8%", "the context was not told as 8% used");

    // Codex takes a mode with its next turn, so the menu shows it at once.
    one('.composer [data-setting="mode"]', chat).click();
    (await until("the mode Full access", () => all(".side-menu .item").find((item) => one(".label", item).textContent === "Full access"))).click();
    await until("the mode shown", () => runsWith(chat) === "GPT-6.2-Sol,Low,Full access");

    // Typed to again, it asks again, and Stop ends the turn where it waits.
    tell(chat, "Once more");
    await until("its ask again", () => asked(chat));
    one(".go", chat).click();
    await until("the turn stopped", () => !asked(chat) && one(".go", chat).title === "Send" && all(".notice", chat).some((note) => note.textContent === "Stopped"));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    one('[aria-label="Remove from this domain"]', leaf("Delta")).click();
    await until("Delta out of Memory", () => !leaves().includes("Delta"));
  }],
  ["a chat forks from a message, tells how full the context is, keeps the task list and background work on the composer, runs a shell block beside, takes notes from Changes and puts files back", async () => {
    one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => chat.querySelector(".turn"));
    const pane = newest();

    // A message the record holds forks the session into a new chat, with that message typed.
    one('[aria-label="Fork from here"]', one(".you", chat)).click();
    const fork = await until("the fork", () => (panes.length === 2 && newest().runs === "chat" && newest().chat ? newest() : null));
    const forked = one(".chat textarea", fork.node) as HTMLTextAreaElement;
    expect(fork.title.textContent!.endsWith("(fork)") && forked.value === "Change the second line of the note.", `the fork opened as "${fork.title.textContent}" with "${forked.value}"`);
    one(".close", fork.tab).click();
    await until("Alpha again", () => panes.length === 1 && !chat.closest<HTMLElement>(".pane")!.hidden);
    // An answer forks too, holding the conversation through it, with nothing typed.
    one('.turn [aria-label="Fork from here"]', chat).click();
    const whole = await until("the fork of the whole", () => (panes.length === 2 && newest().runs === "chat" && newest().chat ? newest() : null)).catch((error) => {
      throw new Error(`${error.message}: Ade said "${$("toast").textContent}"`);
    });
    expect(whole.title.textContent!.endsWith("(fork)") && !(one(".chat textarea", whole.node) as HTMLTextAreaElement).value, `the answer's fork opened as "${whole.title.textContent}"`);
    one(".close", whole.tab).click();
    await until("Alpha once more", () => panes.length === 1 && !chat.closest<HTMLElement>(".pane")!.hidden);

    // Told of a plan, the agent makes a task list, starts work in the background and offers a command, while it asks.
    tell(chat, "Make a plan, then add a word");
    await until("its question", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
    const ring = one(".ring", chat);
    await until("the plan's limit on the ring", () => !ring.hidden && ring.title.startsWith("5-hour: 8%"));
    // The task list is a card in the transcript, as in Claude's desktop app, each task marked by how it stands.
    const tasks = await until("the task list", () => chat.querySelector<HTMLElement>(".column .todo"));
    const listed = () => all(".task", tasks).map((task) => `${task.className.replace("task ", "")}:${task.textContent}`).join();
    expect(listed().startsWith("done:") && listed().includes("running:Add a word") && listed().split(",").length === 3, `the task list read "${listed()}"`);
    // While it works, the chat says what it does and for how long.
    const activity = chat.querySelector<HTMLElement>(".activity");
    expect(!activity || /\d+(\.\d)?s$|\dm \d+s$/.test(one(".since", activity).textContent!), "the turn's time was not shown");
    // The ring's menu holds the plan's limits and how full the context is, and nothing else.
    ring.click();
    await until("the usage menu", () => document.querySelector(".usage-menu .quotas-head"));
    expect(!all(".usage-menu > .part:not(.quotas-head)").length && !all(".usage-menu .item .label").some((item) => item.textContent === "Compact"), "the usage menu still told what takes the context");
    ring.click();
    const job = one(".dock .job", chat);
    const took = one(".since", job).textContent!;
    expect(one(".text", job).textContent === "Watch the tests" && /^\d+(\.\d)?s$/.test(took) && one(".dock .background .head", chat).textContent === "Running 1", `the background work read "${job.textContent}" under "${one(".dock .background .head", chat).textContent}"`);
    one('[aria-label="Stop"]', job).click();
    await until("the background work stopped", () => !chat.querySelector(".dock .job"));

    // A shell block runs in a shell below the chat, in the session's folder, and the next in one that waits there.
    const shells = () => panes.filter((open) => (open as TermPane).shell) as TermPane[];
    const run = () => all(".reply .code-head button", chat).find((button) => button.textContent === "Run")!.click();
    const ran = (shell: TermPane) => screenText(shell).split("\n").filter((line) => line.trim() === "ran-beside").length;
    run();
    const shell = await until("the shell", () => shells()[0]);
    await until("the command run", () => ran(shell) === 1);
    // The block went into `repo`, so the next runs in a new shell.
    run();
    const second = await until("a second shell", () => shells()[1]);
    await until("the command run there", () => ran(second) === 1);
    await send("pane", { command: "write", args: { pane: shell.id, data: "cd ..\r" } });
    await until("the first shell back", async () => !(await send<PaneReply>("pane", { command: "folder", args: { pane: shell.id } })).folder!.endsWith("/repo"));
    run();
    await until("the command run in the first again", () => ran(shell) === 2);
    expect(shells().length === 2 && ran(second) === 1, `the blocks ran in ${shells().length} shells`);
    one(".close", second.tab).click();

    answer(chat, "alpha");
    await until("its request", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
    answer(chat, "Allow");
    await until("the turn's end", () => !asked(chat) && all(".reply", chat).at(-1)?.textContent!.startsWith("I appended"));
    // Its list, left unfinished, stays where it was told, and no longer stands under the latest message.
    await until("the task list in its turn", () => {
      const list = chat.querySelector(".todo");
      return list && list.compareDocumentPosition(all(".reply", chat).at(-1)!) & Node.DOCUMENT_POSITION_FOLLOWING;
    });

    // A line's number in Changes takes a note, and the notes go to the session's chat as one message.
    // The window's Changes is for the active pane, here the shell.
    pointer(shell.tab, "pointerdown", centre(shell.tab));
    pointer(document.body, "pointerup", centre(shell.tab));
    sideAdd("Changes");
    await until("a line's number", () => all(`${VIEW} .cm-lineNumbers .cm-gutterElement`).some((line) => line.textContent === "2"));
    // The comparison takes its lines' real heights a moment after it is made.
    await sleep(400);
    const number = all(`${VIEW} .cm-lineNumbers .cm-gutterElement`).find((line) => line.textContent === "2")!;
    const at = number.getBoundingClientRect();
    number.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: at.left + 2, clientY: at.top + at.height / 2 }));
    const field = await until("the note", () => document.querySelector<HTMLTextAreaElement>(`${VIEW} .change-notes .change-note textarea`));
    expect(inView(".change-notes .where").textContent === "notes.md:2", `the note was put on ${inView(".change-notes .where").textContent}`);
    field.value = "Keep it short";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    // A shell takes no notes.
    inView(".change-notes .send").click();
    await until("the notes refused", () => !$("toast").hidden && $("toast").textContent!.includes("Notes go to a session that runs as a chat"));
    // The chat's own panel has its own tabs, and its folder holds no repository: the notes on `repo` wait until its Changes shows that.
    pointer(pane.tab, "pointerdown", centre(pane.tab));
    pointer(document.body, "pointerup", centre(pane.tab));
    await until("the chat's own panel", () => sideNames() === "");
    sideAdd("Changes");
    await until("no notes yet", () => document.querySelector<HTMLElement>(`${VIEW} .change-notes`)?.hidden && document.querySelector(`${VIEW} .changes-list .side-empty .lead`)?.textContent === "Not in a Git repository");
    inView(".picker").click();
    const picked = await until("repo in the picker", () => all(".side-menu .item").find((node) => node.querySelector(".label")?.textContent === "repo"));
    picked.click();
    await until("the notes back", () => !inView(".change-notes").hidden);
    const before = all(".you", chat).length;
    inView(".change-notes .send").click();
    // The stand-in repeats its own words for what it was told, which take the place of the notes.
    await until("the notes sent", () => inView(".change-notes").hidden && all(".you", chat).length === before + 1);
    sideClear();
    await until("its question again", () => asked(chat));
    one(".go", chat).click();
    await until("the turn stopped", () => !asked(chat) && one(".go", chat).title === "Send");
    one(".close", shell.tab).click();
    await until("the chat alone", () => panes.length === 1);

    // A message's files are put back once the person says so, and a note says which.
    one('[aria-label="Put back files changed since"]', one(".you", chat)).click();
    expect(asked(chat)!.textContent!.startsWith("Put back the files the agent changed since this message?"), "putting back was not asked first");
    answer(chat, "Put back");
    await until("the files put back", () => all(".notice.restored", chat).some((note) => note.textContent === "Put back notes.txt"));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["where Settings says so, a session opens as a chat and a new one runs its agent with no terminal", async () => {
    $("show-settings").click();
    one('#settings-nav [data-page="general"]').click();
    one('#face-choice [data-value="chat"]').click();
    expect(one("#face-choice .on").textContent === "Chat", "the choice did not show");
    $("close-settings").click();

    // A session opens as a chat, read from its record, with its agent and no terminal.
    leaf("Alpha").click();
    const read = await until("Alpha as a chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => read.querySelector(".turn"));
    await until("its agent as a chat", () => newest().runs === "chat" && newest().body.hidden);
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // Where General says to wait for typing, a chat opens and starts nothing.
    $("show-settings").click();
    one('#wake-choice [data-value="typing"]').click();
    $("close-settings").click();
    leaf("Alpha").click();
    const waiting = await until("Alpha as a chat again", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => waiting.querySelector(".turn"));
    await sleep(600);
    expect(newest().id === null, "a chat started its agent before anything was typed");
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    $("show-settings").click();
    one('#wake-choice [data-value="open"]').click();
    $("close-settings").click();

    // A new session runs its agent as a chat at once, so its menus are there before anything is said.
    key("n", { metaKey: true });
    await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
    // The starter offers a chat or a terminal, as Settings says first.
    const face = () => one("#starter-face .on").getAttribute("aria-label");
    expect(face() === "Start as a chat", `the starter chose "${face()}"`);
    one('#starter-face [aria-label="Start in a terminal"]').click();
    expect(face() === "Start in a terminal", "the starter did not take the terminal");
    one('#starter-face [aria-label="Start as a chat"]').click();
    $("starter-name").value = "Chat start";
    $("starter").requestSubmit();
    const chat = await until("the new chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    const pane = newest();
    await until("what its agent runs with", () => runsWith(chat) === "Sonnet 5.5,Medium,Ask before edits");
    expect(pane.runs === "chat" && pane.body.hidden && one(".empty .who", chat).textContent === "Claude Code", "the new session did not start as an empty chat that names its agent");
    expect(titles("domain-sessions").includes("Chat start") || (await snapshot()).sessions.some((session) => session.title === "Chat start"), "the new session joined no domain");
    // Told something, it takes a turn.
    const box = one("textarea", chat) as HTMLTextAreaElement;
    tell(chat, "Add a word");
    await until("its question", () => asked(chat));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until("the turn stopped", () => !asked(chat));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    one("#show-settings").click();
    one('#face-choice [data-value="terminal"]').click();
    $("close-settings").click();
  }],
  ["a new session that changes face before anything is said starts again there, and its chat takes the first message", async () => {
    key("n", { metaKey: true });
    await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
    all("#starter-agent button").find((choice) => choice.textContent === "Claude Code")!.click();
    one('#starter-face [aria-label="Start in a terminal"]').click();
    $("starter-name").value = "Face change";
    $("starter").requestSubmit();
    const pane = await until("its terminal", () => (newest()?.runs === "terminal" && newest()?.id !== null ? newest() : null));
    await until("its agent", () => screenText(pane).includes("fake agent"));
    // Its agent has stored nothing yet, so the chat starts the session again.
    one('.faces [aria-label="Chat"]', pane.tools).click();
    const chat = await until("the chat", () => pane.node.querySelector<HTMLElement>(".chat:not([hidden])"));
    one(".handed .take", chat).click();
    const box = one("textarea", chat) as HTMLTextAreaElement;
    await until("the composer", () => !box.disabled && pane.id === null);
    tell(chat, "Add a word");
    await until("its question", () => asked(chat));
    expect(pane.runs === "chat" && !chat.querySelector(".notice.failed"), "the chat did not run the new session");
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until("the turn stopped", () => !asked(chat));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["an Antigravity chat runs agy over ACP: a new agy takes the message one without models could not, it tells its options, asks by file and command, takes the ID agy chose, and once it ends its transcript tells the turn", async () => {
    $("show-settings").click();
    one('#settings-nav [data-page="general"]').click();
    one('#face-choice [data-value="chat"]').click();
    $("close-settings").click();
    // This agy cannot reach its models at first.
    const work = state.snapshot.sessions.find((session) => session.title === "Alpha")!.folder!;
    await files("write", { path: `${work}/chat/modelless`, text: "once", force: true });
    key("n", { metaKey: true });
    await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
    [...$("starter-agent").children].find((option) => option.textContent === "Antigravity")!.click();
    $("starter-name").value = "Agy chat";
    $("starter").requestSubmit();
    const chat = await until("the new chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    const pane = newest();
    await until("a session without models", () => pane.modelless === true);
    const first = pane.id;

    // What is sent then goes to a new agy, which has its models. ADE opens it in Auto mode.
    tell(chat, "Append alpha");
    await until("a new agy", () => pane.id !== null && pane.id !== first);
    await until("what agy runs with", () => runsWith(chat) === "Gemini 4 Neon,High,Auto");
    await until("the ID agy chose", () => pane.key === "antigravity/6b4c3a20-0000-4000-8000-00000000000c");
    // Its message offers a copy, drawn once the row is near, and neither a fork nor its files put back.
    const offers = all(".you [aria-label]", chat).map((node) => node.getAttribute("aria-label")).filter((label) => label !== "Copy").join();
    expect(!offers, `Antigravity offered what it cannot do: ${offers}`);
    await until("its edit", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
    answer(chat, "Allow");
    await until("its command", () => asked(chat)?.textContent!.startsWith("Allow Run · cat notes.txt?"));
    answer(chat, "Allow");
    await until("the turn's end", () => !asked(chat) && all(".reply", chat).at(-1)?.textContent!.endsWith("followed by alpha."));
    const did = all(".sum .did", chat).at(-1)!.textContent;
    expect(did === "Thought · read notes.txt · edited notes.txt · ran 1 command", `the agent's work was told as "${did}"`);
    expect(all(".you", chat).map((said) => said.textContent).join() === "Append alpha", "what was sent did not show once");
    expect((await usageOf(chat, "Context")) === "1%", "the context was not told as 1% used");
    await until("Gemini's limit on the ring", () => one(".ring", chat).title.startsWith("Weekly · Gemini: 25%"));

    // Closed, its agent ends, and read again the chat is its transcript's.
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    one('[aria-label="Read as a chat"]', await until("its row", () => leaf("Agy chat"))).click();
    const read = await until("the chat read", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the transcript's turn", () => read.querySelector(".turn"));
    const told = `${one(".you", read).textContent!.slice(0, 22)} | ${one(".sum .did", read).textContent}`;
    expect(told === "Append the word alpha  | Thought · read notes.txt · edited notes.txt · ran 1 command", `the transcript read as "${told}"`);
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    // Another agy that cannot reach its models still shows the model the last one ran with, for its next start to take.
    await files("write", { path: `${work}/chat/modelless`, text: "once", force: true });
    key("n", { metaKey: true });
    await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
    [...$("starter-agent").children].find((option) => option.textContent === "Antigravity")!.click();
    $("starter").requestSubmit();
    const again = await until("the new chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("a session without models", () => newest().modelless === true);
    await until("the model the last one ran with", () => runsWith(again).includes("Gemini 4 Neon"));
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    one("#show-settings").click();
    one('#face-choice [data-value="terminal"]').click();
    $("close-settings").click();
  }],
  ["a Claude Code session on a host runs there as a chat, and reads as one from its record there", async () => {
    $("show-settings").click();
    one('#settings-nav [data-page="general"]').click();
    one('#face-choice [data-value="chat"]').click();
    $("close-settings").click();
    await clickDomain("Memory");
    $("start-here").click();
    await until("the starter", () => !$("starter").hidden);
    $("starter-host").value = "lab";
    $("starter-host").dispatchEvent(new Event("change"));
    $("starter-name").value = "Chat on the lab";
    $("starter").requestSubmit();
    const chat = await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    const pane = newest();
    await until("what its agent runs with there", () => runsWith(chat) === "Sonnet 5.5,Medium,Ask before edits");
    expect(pane.host === "lab" && pane.runs === "chat", "the chat did not run on the host");
    const box = one("textarea", chat) as HTMLTextAreaElement;
    // This Mac's files are no host's: an `@` lists none.
    box.value = "See @readme";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(400);
    expect(!chat.querySelector(".offers:not([hidden]) .offer"), "a chat on a host listed this Mac's files");
    tell(chat, "Add a word");
    await until("its question", () => asked(chat));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until("the turn stopped", () => !asked(chat));
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // Read again, what was said comes from the record on the host, and the agent starts there.
    one('[aria-label="Read as a chat"]', leaf("Chat on the lab")).click();
    const read = await until("the chat read", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("the record's turn", () => read.querySelector(".turn"));
    const said = one(".you", read).textContent;
    expect(said!.startsWith("Use the AskUserQuestion tool"), `the host's record read as "${said}"`);
    await until("its agent on the host", () => newest().runs === "chat" && newest().id !== null);
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    one('[aria-label="Remove from this domain"]', leaf("Chat on the lab")).click();
    await until("the session gone", () => !leaves().includes("Chat on the lab"));
    one("#show-settings").click();
    one('#face-choice [data-value="terminal"]').click();
    $("close-settings").click();
  }],
  ["Web shows the pages a pane serves: the port a program it started listens on, in a frame beside it", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    await until("the shell's prompt", () => screenText(0).includes("$"));
    // A server its folder's launch file names, as Claude's desktop app reads one, comments and all.
    const site = 20000 + Math.floor(Math.random() * 20000);
    const launch = `{ /* the site */ "configurations": [{ "name": "site", "runtimeExecutable": "python3", "runtimeArgs": ["-m", "http.server", "${site}", "--bind", "127.0.0.1"], "port": ${site} }] }`;
    typeIn(pane.term.textarea!, `mkdir -p .claude && printf '%s' '${launch}' > .claude/launch.json\r`);
    typeIn(pane.term.textarea!, `python3 -c 'import http.server as h, socketserver as s; d=s.TCPServer(("127.0.0.1", 0), h.SimpleHTTPRequestHandler); print("serving", d.server_address[1], flush=True); d.serve_forever()'\r`);
    const port = (await until("the server's port", () => /serving (\d+)/.exec(screenText(0))))[1];
    sideAdd("Browser");
    const frame = inView<HTMLIFrameElement>("iframe");
    await until("its page", () => frame.src === `http://localhost:${port}/`);
    expect(!inView(".web-stage").hidden && inView<HTMLInputElement>(".web-form input").value === `localhost:${port}`, `Web showed ${inView<HTMLInputElement>(".web-form input").value}`);
    // The Servers menu lists the launch file's servers, each to run, then the other ports the pane serves, the one shown checked.
    const listed = async () => {
      inView("[aria-label=Servers]").click();
      const box = await until("the Servers menu", () => document.querySelector<HTMLElement>(".side-menu"));
      return { box, rows: all(".item", box).map((item) => `${one(".label", item).textContent}${item.getAttribute("aria-checked") === "true" ? "✓" : ""}${item.querySelector(".state.on") ? "■" : ""}`).join() };
    };
    const away = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    let menu = await listed();
    expect(menu.rows === `site,localhost:${port}✓,Edit launch.json`, `the Servers menu read ${menu.rows}`);
    away();
    // Another address on this Mac shows there too, as typed, and Back and Forward walk the pages shown.
    inView<HTMLInputElement>(".web-form input").value = `127.0.0.1:${port}/README`;
    inView<HTMLFormElement>(".web-form").requestSubmit();
    await until("the address typed", () => frame.src === `http://127.0.0.1:${port}/README`);
    inView<HTMLButtonElement>("[aria-label=Back]").click();
    await until("the page before", () => frame.src === `http://localhost:${port}/` && !inView<HTMLButtonElement>("[aria-label=Forward]").disabled);
    inView<HTMLButtonElement>("[aria-label=Forward]").click();
    await until("the page after", () => frame.src === `http://127.0.0.1:${port}/README` && inView<HTMLButtonElement>("[aria-label=Forward]").disabled);
    // The start page lists the pages shown lately, newest first, and one opens at a click.
    inView<HTMLButtonElement>("[aria-label='Start page']").click();
    await until("the start page", () => !frame.hasAttribute("src") && !inView(".web-empty").hidden && inView(".web-stage").hidden);
    // A list longer than the panel scrolls under the address bar, not up behind it.
    const start = inView(".web-empty");
    const filler = document.createElement("div");
    filler.style.height = "3000px";
    start.append(filler);
    expect(one("svg", start).getBoundingClientRect().top >= inView(".section-head").getBoundingClientRect().bottom && start.scrollHeight > start.clientHeight, "a long start page ran up behind the address bar");
    filler.remove();
    const lately = all(".presets:first-of-type .name", inView(".web-empty")).map((name) => name.textContent);
    expect(lately[0] === `127.0.0.1:${port}/README` && lately[1] === `localhost:${port}`, `Recent read ${lately.join()}`);
    one(".preset", inView(".web-empty")).click();
    await until("the page again", () => frame.src === `http://127.0.0.1:${port}/README`);
    // A viewport draws the page at a phone's size, scaled to the panel.
    inView("[aria-label=More]").click();
    all(".side-menu .item").find((item) => item.textContent?.includes("Phone"))!.click();
    expect(inView(".web-stage").classList.contains("sized") && frame.style.width === "390px", "the page was not drawn at a phone's size");
    inView("[aria-label=More]").click();
    all(".side-menu .item").find((item) => item.textContent?.includes("Responsive"))!.click();
    // The server named runs from the menu in a shell of its own in the background, and its page shows once it is served.
    await until("the menu gone", () => !document.querySelector(".side-menu"));
    menu = await listed();
    all(".item", menu.box).find((item) => one(".label", item).textContent === "site")!.click();
    await until("the server's page", () => frame.src === `http://localhost:${site}/`, 20000);
    const server = panes.find((open) => open.name === "site");
    expect(Boolean(server?.away && !server.tab.isConnected && state.active === pane), "the server's shell took a tab or the keys");
    expect(!titles("open-list").includes("site"), "the open list held the server's shell");
    menu = await listed();
    expect(menu.rows === `site✓■,localhost:${port},Stop all servers,Edit launch.json`, `the Servers menu read ${menu.rows} with the server running`);
    away();
    // Its logs are its shell, which takes a tab.
    await until("the menu gone", () => !document.querySelector(".side-menu"));
    inView("[aria-label=More]").click();
    all(".side-menu .item").find((item) => item.textContent?.includes("Server logs"))!.click();
    await until("the server's tab", () => server!.tab.isConnected && titles("open-list").includes("site"));
    one(".close", server!.tab).click();
    sideClear();
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["`noema-ade` in a pane shows a file in the pane's own panel, marks what it opens while the person is away but drops the page of a server stopped meanwhile, leaves another pane's panel alone, and runs, reads and stops a server, and refuses a pane that is gone", async () => {
    newShell();
    await until("a shell", () => panes.at(-1)?.id != null);
    const pane = newest();
    const term = pane.term;
    const said = () => screenText(pane);
    await until("the shell's prompt", () => said().includes("$"));
    // The fixture repository, beside the store the pane's own `noema-ade` reaches ADE through.
    const site = 20000 + Math.floor(Math.random() * 20000);
    const launch = `{ "configurations": [{ "name": "docs", "runtimeExecutable": "python3", "runtimeArgs": ["-m", "http.server", "${site}", "--bind", "127.0.0.1"], "port": ${site} }] }`;
    typeIn(term.textarea!, `cd "$(dirname "$NOEMA_ADE_STORE")/repo" && mkdir -p .claude && printf '%s' '${launch}' > .claude/launch.json && noema-ade context\r`);
    await until("the pane's context", () => said().includes(`${pane.keeper} · shell`) && said().includes("docs (:"));
    expect(said().includes("The person is looking at this pane."), `context said:\n${said()}`);

    // A call from a pane that is gone does nothing, an unmet wait fails, and the guide prints the skill.
    typeIn(term.textarea!, `clear; NOEMA_ADE_PANE=gone noema-ade context; noema-ade pane wait ${pane.keeper} --text "$(echo ab)cd" --timeout 1; echo "waited $?"; noema-ade guide | head -2\r`);
    await until("their answers", () => said().includes("waited ") && said().includes("name: noema-ade"));
    expect(said().replaceAll("\n", "").includes("Your pane gone isn't open in ADE's window, so nothing was done"), `a gone pane's call said:\n${said()}`);
    expect(said().includes("waited 1"), `an unmet wait said:\n${said()}`);

    typeIn(term.textarea!, "noema-ade show README.md:3\r");
    await until("the file at its line", () => document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).number === 3);
    await until("its answer", () => said().includes("Shown in the side panel."));
    sideClear();

    // Asked while the person is on the map, it opens in the pane's panel all the same, marked until they look; a page opened so of a server stopped since is dropped.
    const flat = () => said().replaceAll("\n", "");
    typeIn(term.textarea!, "sleep 1; noema-ade show notes.md && noema-ade preview start docs && noema-ade preview stop docs\r");
    key("3", { ctrlKey: true, metaKey: true });
    await until("the map", () => state.view === "map");
    await until("its answers", () => flat().includes("Opened in this pane's side panel, marked for when the person comes to this pane.") && said().includes("Stopped docs."), 30000);
    expect(flat().includes(`docs serves http://localhost:${site}/, opened in this pane's side panel for when the person comes to it.`), `the page opened out of sight was told as:\n${said()}`);
    expect($("side").hidden, "the panel opened while the person was on the map");
    key("1", { ctrlKey: true, metaKey: true });
    // The hidden panel's toggle says something waits there, and looking at it takes the mark away.
    await until("the toggle's mark", () => one(".side-toggle").classList.contains("unseen"));
    side();
    await until("the file opened meanwhile", () => sideNames() === "notes.md" && !sideFront()!.classList.contains("unseen") && !one(".side-toggle").classList.contains("unseen"));

    // What one pane's agent opens while another pane has the keys goes to its own panel, and the panel on screen stays the other's.
    typeIn(term.textarea!, "clear; sleep 1; noema-ade show README.md\r");
    newShell();
    const other = await until("another shell", () => (newest() !== pane && newest().id != null ? newest() : null));
    await until("the other pane's empty panel", () => state.active === other && sideNames() === "");
    await until("its answer", () => flat().includes("Opened in this pane's side panel"), 15000);
    expect(sideNames() === "" && !$("side").hidden, `the other pane's panel showed ${sideNames()}`);
    one(".close", other.tab).click();
    await until("the first pane's panel again", () => state.active === pane && sideNames() === "notes.md,README.md" && sideFrontName() === "README.md");
    sideClear();

    // The panes list names this one as the caller's, and a server named in the launch file runs, prints and stops. Its page, the changes and a file are three tabs, none in place of another.
    typeIn(term.textarea!, "clear; noema-ade show --changes && noema-ade pane list && noema-ade preview start docs\r");
    await until("the list", () => flat().includes(`${pane.keeper} · shell`) && flat().includes("· you"));
    await until("the server's page", () => document.querySelector<HTMLIFrameElement>(`${VIEW} iframe`)?.src === `http://localhost:${site}/`, 30000);
    await until("its answer", () => flat().includes(`docs serves http://localhost:${site}/, shown in the side panel.`));
    typeIn(term.textarea!, "noema-ade show notes.md\r");
    await until("the three tabs", () => sideNames() === `Changes,localhost:${site},notes.md` && sideFrontName() === "notes.md");
    // They are kept with the pane for the next run.
    await until("the tabs kept", async () => (await snapshot()).panes.open.find((kept) => kept.keeper === pane.keeper)?.side?.tabs.map((tab) => tab.kind).join() === "changes,page,file");
    sideClear();
    const server = panes.find((open) => open.name === "docs");
    expect(Boolean(server?.away && state.active === pane), "the server's shell took a tab or the keys");
    // The same folder reached through a link names the same server.
    typeIn(term.textarea!, "ln -s \"$PWD\" ../linked\r");
    const linked = (server?.folder ?? "").replace(/\/repo$/, "/linked");
    await until("the server through the link", async () => (await serverIn("docs", linked)) === server);
    typeIn(term.textarea!, "clear; noema-ade pane read docs --lines 5 && noema-ade preview stop docs\r");
    await until("what it printed, then its stop", () => said().includes(`port ${site}`) && said().includes("Stopped docs."));
    expect(!panes.includes(server!), "the server's shell stayed");
    typeIn(term.textarea!, "rm -r .claude ../linked\r");
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  }],
  ["an agent named in Settings runs as a chat over ACP: ADE keeps its session, takes the title the agent gives, and the agent replays the session when it opens again", async () => {
    $("show-settings").click();
    one('#settings-nav [data-page="agents"]').click();
    $("agent-new").click();
    $("agent-name").value = "Stand";
    $("agent-command").value = '"$(dirname "$NOEMA_ADE_ANTIGRAVITY")/chat/agy" named';
    $("agent-save").click();
    await until("the agent kept", () => all("#agents-table h4").map((name) => name.textContent).join() === "Stand" && $("agent-form").hidden);
    $("close-settings").click();

    // The starter offers it by its name, and its session runs as a chat with no terminal to turn to.
    key("n", { metaKey: true });
    await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
    [...$("starter-agent").children].find((option) => option.textContent === "Stand")!.click();
    $("starter").requestSubmit();
    const chat = await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    const pane = newest();
    await until("the ID it chose", () => pane.key === "acp/ses_named1");
    expect(pane.faces!.hidden && (one("textarea", chat) as HTMLTextAreaElement).placeholder === "Message Stand", "the chat offered a terminal, or did not name its agent");
    tell(chat, "Append alpha");
    for (const what of ["its edit", "its command"]) {
      await until(what, () => asked(chat));
      answer(chat, "Allow");
      await until("the ask answered", () => !asked(chat) || asked(chat)!.textContent!.startsWith("Allow Run"));
    }
    await until("the turn's end", () => !asked(chat) && all(".reply", chat).at(-1)?.textContent!.endsWith("followed by alpha."));
    await until("the title its agent gave", () => leaves().includes("Appending Text And Viewing File"));

    // Opened again, the agent replays what was said.
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    one('[aria-label="Read as a chat"]', leaf("Appending Text And Viewing File")).click();
    const again = await until("the chat again", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    // The reply streams in as it is replayed, so its last words mark the replay's end.
    await until("the whole replay", () => all(".reply", again).length === 1 && one(".go", again).title === "Send" && one(".reply", again).textContent!.endsWith("."));
    const told = `${all(".you", again).map((said) => said.textContent)} | ${one(".reply", again).textContent!.slice(-18)}`;
    expect(told === "Append alpha | followed by alpha.", `the replay read as "${told}"`);
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // An agent that cannot open the session says why, and what is sent then fails at once in its words.
    const work = state.snapshot.sessions.find((session) => session.title === "Alpha")!.folder!;
    await files("write", { path: `${work}/chat/said-ses_named1.jsonl`, text: "", force: true });
    one('[aria-label="Read as a chat"]', leaf("Appending Text And Viewing File")).click();
    const lost = await until("the chat once more", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    const failed = () => all(".notice.failed", lost).map((note) => note.textContent);
    await until("why it could not open", () => failed().join() === "Session ses_named1 not found");
    tell(lost, "Hello again");
    await until("the message failed at once", () => failed().length === 2 && one(".go", lost).title === "Send");
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // Out of its last domain it goes, as nothing else lists it; and the agent goes from Settings.
    one('[aria-label="Remove from this domain"]', leaf("Appending Text And Viewing File")).click();
    await until("the session gone", async () => !(await snapshot()).sessions.some((session) => session.agent === "acp"));
    $("show-settings").click();
    one('#settings-nav [data-page="agents"]').click();
    one('#agents-table [aria-label="Delete"]').click();
    await until("the agent gone", () => !all("#agents-table li").length);
    $("close-settings").click();
  }],
  ["a routine made in its sheet runs now as a chat in its domain, waits for the person in a tab, and goes on in the same session at each run", async () => {
    const before = panes.length;
    await clickDomain("Memory");
    $("add-routine").click();
    await until("the routine's sheet", () => !$("routine").hidden && $("routine-domain").value === String(domain("Memory")!.id));
    $("routine-name").value = "Journal";

    // The folder comes from the system's panel, and the prompt from a file in it, then a skill.
    $("routine-choose").click();
    await until("the folder chosen", () => $("routine-folder").value.endsWith("/routine"));
    $("routine-prompt").value = "";
    $("routine-load").click();
    await until("the file's text in the prompt", () => $("routine-prompt").value === "Review the day");
    $("routine-load").click();
    const skill = `${$("routine-folder").value}/.claude/skills/journal/SKILL.md`;
    await until("the skill in the prompt", () => $("routine-prompt").value === `Review the day\n\nUse the \`journal\` skill at \`${skill}\`.`);

    // Daily on the days chosen says what it means; cron starts from it, and a mistake in it is told.
    const repeat = (name: string) => one(`#routine-repeat [data-repeat="${name}"]`).click();
    repeat("daily");
    expect(!$("routine-days").hidden && !$("routine-at").hidden && $("routine-each").hidden && $("routine-crontab").hidden, "daily did not ask for days and a time");
    for (const day of ["Sunday", "Saturday"]) one(`#routine-days [aria-label="${day}"]`).click();
    $("routine-time").value = "00:15";
    $("routine-time").dispatchEvent(new Event("input"));
    await until("the schedule said", () => $("routine-next").textContent!.startsWith("Weekdays at 00:15 · next "));
    repeat("cron");
    expect($("routine-cron").value === "15 0 * * 1-5", `cron started from ${$("routine-cron").value}`);
    $("routine-cron").value = "61 0 * * 1-5";
    $("routine-cron").dispatchEvent(new Event("input"));
    await until("the mistake told", () => $("routine-next").classList.contains("wrong") && $("routine-next").textContent!.includes("61 is not from 0 to 59"));
    $("routine-cron").value = "15 0 * * 1-5";
    repeat("daily");
    expect(all("#routine-days .on").length === 5 && $("routine-time").value === "00:15", "daily did not start from cron");
    (one("#routine-sheet") as HTMLFormElement).requestSubmit();
    await until("the routine in the list", () => $("routine").hidden && row("routine-list", "Journal"));
    const kept = state.snapshot.routines.find((routine) => routine.name === "Journal")!;
    expect(kept.schedule === "15 0 * * 1-5" && kept.said === "Weekdays at 00:15" && kept.next && !kept.runs?.length, `the routine was kept as ${JSON.stringify(kept)}`);

    // Run now starts its agent as a chat in no tab. Its session joins the domain, and the run waits for the person.
    one('[aria-label="Run now"]', row("routine-list", "Journal")!).click();
    const last = async () => (await snapshot()).routines.find((routine) => routine.name === "Journal")?.runs?.[0];
    await until("the run to wait for the person", async () => (await last())?.outcome === "asks", 20000);
    const ran = (await last())!;
    expect(ran.keeper && ran.session && panes.length === before, `the run was ${JSON.stringify(ran)}`);
    window.dispatchEvent(new Event("focus"));
    await until("the run's mark in the list", () => row("routine-list", "Journal")?.querySelector(".dot.blocked"));
    expect(domain("Memory")!.sessions.some((key) => key.id === ran.session!.id), "the run's session did not join Memory");
    // In its domain, the run's session is marked as the routine's.
    await until("the run's session marked in the tree", () => {
      unfoldTree();
      return state.snapshot.sessions.find((session) => session.id === ran.session!.id)?.routine === "Journal" && all(".leaf .scheduled", $("tree")).some((mark) => mark.title === "Run by Journal");
    });

    // Opened from the sheet, the run takes a tab, whose chat runs its agent from the keeper, the question waiting.
    row("routine-list", "Journal")!.click();
    await until("the run in the sheet", () => document.querySelector("#routine-runs .run.asks"));
    one("#routine-runs .run.asks").click();
    const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
    await until("its question", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
    const pane = newest();
    expect(pane.key === `${ran.session!.agent}/${ran.session!.id}` && pane.runs === "chat", "the tab did not run the run's session");

    // Answered there, the run is done, though its tab stays open.
    const finish = async (chat: HTMLElement) => {
      await until("the question", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
      answer(chat, "alpha");
      await until("the request", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
      answer(chat, "Allow");
      await until("the run done", async () => (await last())?.outcome === "done");
    };
    await finish(chat);

    // Run again, the routine goes on in the session, in the tab that has it open.
    const members = count("Memory");
    const again = async (what: string) => {
      const { id: was, due } = (await last())!;
      // A run is known by the second it was asked for in, and the stand-in ends one within it.
      await until("the next second", () => Date.now() >= (due + 1) * 1000);
      one('[aria-label="Run now"]', row("routine-list", "Journal")!).click();
      const run = await until(what, async () => {
        const run = (await last())!;
        return run.id !== was && run.outcome === "asks" ? run : undefined;
      }, 20000).catch(async (error) => {
        throw new Error(`${error.message}: the last run is ${JSON.stringify(await last())}, after ${was}; ${toast()}`);
      });
      expect(run.session?.id === ran.session!.id && count("Memory") === members, `${what} went to ${JSON.stringify(run)}, not on in ${ran.session!.id}`);
      return run;
    };
    const joined = await again("a run in the open tab");
    expect(!joined.keeper && panes.length === before + 1, "the run in the open tab started an agent of its own");
    await finish(chat);
    one(".close", pane.tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // With no tab it wakes the same session, which stays one row in its domain.
    const woken = await again("a run with no tab");
    expect(woken.keeper && panes.length === before, "the run with no tab was given one");
    unfoldTree();
// Memory stands in the tree once under each domain that holds it.
    const [marked, stands] = [all(".leaf .scheduled", $("tree")).length, all(".node.domain .title", $("tree")).filter((title) => title.textContent === "Memory").length];
    expect(marked === stands && state.snapshot.sessions.filter((session) => session.routine === "Journal").length === 1, `the routine's session stands in ${marked} rows, and Memory in ${stands}`);
    window.dispatchEvent(new Event("focus"));
    await until("the woken run's mark", () => row("routine-list", "Journal")?.querySelector(".dot.blocked"));
    row("routine-list", "Journal")!.click();
    (await until("the woken run in the sheet", () => document.querySelector<HTMLElement>("#routine-runs .run.asks"))).click();
    await finish(await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])")));
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // While a terminal has the session, a run waits and says so, and starts once that closes.
    const { id: done } = (await last())!;
    await sleep(1100);
    leaf("Journal").click();
    await until("the session in a terminal", () => panes.length === before + 1 && newest().id != null && newest().runs === "terminal");
    const play = () => one('[aria-label="Run now"]', row("routine-list", "Journal")!).click();
    play();
    await until("why the run waits", () => toast().includes("open in a terminal"));
    expect((await last())!.id === done, "a run started beside the terminal");
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
    play();
    await until("the run that waited", async () => {
      const run = (await last())!;
      return run.id !== done && run.outcome === "asks" && run.session?.id === ran.session!.id;
    }, 20000);
    // Its agent waits there now, so a click on its row opens it as a chat with that agent.
    window.dispatchEvent(new Event("focus"));
    await until("the run's mark once more", () => row("routine-list", "Journal")?.querySelector(".dot.blocked"));
    leaf("Journal").click();
    await finish(await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])")));
    one(".close", newest().tab).click();
    await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

    // Deleted from its menu, it goes, and its session stays.
    row("routine-list", "Journal")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 200 }));
    choose("Delete");
    await until("the routine gone", () => !row("routine-list", "Journal") && !state.snapshot.routines.length);
    expect(domain("Memory")!.sessions.some((key) => key.id === ran.session!.id), "the run's session left Memory with its routine");
  }],
];

export async function run(hold: boolean) {
  // A made-up pointer cannot be captured, and a glide would move the map
  // while the next step aims at it.
  Element.prototype.setPointerCapture = () => {};
  map.still = true;
  // ADE's waits on panes are shortened, and each step that tests one waits it out.
  Object.assign(timing, { quiet: 600, linger: 400, settle: 800 });
  sideTiming.every = 400;

  // The window opens on someone's desk. Their own pointer, wheel and keys are
  // kept out of the page, so a stray move cannot disturb a step: a terminal
  // follows the mouse itself, apart from the pointer, and a tooltip takes the
  // title of whatever the pointer rests on.
  const theirs = ["pointerover", "pointerout", "pointerenter", "pointerleave", "pointerdown", "pointermove", "pointerup", "mousedown", "mousemove", "mouseup", "mouseover", "mouseout", "mouseenter", "mouseleave", "click", "dblclick", "wheel", "keydown"];
  for (const type of theirs) {
    window.addEventListener(type, (event) => event.isTrusted && event.stopImmediatePropagation(), true);
  }

  // The test moves the map and hides the list, which must not replace what the
  // user left. It starts from the list showing, whatever they left.
  Storage.prototype.setItem = () => {};
  showList(true);
  setWidth("list");
  setWidth("panel");

  // Out of sight, a window gets slow timers and its monitor reads nothing, so
  // steps would time out one after another. Each step waits a little for the
  // window to show, the run stops if it does not, and the report says how
  // much of the run was out of sight.
  const inSight = () => until("the window", () => !document.hidden, 10000).then(() => true, () => false);
  const began = performance.now();
  let unseen = 0;
  let hiddenAt = document.hidden ? began : null;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = performance.now();
    else if (hiddenAt !== null) [unseen, hiddenAt] = [unseen + performance.now() - hiddenAt, null];
  });

  const results: string[] = [];
  // An error nobody caught fails the run, whichever step it happened under.
  const uncaught: string[] = [];
  window.addEventListener("error", (event) => uncaught.push(event.message));
  window.addEventListener("unhandledrejection", (event) => uncaught.push(String(event.reason)));
  for (const [at, [name, step]] of steps.entries()) {
    if (!(await inSight())) {
      results.push(`FAIL  ${name}: the window was out of sight, so the run stopped with ${steps.length - at} steps not run. Keep it in front and run again`);
      break;
    }
    try {
      await step(hold);
      results.push(`ok    ${name}`);
    } catch (error) {
      // A refusal shows as a message on the page, which usually says why a step failed.
      const said = toast() ? `, and the page said "${toast()}"` : "";
      results.push(`FAIL  ${name}: ${(error as Error).message}${said}`);
    }
  }
  results.push(...uncaught.map((message) => `FAIL  uncaught error: ${message}`));
  const failed = results.filter((line) => line.startsWith("FAIL")).length;
  if (hiddenAt !== null) unseen += performance.now() - hiddenAt;
  const seconds = (ms: number) => Math.round(ms / 1000);
  const took = `${seconds(performance.now() - began)} s${unseen > 1000 ? `, ${seconds(unseen)} s of it out of sight` : ""}`;
  results.push(failed ? `${failed} of ${steps.length} steps failed in ${took}` : `all ${steps.length} steps passed in ${took}`);
  const outcome = { report: results.join("\n"), failed: failed > 0 };
  if (tauri) await tauri.core.invoke("selftest_done", outcome);
  else await fetch("/selftest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(outcome) });
}
