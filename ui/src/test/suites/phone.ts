// A paired phone's page, shown here in a frame as wide as a phone beside the
// window it asks: the sessions by how they stand, a session followed as a chat
// while the window's chat runs it, and what is typed, answered and stopped
// there, which the window's own chat does.

import { panes, send, state } from "../../main";
import { selfName } from "../../phone/requests";
import { $ } from "../../shared/dom";
import type { Door } from "../../shared/types";
import { before, expect, test, until } from "../harness";
import { all, answer, asked, leaf, newest, one, onTop, seed, tell } from "../page";

before(seed);

/** The frame that holds the phone's page, and the page. */
let frame: HTMLIFrameElement;
let phone: Document;
/** The window's chat of the session the first case opens. */
let chat: HTMLElement;

const rows = () => all(".list .row:not(.domain)", phone);
/** The folder of the domain called `name` in the phone's list. */
const domain = (name: string) => all(".list .row.domain", phone).find((row) => one(".title", row).textContent === name)!;
const entry = (title: string) => rows().find((row) => one(".title", row).textContent === title);
/** The parts of the phone's list, each with the sessions under it. */
const parts = () => all(".list > *", phone).map((row) => (row.matches(".band") ? `[${row.textContent}]` : row.matches(".domain") ? `${one(".title", row).textContent}/${one(".count", row).textContent}` : one(".title", row).textContent)).join(" ");
/** The session the phone shows as a chat. */
const talking = () => phone.querySelector<HTMLElement>(".talk:not([hidden]) .chat");
/** A chat's rows by their kind, in order. */
const told = (chat: HTMLElement) => all(".column > * > *", chat).map((row) => row.className.split(" ")[0]).join();
const going = (chat: HTMLElement) => one(".go", chat).title;
const typed = (chat: HTMLElement) => (one("textarea", chat) as HTMLTextAreaElement).value;
/** Whether a chat's agent has answered the stand-in's turn to its end. */
const ended = (chat: HTMLElement) => !asked(chat) && all(".reply", chat).at(-1)?.textContent!.startsWith("I appended") && going(chat) === "Send";

