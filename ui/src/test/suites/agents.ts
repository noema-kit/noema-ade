// Chats of every agent: one typed in a shell, Codex, Antigravity, an agent named in Settings, and which face a session opens with.

import { run as ask } from "../../app/snapshot";
import { panes, screenText, state, type TermPane, timing } from "../../main";
import { $ } from "../../shared/dom";
import { closeMenu } from "../../shared/menu";
import { shared } from "../../side/panel";
import { before, expect, sleep, test, until } from "../harness";
import { all, answer, answers, asked, clickDomain, files, key, leaf, leaves, loadedOf, newest, onDisk, one, row, runsWith, seed, sign, slow, snapshot, split, tell, terminal, titles, typeIn, usageOf } from "../page";

before(seed);

test("an agent typed in a shell makes its tab the session's, whose chat takes over, and ⌃C there or in the terminal gives the shell back", async () => {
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
});

test("a Codex session reads as a chat from its rollout and runs through Codex's app server: its asks name the command, a mode shows at once, and a turn stops", async () => {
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
  // It only ran a command in the repository, which is enough for the side panel to offer it, beside a chat whose own folder is none.
  sign("files").click();
  await until("its folder's list", () => $("files-pick").offsetParent !== null && shared.panel.context?.session?.agent === "codex");
  $("files-pick").click();
  await until("the repository it worked in", () => all(".side-menu .item .label").some((label) => label.textContent!.endsWith("/repo")));
  closeMenu();
  sign("sessions").click();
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
  // Codex tells how full the context is only with a turn: what it loaded shows before.
  let unsaid = "";
  await until(() => `what Codex loaded before a turn, which read "${unsaid}"`, async () => (unsaid = await loadedOf(chat)) === "Memory 1: AGENTS.md; MCP servers 1: ade; Agents 1: reviewer");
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
  // Codex tells what it loaded without the tokens each takes: the file of its instructions and the server that runs, not the one turned off. The agent a person wrote for it is read from its folder.
  const loaded = await loadedOf(chat);
  expect(loaded === unsaid, `Codex's context read "${loaded}"`);
  // A file among them opens beside the chat, by the name its agent calls it.
  one(".ring", chat).click();
  const role = await until("the agent's row", () => all<HTMLElement>(".usage-menu .loaded button.row").find((row) => row.textContent!.startsWith("reviewer")));
  expect(role.title.endsWith("/codex/agents/reviewer.toml"), `the agent's file was told as ${role.title}`);
  closeMenu();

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
});

test("where Settings says so, a session opens as a chat and a new one runs its agent with no terminal", async () => {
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
});

