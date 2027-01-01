// What a chat's turn shows as the agent works: its mark, a visual, a diagram, the task list, forks, and work in the side panel.

import { panes, screenText, send, type TermPane } from "../../main";
import { $ } from "../../shared/dom";
import { closeMenu } from "../../shared/menu";
import type { PaneReply } from "../../shared/types";
import { before, expect, painted, sleep, test, until } from "../harness";
import { all, answer, asked, carryTo, centre, clickDomain, inView, leaf, leaves, newest, newShell, one, onScreen, pointer, row, seed, sideAdd, sideClear, sideFrontName, sideNames, tell, VIEW } from "../page";

before(seed);

test("a turn's mark keeps turning as the agent goes from thinking to work, a visual an agent draws with ADE's tools stands in the chat in the kit's colours with nothing in it run, and its recap's buttons answer", async () => {
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  const pane = newest();
  const box = one("textarea", chat) as HTMLTextAreaElement;
  await until("the agent", () => pane.runs === "chat" && pane.id !== null && !box.disabled);
  // What the agent does changes under one mark, whose animation goes on rather than starting over.
  tell(chat, "Think it over");
  const mark = await until("the agent thinking", () => (chat.querySelector(".activity .doing")?.textContent === "Thinking" ? chat.querySelector(".activity") : null));
  // Its animation is paused and set by the page's frames, which WebKit shows where it may leave a running one unshown.
  const turning = mark!.querySelector(".stir i")!.getAnimations()[0];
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
  expect(!root.querySelector("script") && !root.querySelector("[onload]") && !root.querySelector("img")!.hasAttribute("src"), "the visual kept a script, a handler or an outside address");
  // It starts from the kit: a tinted plate takes its tint and its words the tint's ink, and a link has no fill and ends in the head of its own tint.
  const [plate, link, label] = [one(".c-teal > rect", root), one("path.arr", root), one(".c-teal > .ts", root)].map((made) => getComputedStyle(made));
  const ink = getComputedStyle(one("text", root)).fill;
  expect(plate.fill !== "rgb(0, 0, 0)" && plate.stroke !== "none" && label.fill !== ink && label.fontSize === "11.5px", `a tinted plate was filled ${plate.fill} and edged ${plate.stroke}, and its words ${label.fill} at ${label.fontSize}, beside plain words in ${ink}`);
  expect(link.fill === "none" && link.markerEnd.includes("#arrow-teal") && !!root.querySelector("marker#arrow-teal path") && !!root.querySelector("marker#arrow"), `a link was filled ${link.fill} and ended in ${link.markerEnd}`);
  // A class the visual defines itself is its own, though the kit has one of that name: the kit adds no edge to it.
  const own = getComputedStyle(one("rect.box", root));
  expect(own.fill === "none" && own.stroke === "none", `a class the visual defined itself was filled ${own.fill} and edged ${own.stroke}`);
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
});

