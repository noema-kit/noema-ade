// Panes side by side: shells beside a session, what a program reports of itself, splits, and the keys between panes.

import { panes, screenText, type TermPane, timing } from "../../main";
import { $ } from "../../shared/dom";
import { before, expect, sleep, test, until } from "../harness";
import { all, carryTo, key, leaf, one, onScreen, paneTitled, seed, snapshot, split, terminal, titles, typeIn } from "../page";

before(seed);

test("a shell opens below a session, and its pane closes when the shell exits", async () => {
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
  const term = (panes.find((pane) => !pane.key) as TermPane).term;
  const buffer = term.buffer.active;
  // The command as typed holds the word too, so its own line is waited for.
  const line = await until("the coloured word", () => [...Array(buffer.length).keys()].map((row) => buffer.getLine(row)!).findLast((line) => line.translateToString(true) === "lilac"));
  const cell = line.getCell(0)!;
  expect(document.documentElement.dataset.mode === "light", "the shell was not in light mode");
  expect(cell.isFgPalette() && cell.getFgColor() === 254 && cell.isBgPalette() && cell.getBgColor() === 146 && term.options.minimumContrastRatio === 1, "the shell's own colours were changed");
  await sleep(timing.linger);
  typeIn(input, "exit\r");
  await until("the shell's pane to close", () => onScreen() === 1 && titles("open-list").join() === "Alpha");
});

test("a program that says what it is doing marks its pane, and one that waits for an answer stands out", async () => {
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
});

test("a split divides only its own pane, so panes tile in rows and columns", async () => {
  split("down");
  await until("a shell below", () => onScreen() === 2);
  split("right");
  await until("a third pane", () => onScreen() === 3);
  const [alpha, left, right] = all(".group").map((node) => node.getBoundingClientRect());
  expect(left.top >= alpha.bottom && right.top === left.top && right.left >= left.right, "the shells did not sit side by side below");
  expect(Math.abs(alpha.width - (right.right - left.left)) < 2, "the session above did not keep the full width");
  expect(document.querySelectorAll(".divider").length === 2, "expected an edge between each pair");
});

test("keys move between the panes on screen, by place and in turn", async () => {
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
});

test("a pane carried onto another's top edge moves above it", async () => {
  const shell = paneTitled("Shell");
  const alpha = paneTitled("Alpha").node.getBoundingClientRect();
  await carryTo(shell.tab, [alpha.left + alpha.width / 2, alpha.top + 12]);
  expect(onScreen() === 3, `${onScreen()} terminals were on screen`);
  const [moved, under] = [shell.node.getBoundingClientRect(), paneTitled("Alpha").node.getBoundingClientRect()];
  expect(moved.bottom <= under.top + 1 && Math.abs(moved.width - under.width) < 2, "the shell did not move above Alpha");
  expect($("drop").hidden, "the drop outline stayed");
});

test("a shell is renamed by a double click on its title", async () => {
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
});
