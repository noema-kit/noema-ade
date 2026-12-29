// A pane's terminal: what is typed, links, a Mac's keys, what agents ask of it, finding text, a reader's place, and panes kept after ADE quits.

import { dropFiles, panes, reopen, screenText, state, timing } from "../../main";
import { $ } from "../../shared/dom";
import { mac } from "../../shared/keys";
import { coreOf } from "../../terminal/xterm";
import { before, expect, sleep, test, until } from "../harness";
import { all, choose, clickLink, key, linksOn, listed, newest, newShell, offered, one, redrawn, seed, side, sideClear, sideFrontName, sideNames, sign, snapshot, typeIn } from "../page";

before(seed);

test("what an input method types reaches the pane however late its text comes", async () => {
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
});

test("⌘-click opens a path or a web address in a pane's text, also under a program with the mouse", async () => {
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
});

test("a pane takes a Mac's editing keys, ⌘K clears it, ⌘T and ⌘D open where it works, and dropped files come as paths", async () => {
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
});

test("a pane answers what an agent asks of its terminal, and tells a program that asks of keys in full", async () => {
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
});

test("⇧⌘F finds text in a pane, match by match, and ⎋ puts the bar away", async () => {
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
});

test("a reader keeps their place while hiding the list wraps the lines again and makes a program draw again", async () => {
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
    await redrawn(pane, "the program to finish drawing", () => row("line 300 of") >= 0);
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
      await redrawn(pane, "the program to draw again", () => drew);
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
  await redrawn(pane, "the rows", () => buffer.baseY > 500);
  for (const when of ["the list went", "the list came back"]) {
    const resized = pane.resized;
    key("h", { metaKey: true });
    await redrawn(pane, "the pane to change size", () => pane.resized !== resized);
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
});

test("a pane found again after ADE quit shows what its keeper kept, without answering the questions in it, and has the tabs of its side panel again", async () => {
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
  // As when ADE starts again: the pane comes back from what was kept for it, here by an older ADE, which had Context as a tab.
  state.snapshot.panes = { open: [{ kind: "shell", folder: first.folder!, name: null, keeper: first.keeper, side: { tabs: [{ kind: "context" } as never, { kind: "changes" }, { kind: "page", url: "http://localhost:9/" }], front: 1 } }], layout: 0 };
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
  // The tabs of its own side panel come back with it, but for one of a kind no longer shown, the one in front in front, and a page is not asked for until it is looked at.
  side();
  await until("its panel's tabs", () => state.active === again && sideNames() === "Changes,localhost:9" && sideFrontName() === "Changes");
  expect(!document.querySelector("#side-boards iframe[src]"), "a page out of sight was loaded as ADE started");
  sideClear();
  one(".close", again.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("a shell run in the background leaves its tab, runs on after ADE quits, and takes a tab again", async () => {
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
});

test("a program that draws its own screen scrolls as far as the wheel turns, and ⌘W and ⇧⌘T close and reopen", async () => {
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
});