test("a phone lists the sessions by how they stand and follows one as a chat: what its agent asks shows there and is answered there, by the window's own chat", async () => {
  one('[aria-label="Read as a chat"]', leaf("Alpha")).click();
  chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  const pane = newest();
  await until("its agent, started with no terminal", () => pane.runs === "chat" && pane.id !== null && !(one("textarea", chat) as HTMLTextAreaElement).disabled);

  // The frame takes no pointer, so nothing of the window under it is covered for the cases' own clicks.
  frame = document.body.appendChild(Object.assign(document.createElement("iframe"), { src: "/phone.html" }));
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "390px", height: "720px", border: "0", zIndex: "99", pointerEvents: "none" });
  localStorage.removeItem("noema-deck-phone-open");
  phone = await until("the phone's page, with the domains", () => (frame.contentDocument?.querySelectorAll(".list .row.domain").length === 2 ? frame.contentDocument : null));
  // An agent that has just started counts as at work for a moment. Then none calls for the person, and the list is the domains under no other, each a folder that counts the sessions on it and under it, then the sessions on none.
  await until(() => `the domains alone, not "${parts()}"`, () => parts().startsWith("[Domains]"));
  const loose = parts().split("[On no domain] ")[1]?.split(" ").sort().join();
  expect(parts().startsWith("[Domains] AI/2 System/2 [On no domain]") && loose === "Delta,Epsilon,Gamma" && !entry("Alpha"), `the phone listed "${parts()}"`);
  // A domain unfolds to its subdomains, and one of those to its own subdomains and sessions, each a step further in, as the window nests them.
  const depth = (row: HTMLElement) => row.style.getPropertyValue("--depth");
  const id = (name: string) => state.snapshot.domains.find((kept) => kept.name === name)!.id;
  domain("System").click();
  await until(() => `Memory under System, not "${parts()}"`, () => parts().startsWith("[Domains] AI/2 System/2 Memory/2 [On no domain]") && depth(domain("Memory")) === "1");
  domain("Memory").click();
  await until(() => `Memory's subdomain and sessions, not "${parts()}"`, () => parts().startsWith("[Domains] AI/2 System/2 Memory/2 CXL/1 Alpha Beta [On no domain]"));
  expect(depth(domain("CXL")) === "2" && depth(entry("Alpha")!) === "2" && depth(domain("System")) === "0", "what a domain holds was not set a step in under it");
  // A domain under two others is listed under both, and unfolds under each by itself. What is unfolded is kept by its path.
  domain("AI").click();
  await until(() => `Memory under AI too, folded, not "${parts()}"`, () => parts().startsWith("[Domains] AI/2 Memory/2 System/2 Memory/2 CXL/1 Alpha Beta"));
  domain("AI").click();
  await until("AI folded again", () => parts().startsWith("[Domains] AI/2 System/2 Memory/2 CXL/1 Alpha Beta"));
  expect(localStorage.getItem("noema-deck-phone-open") === JSON.stringify([`${id("System")}`, `${id("System")}/${id("Memory")}`]), `the phone kept "${localStorage.getItem("noema-deck-phone-open")}" unfolded`);
  expect(one(".more", entry("Alpha")!).textContent!.startsWith("Claude Code · "), `Alpha's second line read "${one(".more", entry("Alpha")!).textContent}"`);

  // A session opens as the window's chat does, from its record.
  entry("Alpha")!.click();
  const talk = await until("the session as a chat on the phone", talking);
  await until(() => `the record's turn on the phone, not "${told(talk)}"`, () => told(talk) === "you,work,reply,changed,turn");
  expect(one(".talk .bar h1", phone).textContent === "Alpha" && phone.querySelector<HTMLElement>(".sessions")!.hidden, "the chat's bar did not name the session over the list");
  await until("the composer, once the window's chat is known to run it", () => !(one("textarea", talk) as HTMLTextAreaElement).disabled);

  // What the agent asks in a turn the window started shows on the phone too, and marks the session there.
  tell(chat, "Add a word to the notes");
  await until("its question in the window", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
  await until("its question on the phone", () => asked(talk)?.textContent!.startsWith("Which word should I add to notes.txt?"));
  await until(() => `Alpha under Needs you, not "${parts()}"`, () => parts().startsWith("[Needs you] Alpha"));
  await until("the bar's dot to say it waits", () => phone.querySelector(".talk .bar .dot.blocked"));
  expect(all(".you", talk).length === all(".you", chat).length, "the phone did not show what was typed in the window");

  // Answered in the window, the question goes from the phone too, which then shows what the agent asks next.
  answer(chat, "alpha");
  await until("its request in the window", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
  await until(() => `its request on the phone, not "${asked(talk)?.textContent}"`, () => asked(talk)?.textContent!.startsWith("Allow Edit · notes.txt?"));
  // Answered on the phone, the window's chat answers its agent, so its own card goes too.
  answer(talk, "Allow");
  await until("the turn's end in the window", () => ended(chat));
  await until("the turn's end on the phone", () => ended(talk));
  const pair = all(".asked .pair", talk).at(-1);
  expect(pair?.querySelector(".answer")?.textContent === "alpha", `the phone read the answered question as "${pair?.textContent}"`);
  // Done before the person's eyes in the window, it calls for nobody: the list follows the window's own dot.
  await until(() => `the domains alone again, not "${parts()}"`, () => parts().startsWith("[Domains]"));
});