test("the task list stays at the foot of its turn through a message sent into it, goes once the agent answers on its last step, and stands still when stopped", async () => {
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  const pane = newest();
  const box = one("textarea", chat) as HTMLTextAreaElement;
  await until("the agent", () => pane.runs === "chat" && pane.id !== null && !box.disabled);
  const list = () => chat.querySelector<HTMLElement>(".todo");
  const stands = () => all(".todo .task", chat).map((task) => task.className.replace("task ", "")).join();
  const turning = () => list()!.querySelector(".running .mark")!.getAnimations().length > 0;
  /** Sends `text` into the turn under way, and waits until the agent has taken it. */
  const join = async (text: string) => {
    box.value = text;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true }));
    return until(`"${text}" taken`, () => all(".you:not(.sent)", chat).find((you) => one(".bubble", you).textContent === text));
  };
  tell(chat, "Keep a list");
  await until("the list", () => stands() === "done,running,pending");
  expect(turning(), "the step in hand did not turn");
  const said = await join("Mind the tests");
  await until("the list under the message", () => said.compareDocumentPosition(list()!) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(stands() === "done,running,pending" && turning(), `after a message the list stood as "${stands()}"${turning() ? "" : ", still"}`);
  await join("And finish");
  await until("the turn's end", () => !chat.querySelector(".activity") && all(".reply", chat).at(-1)?.textContent === "All of it is done.");
  await until("the list gone", () => !list());

  // Stopped, the turn leaves its list as it stood, with nothing turning.
  tell(chat, "Keep a list");
  await until("the second list", () => stands() === "done,running,pending");
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await until("the turn stopped", () => !chat.querySelector(".activity"));
  expect(stands() === "done,running,pending" && !turning(), `once stopped the list stood as "${stands()}"${turning() ? ", turning" : ""}`);

  // Once the agent has answered, its list goes whichever step it last marked, and stays gone as the next turn starts. While a sub-agent works on, it stays.
  const task = (text: string, state: "done" | "running" | "pending") => ({ text, state });
  const job = { id: "helper", does: "agent" as const, title: "Look on" };
  pane.chat!.tell([
    { event: "item", id: "ask-again", row: "said", by: "you", text: "Once more" },
    { event: "item", id: "left", row: "tasks", tasks: [task("Read `notes.md`", "done"), task("Fix it", "running"), task("Report", "pending")] },
    { event: "facts", jobs: [job] },
    { event: "item", id: "answer", row: "said", by: "agent", text: "It is fixed." },
    { event: "turn", failed: false },
  ]);
  await until("the list of a turn a sub-agent works on for", () => stands() === "done,running,pending" && list()!.querySelector("code")?.textContent === "notes.md");
  pane.chat!.tell([{ event: "facts", jobs: [] }]);
  await until("the answered turn's list gone", () => !list());
  pane.chat!.tell([{ event: "item", id: "ask-on", row: "said", by: "you", text: "And then?" }]);
  await until("the next turn", () => chat.querySelector(".activity"));
  expect(!list(), "the list came back with the next turn");
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("a chat carried beside another pane keeps its place, and its diagram keeps its size", async () => {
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
  const svg = await until("the diagram", async () => {
    const found = pane.chat!.node.querySelector<SVGSVGElement>(".diagram svg");
    if (found) return found;
    // A reader goes up no faster than the page shows it: a chat fills in the replies near its view at each frame, and none the view has passed.
    scroll.scrollTop = Math.max(0, scroll.scrollTop - 600);
    await painted();
    return null;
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
});

test("a chat forks from a message, tells how full the context is, keeps the task list and background work on the composer, runs a shell block beside, takes notes from Changes and puts files back", async () => {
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
  // The agent has answered, so its list goes, though it never checked the last steps off.
  await until("the task list gone with its turn", () => !chat.querySelector(".todo"));

  // A line's number in Changes takes a note, and the notes go to the session's chat as one message.
  // The window's Changes is for the active pane, here the shell.
  pointer(shell.tab, "pointerdown", centre(shell.tab));
  pointer(document.body, "pointerup", centre(shell.tab));
  sideAdd("Changes");
  // Each file's comparison comes as the core answers for it, so the line is looked for in the note's own.
  const numbered = () => all(`${VIEW} .change-file[data-path$="/notes.md"] .cm-lineNumbers .cm-gutterElement`).find((line) => line.textContent === "2");
  await until("a line's number", numbered);
  // The comparison takes its lines' real heights a moment after it is made.
  await sleep(400);
  const number = numbered()!;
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
  // The note is no work of the agent's: the chat and its tab stay at rest.
  expect(one(".go", chat).title === "Send" && pane.status.now?.state !== "working", `with the files put back the composer read "${one(".go", chat).title}" and the tab "${pane.status.now?.state}"`);
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("the usage menu tells what fills a chat's context as its agent tells it anew: a row that unfolds to the window's parts and to the memory, skills, servers and agents loaded, each a list that unfolds and stays so, a memory file opening beside the chat", async () => {
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  const ring = one(".ring", chat);
  const context = () => document.querySelector<HTMLDetailsElement>(".usage-menu .context");
  // A row as it reads: what each of its parts says, in their order.
  const line = (row: Element) => [...row.children].map((part) => part.textContent).filter(Boolean).join(" ");
  // The agent tells it as it starts and after each turn, and the row follows while the menu is open: folded, over the window as one bar.
  tell(chat, "Wrap up");
  await until("the ring", () => !ring.hidden);
  ring.click();
  const said = () => (context() ? line(one(".said", context()!)) : "");
  await until(() => `the turn's context, which read "${said()}"`, () => said() === "Context 5K of 200K tokens 3%");
  expect(!context()!.open, "the context came unfolded");
  // The bar gives each part its share of the window, in its own tone, and leaves the rest free.
  const bar = all(".context-bar span", context()!).map((piece) => `${piece.style.flexGrow}${piece.style.background ? "" : " free"}`).join();
  expect(bar === "3800,1210,194990 free", `the bar was drawn as ${bar}`);
  // Unfolded, it names the parts, then each kind of thing the agent loaded as a folded list, with how many and how much.
  const held = (list: HTMLDetailsElement) => (list.open ? `: ${all(".row", list).map(line).join(", ")}` : "");
  const fills = () => [...all(".fills > .row", context()!).map(line), ...all<HTMLDetailsElement>(".loaded", context()!).map((list) => line(one("summary", list)) + held(list))].join("; ");
  one("summary", context()!).click();
  expect(context()!.open && fills() === "System prompt 3.8K; Messages 1.2K; Memory 1 420; Skills 1 60; MCP servers 1 550; Agents 1 40", `the context read "${fills()}"`);
  // A list unfolds to what it holds, and both stay unfolded when the menu opens again.
  one(".loaded summary", context()!).click();
  closeMenu();
  ring.click();
  const where = (await until("the memory file's row", () => context()?.querySelector(".loaded[open] .where"))).textContent;
  expect(context()!.open && fills() === `System prompt 3.8K; Messages 1.2K; Memory 1 420: CLAUDE.md ${where} 420; Skills 1 60; MCP servers 1 550; Agents 1 40`, `opened again, the context read "${fills()}"`);
  // A memory file opens beside the chat, in the menu's place.
  one(".loaded button.row", context()!).click();
  await until("the memory file", () => sideFrontName() === "CLAUDE.md" && one(VIEW).textContent!.includes("Keep answers short."));
  expect(!context(), "the usage menu stayed over the file");
});