test("a new session that changes face before anything is said starts again there, and its chat takes the first message", async () => {
  key("n", { metaKey: true });
  await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
  all("#starter-agent button").find((choice) => choice.textContent === "Claude Code")!.click();
  one('#starter-face [aria-label="Start in a terminal"]').click();
  $("starter-name").value = "Face change";
  $("starter").requestSubmit();
  const pane = await until("its terminal", () => (newest()?.runs === "terminal" && newest()?.id !== null ? newest() : null));
  await until("its agent", () => screenText(pane).includes("fake agent"));
  const first = pane.key;
  // Its agent has stored nothing yet, so the chat starts the session again. The core forgets
  // the first as its terminal closes, and what is said before then waits for that.
  one('.faces [aria-label="Chat"]', pane.tools).click();
  const chat = await until("the chat", () => pane.node.querySelector<HTMLElement>(".chat:not([hidden])"));
  const closing = slow("pane", "close", 150);
  one(".handed .take", chat).click();
  const box = one("textarea", chat) as HTMLTextAreaElement;
  await until("the composer", () => !box.disabled && pane.id === null);
  tell(chat, "Add a word");
  await until(() => `its question, not ${JSON.stringify(one(".column", chat).lastElementChild?.textContent)}`, () => asked(chat));
  closing();
  expect(pane.runs === "chat" && pane.key !== first && !chat.querySelector(".notice.failed"), `the chat ran ${pane.key} after ${first}`);
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await until("the turn stopped", () => !asked(chat));
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("an Antigravity chat runs agy over ACP: a new agy takes the message one without models could not, it tells its options, asks by file and command, takes the ID agy chose, and once it ends its transcript tells the turn", async () => {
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
  // agy writes the turn to its transcript before it ends it, which closing the tab sooner would cut short.
  const reply = () => all(".reply", chat).at(-1)?.textContent ?? "";
  await until(() => `the turn's end, its reply "${reply()}", its ask "${asked(chat)?.textContent ?? ""}" and its button ${one(".go", chat).title}`, () => !asked(chat) && reply().endsWith("followed by alpha.") && one(".go", chat).title === "Send");
  const did = all(".sum .did", chat).at(-1)!.textContent;
  expect(did === "Thought · read notes.txt · edited notes.txt · ran 1 command", `the agent's work was told as "${did}"`);
  expect(all(".you", chat).map((said) => said.textContent).join() === "Append alpha", "what was sent did not show once");
  expect((await usageOf(chat, "Context")) === "1%", "the context was not told as 1% used");
  await until("Gemini's limit on the ring", () => one(".ring", chat).title.startsWith("Weekly · Gemini: 25%"));
  // agy tells the total alone, so what it loaded is read where it looks: the rule and the server of its settings, ADE's own server, and the skill among its commands.
  const loaded = await loadedOf(chat);
  expect(loaded === "Memory 1: brief.md; Skills 1: antigravity-guide; MCP servers 2: ade, docs", `Antigravity's context read "${loaded}"`);

  // Closed, its agent ends, and read again the chat is its transcript's.
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  one('[aria-label="Read as a chat"]', await until("its row", () => leaf("Agy chat"))).click();
  const read = await until("the chat read", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  await until("the transcript's turn", () => read.querySelector(".turn"));
  // Of a session it opens again agy tells how full the context is only with the next turn: what it loaded shows before, without a total.
  let before = "";
  await until(() => `what Antigravity loaded, opened again, which read "${before}"`, async () => (before = await loadedOf(read)) === loaded);
  one(".ring", read).click();
  const untold = (await until("the Context row", () => document.querySelector(".usage-menu .context .said"))).textContent;
  expect(untold === "ContextNo total yet", `with no total told, the row read "${untold}"`);
  closeMenu();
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
  // A new session tells its total and what it loaded before anything is said to it.
  key("n", { metaKey: true });
  await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
  [...$("starter-agent").children].find((option) => option.textContent === "Antigravity")!.click();
  $("starter").requestSubmit();
  const fresh = await until("the new chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  await until("what agy runs with", () => runsWith(fresh).includes("Gemini 4 Neon") && newest().modelless === false);
  let unsaid = "";
  await until(() => `what a new Antigravity session loaded, which read "${unsaid}"`, async () => (unsaid = await loadedOf(fresh)) === loaded);
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  one("#show-settings").click();
  one('#face-choice [data-value="terminal"]').click();
  $("close-settings").click();
});

test("an agent named in Settings runs as a chat over ACP: ADE keeps its session, takes the title the agent gives, and the agent replays the session when it opens again", async () => {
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
  // ADE had listed the session under an ID of its own by then. The lists follow at once, so its tab stays kept for the next run.
  await until("its row under that ID", () => state.snapshot.sessions.some((session) => session.id === "ses_named1"));
  let kept = "";
  const keeps = async () => (kept = (await snapshot()).panes.open.map((open) => open.kind === "session" && open.session.id).join()) === "ses_named1";
  await until(() => `its tab among those kept for the next run, which were ${kept || "none"}`, keeps, 2000);
  expect(pane.faces!.hidden && (one("textarea", chat) as HTMLTextAreaElement).placeholder === "Message Stand", "the chat offered a terminal, or did not name its agent");
  tell(chat, "Append alpha");
  for (const what of ["its edit", "its command"]) {
    await until(what, () => asked(chat));
    answer(chat, "Allow");
    await until("the ask answered", () => !asked(chat) || asked(chat)!.textContent!.startsWith("Allow Run"));
  }
  await until("the turn's end", () => !asked(chat) && all(".reply", chat).at(-1)?.textContent!.endsWith("followed by alpha."));
  await until("the title its agent gave", () => leaves().includes("Appending Text And Viewing File"));
  // ADE reads no plan of such an agent, so its ring tells how full its context is, and the ring's menu holds that alone.
  const ring = one(".ring", chat);
  await until(() => `its context on the ring, which said "${ring.title}"`, () => !ring.hidden && ring.title === "Context: 1%");
  ring.click();
  await until("the Context row", () => document.querySelector(".usage-menu .context"));
  expect(!document.querySelector(".usage-menu .quotas-head"), "the menu told of limits the agent has none of");
  closeMenu();
  // What such an agent loaded is read nowhere, which the row says.
  const loaded = await loadedOf(chat);
  expect(loaded === "This agent tells only the total.", `a named agent's context read "${loaded}"`);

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
});

test("Settings lists MCP servers, each a command or an address, turned off and on, and an agent that starts is handed those that are on", async () => {
  $("show-settings").click();
  one('#settings-nav [data-page="servers"]').click();
  const add = (name: string, run: string) => {
    $("server-new").click();
    $("server-name").value = name;
    $("server-run").value = run;
    $("server-save").click();
  };
  const listed = () => all("#servers-table li").map((row) => `${one("h4", row).textContent} ${one(".note", row).textContent}${row.classList.contains("out") ? " off" : ""}`).join();
  // A name that could not be part of a tool's name is refused, and the form stays for another.
  add("my docs", "docs-mcp --all");
  await until("the refusal", () => !$("toast").hidden && $("toast").firstChild!.textContent!.includes("letters, digits") && !$("server-form").hidden);
  $("server-name").value = "docs";
  $("server-save").click();
  await until("the server kept", () => listed() === "docs docs-mcp --all" && $("server-form").hidden);
  add("far", "https://example.com/mcp");
  await until("the second kept", () => all("#servers-table li").length === 2 && $("server-form").hidden);
  add("spare", "spare-mcp");
  await until("the third kept", () => all("#servers-table li").length === 3 && $("server-form").hidden);
  // Turned off, one stays listed and no agent is handed it.
  const hands = (name: string) => one(`#servers-table [aria-label="Hand ${name} to agents"]`);
  hands("spare").click();
  await until("one off", () => listed() === "docs docs-mcp --all,far https://example.com/mcp,spare spare-mcp off" && hands("spare").ariaChecked === "false");

  // An agent named in Settings is handed them as its session opens, beside ADE's own tools: one at an address only if it takes those.
  await ask("set_agents", { agents: [{ name: "Stand", command: '"$(dirname "$NOEMA_ADE_ANTIGRAVITY")/chat/agy" named' }] });
  $("close-settings").click();
  key("n", { metaKey: true });
  await until("the folder box", () => !$("starter").hidden && $("starter-folder").value);
  [...$("starter-agent").children].find((option) => option.textContent === "Stand")!.click();
  $("starter").requestSubmit();
  await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  const pane = newest();
  await until("the ID it chose", () => pane.key === "acp/ses_named1");
  const work = state.snapshot.sessions.find((session) => session.title === "Alpha")!.folder!;
  const opened = JSON.parse((await onDisk(`${work}/chat/opened-named.json`))!).params.mcpServers as { name: string; args: string[] }[];
  expect(opened.map((server) => server.name).join() === "ade,docs" && opened[1].args.join(" ") === "-c docs-mcp --all", `the agent was handed ${JSON.stringify(opened)}`);

  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  // The tab may know the ID before a snapshot lists the session.
  const title = await until("its row", () => leaves().find((title) => title === state.snapshot.sessions.find((session) => session.id === "ses_named1")?.title));
  one('[aria-label="Remove from this domain"]', leaf(title)).click();
  await until("the session gone", async () => !(await snapshot()).sessions.some((session) => session.agent === "acp"));
  $("show-settings").click();
  one('#settings-nav [data-page="servers"]').click();
  for (const left of [2, 1, 0]) {
    one('#servers-table [aria-label="Delete"]').click();
    await until("one server fewer", () => all("#servers-table li").length === left);
  }
  expect(!$("servers-none").hidden, "the page with no servers did not say what it lists");
  await ask("set_agents", { agents: [] });
  $("close-settings").click();
});
