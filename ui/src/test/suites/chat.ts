// A Claude Code session as a chat: reading its record, running its agent, the composer, and the cards a turn ends with.

import { binding, makeComposer } from "../../chat/compose";
import { panes, screenText, send, timing } from "../../main";
import { $ } from "../../shared/dom";
import { closeMenu } from "../../shared/menu";
import type { ChatReply } from "../../shared/types";
import { before, expect, sleep, test, until } from "../harness";
import { all, answer, answers, asked, carryTo, centre, dragBy, inView, key, leaf, newest, one, pictured, runsWith, seed, sideClear, sideFrontName, sideNames, snapshot, tell } from "../page";

before(seed);

test("a session reads as a chat from its record and starts its agent with no terminal, its work unfolds to a step's own, and its terminal starts it", async () => {
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden]) .column"));
  const rows = () => [...chat.querySelectorAll(":scope > * > *")].map((row) => row.className.split(" ")[0]).join();
  await until("the turn", () => rows() === "you,work,reply,changed,turn");
  const pane = newest();
  await until("its agent, started as the chat showed", () => pane.runs === "chat" && pane.id !== null && pane.body.hidden);
  expect(one(".you", chat).textContent === "Change the second line of the note.", "the chat did not show what was typed");
  // The pictures that came with it are read from the record once its row shows, each drawn in its own shape beside the other.
  const shapes = () => all<HTMLImageElement>(".you .pictures img", chat).map((picture) => `${picture.naturalWidth}:${picture.naturalHeight} as ${picture.clientWidth}:${picture.clientHeight}`).join();
  await until(() => `a wide picture and a tall one, not ${shapes()}`, () => shapes() === "4:2 as 4:2,2:4 as 2:4");
  expect(one(".reply strong", chat).textContent === "Two, changed", "the reply was not drawn as Markdown");
  const did = one(".sum .did", chat).textContent;
  expect(did === "Thought 2s · read notes.md · edited notes.md · ran 1 command", `the work was told as "${did}"`);
  expect(one(".sum .counts", chat).textContent === "+1−1", `the work's lines were counted as ${one(".sum .counts", chat).textContent}`);
  // The files it changed are a card above the line that ends it, which tells how long it took.
  const card = one(".changed", chat);
  expect(one(".name", card).textContent === "notes.md" && one(".counts", card).textContent === "+1−1" && one<SVGElement>("svg", card).dataset.file === "markdown", `the changed files read "${card.textContent}"`);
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
  await sleep(timing.chat + 300);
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
  // Which of the two shows is kept a moment after each switch.
  const keptAsChat = async () => (await snapshot()).panes.open.some((kept) => kept.kind === "session" && kept.chat);
  await until("the tab kept as its terminal", async () => !(await keptAsChat()));
  asChat.click();
  await until("the chat again", () => !chat.closest<HTMLElement>(".chat")!.hidden && pane.body.hidden);
  await until("the tab kept as a chat", keptAsChat);
  // An agent found running after ADE quit tells again all it printed since it started, earlier turns among it, which go above the record's last turn already shown.
  const [agent, id] = pane.key!.split("/");
  const { events } = await send<ChatReply>("chat", { command: "read", args: { session: { agent, id } } });
  pane.chat!.tell([{ event: "item", id: "earlier", row: "said", by: "agent", text: "Said before" }, ...events, { event: "turn", failed: false }]);
  await until("the earlier turn above the last", () => chat.querySelector(":scope > * > *")?.textContent === "Said before" && rows() === "reply,you,work,reply,changed,turn");
  // A reply's diagram stays drawn while the agent takes the next turn, or works on after it.
  pane.chat!.tell([{ event: "item", id: "drawn", row: "said", by: "agent", text: "```mermaid\nflowchart LR\n  A --> B\n```" }, { event: "turn", failed: false }]);
  const diagram = await until("the reply's diagram", () => chat.querySelector(".diagram svg"), 15000);
  pane.chat!.tell([{ event: "item", id: "next", row: "said", by: "you", text: "And then?" }]);
  await sleep(200);
  expect(diagram.isConnected, "the reply before the next turn lost its diagram");
  // One is drawn as soon as its block has ended, while the reply goes on, a fence inside a longer one ending nothing, and stays as the reply ends.
  const chart = "```mermaid\nflowchart TB\nC[\"CXL · UB\"] --> D\n\nD --> E\n```";
  const [text, rest] = [`Look:\n\n${chart}\n\n\`\`\`\`text\n${chart.slice(0, -4)}`, "\n```\n\nWithin\n````\n\nIt goes"];
  pane.chat!.tell([{ event: "item", id: "long", row: "said", by: "agent", text }]);
  const early = await until("the diagram of a reply being written", () => chat.querySelector(".reply.writing .diagram svg"), 15000);
  pane.chat!.tell([{ event: "more", id: "long", text: rest }]);
  await until("the words after it", () => chat.querySelector(".reply.writing")?.textContent?.endsWith("It goes"));
  expect(all(".reply.writing .diagram", chat).length === 1 && all(".reply.writing .code", chat).length === 1, "a fence inside a longer one was taken for its end");
  pane.chat!.tell([{ event: "more", id: "long", text: " on." }, { event: "turn", failed: false }]);
  await until("the reply whole", () => !chat.querySelector(".reply.writing") && chat.textContent?.includes("It goes on."));
  expect(early.isConnected && all(".diagram svg", chat).length === 2, "the diagram was drawn again as its reply ended");
  // A dot parts how many steps failed from what was done, on the work's line alone and not above the step that failed.
  pane.chat!.tell([{ event: "item", id: "broke", row: "step", tool: "Bash", does: "run", title: "false", state: "failed", took: null, path: null, line: null, input: "false", output: "", cut: false }, { event: "turn", failed: false }]);
  const count = await until("the failed step counted", () => chat.querySelector(".sum .failed"));
  count.closest<HTMLElement>(".sum")!.click();
  const broke = await until("the failed step", () => chat.querySelector(".step.failed"));
  const dot = (node: Element) => getComputedStyle(node, "::before").content;
  expect(dot(one(".sum .failed", chat)) === '"·"' && dot(broke) === "none", `the dots were ${dot(one(".sum .failed", chat))} and ${dot(broke)}`);
  // Why a turn failed stands at its end, though a step left running long before is told as cut short after it.
  const slow = { event: "item" as const, id: "slow", row: "step" as const, tool: "Bash", does: "run" as const, title: "sleep 9", took: null, path: null, line: null, input: "sleep 9", output: "", cut: false };
  pane.chat!.tell([{ ...slow, state: "running" }]);
  pane.chat!.tell([{ event: "item", id: "since", row: "said", by: "agent", text: "Worked on" }]);
  pane.chat!.tell([{ event: "item", id: "why", row: "note", note: "failed", text: "You've hit your usage limit." }, { ...slow, state: "failed" }, { event: "turn", failed: true }]);
  await until("the failure told", () => chat.querySelector(".notice.failed"));
  const order = all(".step.failed, .sum .failed, .reply, .notice.failed", chat).slice(-2).map((node) => node.textContent).join(" | ");
  expect(order === "Worked on | You've hit your usage limit.", `the turn ended on "${order}"`);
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
  pane.chat!.tell([{ event: "item", id: "limit", row: "limit", text: "Reached your five-hour limit", resets: Date.now() + 600 }]);
  await until("word of the limit", () => one(".foot", pane.chat!.node).querySelector(".reached")?.textContent === "Reached your five-hour limit");
  expect(rows() === kept, "word of a limit became a row");
  await until("the limit reset", () => !one(".foot", pane.chat!.node).querySelector(".reached"));
  sideClear();
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("a picture of a chat is enlarged whole, shows at its own size where it is clicked, is dragged about, and goes by its button, Escape or a click beside it", async () => {
  // A screenshot of a long page, much taller than the window.
  const restore = pictured(() => [1600, 4800]);
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  const small = await until("a picture", () => document.querySelector<HTMLImageElement>(".pane:not([hidden]) .you .pictures img"));
  await until("the picture read", () => small.src);
  const shown = () => document.querySelector<HTMLElement>(".enlarged");
  const enlarged = async () => {
    small.click();
    await until("the picture enlarged", () => shown()?.querySelector(".sized"));
    return one("img", shown()!);
  };
  const image = await enlarged();
  const fits = image.getBoundingClientRect();
  const room = one(".stage", shown()!).getBoundingClientRect();
  expect(Math.round(fits.top - room.top) === 16 && Math.round(room.bottom - fits.bottom) === 16 && Math.abs(fits.width / fits.height - 1 / 3) < 0.01, `it shows from ${fits.top} to ${fits.bottom} of ${room.top} to ${room.bottom}, ${fits.width} wide`);
  const at = { clientX: fits.left + fits.width / 2, clientY: fits.top + fits.height / 2 };
  image.dispatchEvent(new MouseEvent("click", { bubbles: true, ...at }));
  const large = image.getBoundingClientRect();
  expect(large.width === 1600 && Math.abs((at.clientY - large.top) / large.height - 0.5) < 0.01, `a click showed it ${large.width} wide, with ${(at.clientY - large.top) / large.height} of it under the pointer`);
  dragBy(one(".picture", shown()!), [-50, -300]);
  const moved = image.getBoundingClientRect();
  expect(moved.left - large.left === -50 && moved.top - large.top === -300, `dragged, it moved by ${moved.left - large.left} and ${moved.top - large.top}`);
  // Larger than the window, it leaves the button in sight and in reach.
  const close = one('[aria-label="Close"]', shown()!);
  const [x, y] = centre(close);
  expect(close.contains(document.elementFromPoint(x, y)), "the picture covers the button that closes it");
  close.click();
  expect(!shown(), "its button did not put it away");
  await enlarged();
  key("Escape");
  expect(!shown(), "Escape did not put it away");
  await enlarged();
  one(".picture", shown()!).click();
  expect(!shown(), "a click beside it did not put it away");
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  restore();
});