test("what is typed on a phone goes through the window's chat, which holds it while the agent works and gives it back when the phone stops the turn", async () => {
  const talk = talking()!;
  const stands = (chat: HTMLElement) => all(".todo .task", chat).map((task) => task.className.replace("task ", "")).join();
  const last = (chat: HTMLElement) => one(".bubble", all(".you", chat).at(-1)!).textContent;
  tell(talk, "Keep a list");
  await until("the agent's list in the window", () => stands(chat) === "done,running,pending");
  await until("the agent's list on the phone", () => stands(talk) === "done,running,pending");
  expect(last(chat) === "Keep a list" && last(talk) === "Keep a list", `what the phone sent read "${last(chat)}" in the window and "${last(talk)}" on the phone`);

  // Typed while the agent works, it waits in the window's chat, where a locked phone cannot lose it, and shows faint on the phone.
  const waiting = () => all(".queued .text", chat).map((row) => row.textContent).join();
  tell(talk, "And then this");
  await until(() => `it waiting in the window, not "${waiting()}"`, () => waiting() === "And then this");
  expect(!talk.querySelector(".queued") && all(".you.sent", talk).some((row) => one(".bubble", row).textContent === "And then this"), "the phone did not show what waits as sent on");
  expect(going(talk) === "Stop", "the phone could not stop an agent at work");

  // Stop on the phone stops the turn in the window, which gives back what waited.
  one(".go", talk).click();
  await until("the turn stopped in the window", () => going(chat) === "Send" && !chat.querySelector(".activity"));
  await until("the turn stopped on the phone", () => going(talk) === "Send");
  expect(!waiting() && typed(chat) === "And then this", `stopping left "${waiting()}" waiting and "${typed(chat)}" typed in the window`);
});

test("a session no tab holds opens in the window behind what shows, once a phone tells it something", async () => {
  one(".talk .back", phone).click();
  await until("the list again", () => !phone.querySelector<HTMLElement>(".sessions")!.hidden && !talking());
  const [open, front] = [panes.length, onTop()];
  entry("Beta")!.click();
  const talk = await until("Beta as a chat on the phone", talking);
  // Its record holds no turn the chat reads, so the chat says whom it speaks to.
  await until("its chat, read from its record", () => told(talk));
  expect(panes.length === open, "reading a session on the phone opened a tab in the window");

  tell(talk, "Add a word");
  await until("its tab in the window", () => panes.length === open + 1);
  await until("its agent's question on the phone", () => asked(talk)?.textContent!.startsWith("Which word should I add to notes.txt?"));
  expect(onTop() === front, "the tab a phone opened came in front of what the person looked at");

  // Its turn runs to its end behind, all from the phone, and the list then says it finished out of sight.
  answer(talk, "alpha");
  await until("its request on the phone", () => asked(talk)?.textContent!.startsWith("Allow Edit · notes.txt?"));
  answer(talk, "Allow");
  await until("the turn's end on the phone", () => ended(talk));
  one(".talk .back", phone).click();
  await until(() => `Beta under Finished, not "${parts()}"`, () => parts().startsWith("[Finished] Beta"));
});

