// Tabs and views on a large map: opening chats and shells, moving between them and the views, a page beside, and what the page holds once they close.

import { activate, closePane, openShell, showPane } from "../../app/panes";
import { panes, show, showList, type TermPane } from "../../main";
import { $ } from "../../shared/dom";
import { before, expect, measure, note, painted, sleep, test, until } from "../harness";
import { crowd, key, one, openChat, sideAdd, sideClear, titled } from "../page";

before(crowd);

/** Notes the page's size, where the browser tells its script heap, and answers its elements. */
async function size() {
  // The browser collects what was let go, where it lets the page ask.
  (window as Window & { gc?: () => void }).gc?.();
  await sleep(300);
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  if (heap !== undefined) note("MB of script", heap / 1048576);
  const elements = document.getElementsByTagName("*").length;
  note("elements", elements);
  return elements;
}

let empty = 0; // The page's elements before any tab opened.
let long: TermPane; // The chat of 400 turns.

test("the page as it starts", async () => {
  const [loaded] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  note("ms to load", loaded.loadEventEnd);
  empty = await size();
});

measure("open a long chat", async () => (long = await openChat(titled("Session 0:"))), { budget: 400 });
measure("open a long Codex chat", () => openChat(titled("Codex 0:")), { budget: 150 });
measure("open a chat", (round) => openChat(titled(`Session ${[1, 2, 7][round]}:`)), { repeat: 3, budget: 200 });
measure("open a shell", async () => {
  const pane = await openShell(null);
  await until("the shell", () => pane?.node.querySelector(".xterm-screen"));
}, { repeat: 4, budget: 250 });
test("the page with nine tabs open", size);

measure("switch tabs", (round) => {
  const pane = panes[round % panes.length];
  showPane(pane);
  activate(pane);
}, { repeat: 18, budget: 50, frame: 100 });
measure("go to the map and back", async () => {
  show("map");
  await painted();
  show("shell");
}, { repeat: 4, budget: 120, frame: 100 });
measure("open the monitor and back", async () => {
  show("monitor");
  await painted();
  show("shell");
}, { repeat: 3, budget: 100, frame: 100 });
measure("hide and show the list", async () => {
  showList(false);
  await painted();
  showList(true);
}, { repeat: 4, budget: 120, frame: 100 });

// A page beside the long chat, and its Servers menu, which asks the core whether each server runs.
const page = async () => {
  sideAdd("Browser");
  await until("the page's tab", () => $("side").querySelector(".page-view:not([hidden])"));
};
measure("open and close a page beside a chat", async (round) => {
  if (!round) showPane(long);
  await page();
  await painted();
  one("#side-tabs .tab .close").click();
}, { repeat: 3, budget: 100 });
measure("open a page's Servers menu", async (round) => {
  if (!round) await page();
  one(".page-view:not([hidden]) [aria-label=Servers]", $("side")).click();
  await until("the menu", () => document.querySelector(".side-menu"));
  await painted();
  key("Escape");
}, { repeat: 3, budget: 200 });

measure("close a tab", () => closePane(panes.at(-1)!), { repeat: 9, budget: 80, frame: 100 });
test("closed, the tabs leave nothing behind, however often a long chat opened", async () => {
  sideClear();
  for (let round = 0; round < 3; round++) closePane(await openChat(titled("Session 0:")));
  const left = (await size()) - empty;
  expect(!panes.length && left <= 50, `${panes.length} tabs stayed open, and ${left} more elements than before any opened`);
});