test("the pictures a stretch of work saw are turned through by the arrows, those its line only counts too", async () => {
  // Each as wide as its place among them, so what shows tells which it is.
  const restore = pictured((row, nth) => [100 + 10 * (row === "look" ? nth : 2 + nth), 100]);
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  await until("the record's turn", () => chat.querySelector(".turn"));
  const step = { event: "item", row: "step", does: "read", tool: "Read", state: "done", input: "", output: "", line: null, took: null } as const;
  newest().chat!.tell([
    { event: "item", id: "ask", row: "said", by: "you", text: "Look at these." },
    { ...step, id: "look", title: "one.png", path: "/work/one.png", pictures: 2 },
    { ...step, id: "again", title: "two.png", path: "/work/two.png", pictures: 3 },
  ]);
  const line = await until("the pictures on the work's line", () => all(".work .shots", chat).find((shots) => all<HTMLImageElement>("img", shots).filter((image) => image.src).length === 3));
  expect(one(".more", line).textContent === "+2", `the line counts "${one(".more", line).textContent}" more`);
  const shown = () => document.querySelector<HTMLElement>(".enlarged")!;
  const says = async (place: string, name: string, width: number) => {
    await until(() => `${place}, ${name}, ${width} wide, not ${shown().innerText}, ${shown().querySelector("img")?.naturalWidth} wide`, () => one(".count", shown()).textContent === place && one(".name", shown()).textContent === name && shown().querySelector("img")?.naturalWidth === width);
  };
  const arrow = (label: string) => one(`[aria-label="${label}"]`, shown()) as HTMLButtonElement;
  one(".more", line).click();
  await says("4 of 5", "two.png", 130);
  arrow("Next").click();
  await says("5 of 5", "two.png", 140);
  expect(arrow("Next").disabled && !arrow("Previous").disabled, "the last one offers a next");
  // The button that was pressed can take no keys now, and the arrow keys still turn.
  for (const _ of [1, 2, 3, 4, 5]) key("ArrowLeft");
  await says("1 of 5", "one.png", 100);
  expect(arrow("Previous").disabled && !arrow("Next").disabled, "the first one offers a previous");
  key("Escape");
  // Unfolded, a step's own are larger, and still turn to those of the step before.
  one(".sum", line.closest<HTMLElement>(".work")!).click();
  const second = await until("the second step", () => all(".step .line", chat).find((line) => line.textContent!.includes("two.png")));
  second.click();
  const own = () => all<HTMLImageElement>(".shots.whole img", chat).filter((image) => image.src);
  await until("its own pictures", () => own().length === 3);
  own()[0].click();
  await says("3 of 5", "two.png", 120);
  arrow("Previous").click();
  await says("2 of 5", "one.png", 110);
  key("Escape");
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  restore();
});

test("a chat runs the agent itself: its asks are answered on the composer, a turn stops, and its terminal takes over and gives back", async () => {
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
});

test("a chat's composer finishes a command and a file's name, sends a picture, holds what is typed while the agent works, names what the agent runs with, and keeps a draft", async () => {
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
  // An `@` finds a file by its name, as Files does, and ⏎ finishes it without sending. Of the two that fit, the better fit comes first.
  type("See @readme.m");
  await until(() => `both files, the better fit first, not ${offers()}`, () => offers() === "README.md,read-me.md");
  expect(one<SVGElement>(".offers .offer svg", chat).dataset.file === "readme", "a file offered has no sign");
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
});

test("a page the agent serves in the desktop app's browser is a card with its screenshot that opens it in Web, until the agent stops it", async () => {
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
});

test("a turn Claude's desktop app wraps up checks off its task list, which then goes, and ends with a box whose buttons answer it", async () => {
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
});
