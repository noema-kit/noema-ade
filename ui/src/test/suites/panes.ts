// Panes of sessions: opening one, the keys between views and tabs, the monitor, the command center, the starter and the tabs' strip.

import { panes, screenText, send, setWidth, showList, state, type TermPane, timing } from "../../main";
import { $ } from "../../shared/dom";
import { closeMenu } from "../../shared/menu";
import { before, expect, sleep, test, until } from "../harness";
import { all, carryTo, centre, choose, domain, key, leaf, newest, newShell, offered, one, onScreen, onTop, paneTitled, pointer, rightClick, row, SCROLL_BAR, seed, snapshot, terminal, titles, toast } from "../page";

before(seed);

test("opening a session fills the window with its terminal, and typing reaches the agent", async () => {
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
});

test("keys switch between the map and the terminal, and hide the list", async () => {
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
});

test("⌃⌘4 shows what the machine is doing, and what the open pane's processes add up to", async () => {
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
});

test("a session carried to a pane's right edge opens beside it, and carried onto the pane becomes a tab there", async () => {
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
  // Alpha stays laid out behind Beta, where Tab could walk into it: it gives the keys back, and Beta stays the active one.
  alphaPane.face.focus();
  expect(state.active === betaPane && betaPane.node.contains(document.activeElement), "a tab kept behind the one in front took the keys");
  expect(titles("open-list").length === 2, `open sessions were ${titles("open-list")}`);
});

test("a session that writes out of sight is marked ready, and the open panes are kept", async () => {
  const alpha = paneTitled("Alpha");
  expect(alpha.node.hidden, "Alpha was still on screen");
  await until("Alpha to settle", () => Date.now() - alpha.born > timing.settle + 200);
  await send("pane", { command: "write", args: { pane: alpha.id, data: "ping\r" } });
  await until("Alpha to be ready", () => row("open-list", "Alpha")?.querySelector(".dot.ready"));
  expect($("show-shell").classList.contains("ready"), "the terminal button showed nothing");
  const { open, layout } = (await snapshot()).panes;
  expect(open.length === 2 && JSON.stringify(layout) === '{"tabs":[0,1],"front":1}', `the panes kept were ${JSON.stringify({ open, layout })}`);
});

test("keys bring the session that needs you, and each tab of a group in turn", async () => {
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
});

test("the command center brings a tab by its name, and runs a command by its name", async () => {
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
});

test("the starter stands in the middle for ⌘N and under the list's row for the list, and a strip's + opens a menu that starts a tab of its group", async () => {
  // From ⌘N the starter stands where the command center does, the same with the list shown or hidden, once it has settled into place.
  const place = async () => {
    await until("the starter", () => !$("starter").hidden);
    await Promise.all($("starter").getAnimations().map((settling) => settling.finished));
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
});

test("a tab comes forward at a press, moves along its strip when carried, and says how its session is doing", async () => {
  const [alpha, beta] = ["Alpha", "Beta"].map(paneTitled);
  pointer(beta.tab, "pointerdown", centre(beta.tab));
  pointer(document.body, "pointerup", centre(beta.tab));
  expect(!beta.node.hidden && alpha.node.hidden && beta.tab.classList.contains("front"), "a press on Beta's tab did not bring it forward");
  // No card hangs on a tab; its right click opens a menu of what it does, its words in line with its rules.
  expect(!beta.tab.title, `Beta's tab had a card: ${JSON.stringify(beta.tab.title)}`);
  beta.tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
  expect(!document.querySelector(".side-menu .heading") && offered().startsWith("Show,") && offered().includes("Fork,Rename…") && offered().includes("Copy resume command") && offered().includes("Move to the side,Move below,Fork") && offered().endsWith("Stop and close,Close others,Close all"), `Beta's menu offered ${offered()}`);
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
});

test("closing the last session returns to the map, also when a click on its row has yet to act", async () => {
  // A row acts on a click after a moment, in case it is the first of a double click.
  row("open-list", "Beta")!.click();
  for (const title of ["Alpha", "Beta"]) one(".close", row("open-list", title)!).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  expect(!$("panel").hidden, "the domain panel did not come back");
  await sleep(timing.click + 100);
  expect($("shell").hidden && !document.querySelector(".pane"), "the click on its row brought a closed tab back");
});

test("a right click on a tab moves it to a group of its own, and closes the others, those after it or all, which can open again", async () => {
  const order = () => all(".strip .tab .title").map((node) => node.textContent).join();
  const heading = () => document.querySelector(".side-menu .heading")?.textContent;
  for (const title of ["Alpha", "Beta"]) {
    leaf(title).click();
    await until(`${title} open`, () => paneTitled(title)?.id != null);
  }
  newShell();
  await until("a shell", () => newest().shell && newest().id != null);
  expect(order() === "Alpha,Beta,Shell", `the tabs were ${order()}`);

  // A shell's program would not come back, so closing it with others asks first.
  rightClick(paneTitled("Alpha").tab);
  choose("Close to the right");
  await until("the question", () => heading()?.startsWith("Stop and close 2 tabs?"));
  choose("Cancel");
  expect(order() === "Alpha,Beta,Shell", `after Cancel the tabs were ${order()}`);
  rightClick(paneTitled("Alpha").tab);
  choose("Close to the right");
  await until("the question again", heading);
  choose("Stop and close");
  expect(order() === "Alpha" && toast() === "Closed 2 tabs", `the tabs were ${order()}, and the message ${toast()}`);
  all("button", $("toast"))[0].click();
  await until("both open again, in their order", () => order() === "Alpha,Beta,Shell" && newest().id != null);

  rightClick(paneTitled("Shell").tab);
  choose("Move to the side");
  await until("two groups", () => all(".group").length === 2 && onScreen() === 2);
  rightClick(paneTitled("Shell").tab);
  expect(!offered().includes("Move") && !offered().includes("Close others"), `alone in its group the shell offered ${offered()}`);
  choose("Stop and close");
  await until("one group", () => order() === "Alpha,Beta");

  // Agents that rest close at once, as their sessions open again whole.
  await until("both at rest", () => ["Alpha", "Beta"].every((title) => !paneTitled(title).tab.querySelector(".dot.active, .dot.blocked")), timing.quiet + 5000);
  rightClick(paneTitled("Beta").tab);
  choose("Close all");
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  expect(!heading(), `closing agents at rest asked ${heading()}`);
});
