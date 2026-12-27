// Sessions in the list: new ones of each agent, a name, and the list's parts.

import { state } from "../../main";
import { $ } from "../../shared/dom";
import { before, expect, sleep, test, until } from "../harness";
import { all, centre, choose, count, followsId, key, leaf, leaves, offered, one, pointer, seed, snapshot, terminal, titles } from "../page";

before(seed);

test("a new session joins its domain at once", async () => {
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
});

test("a new session that never got a prompt leaves its domain", async () => {
  one(".tab .close").click();
  await until("the session to leave", () => count("Memory") === 2 && titles("domain-sessions").length === 2);
  expect((await snapshot()).missing.length === 0, "it was left as a missing session");
});

test("a new Codex session joins its domain, then takes the ID Codex chose", async () => {
  await followsId("Codex", "Codex", "01a20000-0000-7000-8000-00000000000a", 3, () => until("the session in Memory", () => count("Memory") === 3));
  expect(state.snapshot.last_agent === "codex", "the agent chosen was not kept");
});

test("a new Antigravity session runs agy, then takes the ID agy chose", async () => {
  await followsId("Antigravity", "agy", "6b4c3a20-0000-4000-8000-00000000000a", 4);
});

test("a session is renamed by a double click on its row, in the agent's own records", async () => {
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
});

test("the list's parts move by a drag and from their menu, and one taken out comes back", async () => {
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
  // The click that ends a drag folds nothing. The next is a press of its own, which comes later.
  await sleep(0);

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
});