test("Settings opens the door where it is told and shows a code that pairs a phone once, and a phone paired is listed until it is removed", async () => {
  const page = one('section[data-page="phone"]', $("settings"));
  const listen = $("phone-listen");
  const door = () => send<Door>("door", { command: "get" });
  const noted = () => $("phone-offer-note").textContent;
  $("show-settings").click();
  one('#settings-nav [data-page="phone"]').click();
  await until("the page, with the door shut", () => !page.hidden && one('[data-value="off"]', $("phone-on")).classList.contains("on") && listen.options.length);
  expect($("phone-offer").disabled && noted() === "Turn phone access on first.", `with the door shut the page offered a code: "${noted()}"`);
  expect([...listen.options].at(-1)!.textContent === "Behind a proxy" && $("phone-proxy").hidden === (listen.value !== "127.0.0.1"), "the page did not offer a proxy in front after this Mac's own addresses");

  // Behind a proxy the door wants the link it serves, and keeps nothing until it has it.
  listen.value = "127.0.0.1";
  listen.dispatchEvent(new Event("change"));
  await until("the link asked for", () => !$("phone-proxy").hidden);
  expect((await door()).listen !== "127.0.0.1", "a proxy was kept before its link was given");
  $("phone-link").value = "mac.example";
  $("phone-link").dispatchEvent(new Event("change"));
  await until(() => `a link that is no address refused, not "${$("phone-trouble").textContent}"`, () => $("phone-trouble").textContent === "A link starts with https:// and names a host");
  $("phone-link").value = "https://mac.example";
  $("phone-link").dispatchEvent(new Event("change"));
  await until("the proxy kept", async () => (await door()).link === "https://mac.example" && $("phone-trouble").hidden);
  one('[data-value="on"]', $("phone-on")).click();
  await until("the door open, behind the proxy", async () => one('[data-value="on"]', $("phone-on")).classList.contains("on") && (await door()).on && listen.value === "127.0.0.1" && $("phone-link").value === "https://mac.example");
  expect(!$("phone-offer").disabled && !noted()!.startsWith("Turn"), "an open door offered no code");

  // The code is a picture of a link that names the address phones are given.
  $("phone-offer").click();
  await until("the code as a picture", () => !$("phone-code").hidden && $("phone-code").querySelector("svg path"));
  const offered = (await door()).offer!;
  const code = /^https:\/\/mac\.example\/#pair=([0-9a-f]{32})$/.exec(offered.link)?.[1];
  expect(code && $("phone-offer").textContent === "New code", `the code's link read "${offered.link}"`);

  // A phone that opens the link is paired, and the code is then good no more.
  localStorage.removeItem("noema-deck-phone");
  frame.src = `/phone.html?paired#pair=${code}`;
  await until("the phone, paired", () => localStorage.getItem("noema-deck-phone")?.length === 64);
  phone = await until("the sessions on the paired phone", () => (frame.contentDocument?.querySelector(".list .row") ? frame.contentDocument : null));
  expect(!frame.contentWindow!.location.hash, "the code stayed in the phone's address");
  const again = await send("phone", { command: "pair", args: { code, name: "Another" } }).catch((error: Error) => error.message);
  expect(String(again).startsWith("That code is no longer good"), `the code paired a second phone: ${JSON.stringify(again)}`);

  // The page lists it, without its code, and removes it.
  one('#settings-nav [data-page="general"]').click();
  one('#settings-nav [data-page="phone"]').click();
  const devices = () => all<HTMLInputElement>("#phone-devices .host .name").map((name) => name.value).join();
  await until(() => `the phone listed, not "${devices()}"`, () => devices() === selfName(navigator.userAgent) && $("phone-code").hidden);
  expect(one("#phone-devices .note").textContent!.startsWith("Paired "), `the phone was told as "${one("#phone-devices .note").textContent}"`);

  // A phone names itself by what it is and its browser, and the person names it anew.
  const android = (model: string, rest: string) => `Mozilla/5.0 (Linux; Android 14; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) ${rest}`;
  const named = [selfName(android("K", "Chrome/131.0.0.0 Mobile Safari/537.36")), selfName(android("23127PN0CC Build/UKQ1.230804.001", "Version/4.0 Chrome/122.0 Mobile Safari/537.36 XiaoMi/MiuiBrowser/18.2")), selfName("Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"), selfName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15", true)].join();
  expect(named === "Android · Chrome,23127PN0CC · Mi Browser,iPad · Safari,iPad · Safari", `devices named themselves "${named}"`);
  one<HTMLInputElement>("#phone-devices .name").value = "  Xiaomi 14  ";
  one("#phone-devices .name").dispatchEvent(new Event("change"));
  await until("the phone named anew", async () => (await door()).devices[0].name === "Xiaomi 14" && devices() === "Xiaomi 14");

  // Paired again by a new code, it keeps its row and that name, and passes by a new token alone.
  const was = localStorage.getItem("noema-deck-phone");
  $("phone-offer").click();
  const next = await until("a new code", async () => /#pair=([0-9a-f]{32})$/.exec((await door()).offer?.link ?? "")?.[1]);
  frame.src = `/phone.html?again#pair=${next}`;
  await until("the phone, paired again", () => localStorage.getItem("noema-deck-phone") !== was);
  const earlier = phone;
  phone = await until("the sessions on the phone paired again", () => (frame.contentDocument !== earlier && frame.contentDocument?.querySelector(".list .row") ? frame.contentDocument : null));
  await until(() => `one phone listed still, not "${devices()}"`, async () => (await door()).devices.length === 1 && devices() === "Xiaomi 14");
  one("#phone-devices .actions button").click();
  await until("the phone removed", async () => !devices() && !(await door()).devices.length);
  $("close-settings").click();
});

test("a phone starts a session on a domain, in a folder, told what to do or nothing yet, and turns to it as a chat", async () => {
  one(".sessions .add", phone).click();
  const form = await until("New session", () => phone.querySelector<HTMLElement>(".starting:not([hidden]) .form"));
  const [agents, on, folder, told] = [all(".segmented button", form), one("select", form) as HTMLSelectElement, one("input", form) as HTMLInputElement, one("textarea", form) as HTMLTextAreaElement];
  expect(agents.map((agent) => agent.textContent).join() === "Claude Code,Codex,Antigravity" && agents[0].classList.contains("on"), "New session did not offer the three agents, the first chosen");
  // The domains are offered as they nest, each once and a step in under the first it lies under.
  const offered = [...on.options].map((option) => option.textContent!.replaceAll("\u00a0\u00a0", ">")).join();
  expect(offered === "AI,>Memory,>>CXL,System" && folder.value, `New session offered the domains "${offered}" and the folder "${folder.value}"`);
  // Nothing starts without a folder to work in.
  const [open, front, where] = [panes.length, onTop(), folder.value];
  folder.value = "";
  one(".begin", form).click();
  await until("word of what is missing", () => one(".word", phone).textContent === "Name a folder on the Mac" && panes.length === open);
  folder.value = where;

  on.value = String(state.snapshot.domains.find((kept) => kept.name === "CXL")!.id);
  told.value = "Add a word to the notes";
  one(".begin", form).click();
  const talk = await until("the new session as a chat on the phone", talking);
  await until("its agent's question on the phone", () => asked(talk)?.textContent!.startsWith("Which word should I add to notes.txt?"));
  expect(panes.length === open + 1 && onTop() === front, "the session a phone started took the front of the window");
  await until("the session on its domain", () => state.snapshot.domains.find((kept) => kept.name === "CXL")!.sessions.length === 2);

  // One started with nothing to do yet waits, and takes what is typed in its chat. The tabs
  // but one go before it: this page's browser holds few requests open at once, and each chat holds one.
  for (const pane of panes.slice(1)) one(".close", pane.tab).click();
  await until("every tab but the first closed", () => panes.length === 1);
  one(".talk .back", phone).click();
  await until("the list again", () => !one(".sessions", phone).hidden);
  one(".sessions .add", phone).click();
  await until("New session again, with nothing typed", () => phone.querySelector(".starting:not([hidden]) .form") && !told.value);
  one(".begin", form).click();
  const idle = await until("the session with nothing told as a chat on the phone", () => (panes.length === 2 ? talking() : null));
  await until("its composer, with nothing said", () => !(one("textarea", idle) as HTMLTextAreaElement).disabled && !all(".you", idle).length && !asked(idle));
  tell(idle, "Add a word to the notes");
  await until("its agent's question once something is typed", () => asked(idle)?.textContent!.startsWith("Which word should I add to notes.txt?"));
  expect(onTop() === front, "the session a phone started with nothing to do took the front of the window");
});
