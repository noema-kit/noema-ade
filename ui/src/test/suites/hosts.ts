// Hosts reached over SSH: the list, the palette, Settings, a password, the monitor, and sessions and chats there.

import { panes, screenText, state } from "../../main";
import { $ } from "../../shared/dom";
import { before, expect, sleep, test, until } from "../harness";
import { all, asked, choose, clickDomain, count, hostNames, key, leaf, leaves, listed, newest, offered, one, runsWith, seed, sign, snapshot, tell, toast } from "../page";

before(seed);

test("a host of the ssh config shows in the list, and a click opens a shell on it in a tab", async () => {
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
});

test("⇧⌘K offers the hosts, and an address as typed", async () => {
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
});

test("Settings › Hosts tests a host, keeps one added in ADE, deletes it and takes that back, and hides one of the config's", async () => {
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
});

test("a host's password is kept in the Keychain, opens the host unasked, and is forgotten", async () => {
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
});

test("the monitor reads a host over ssh, and comes back to this machine", async () => {
  one('[data-host="lab"] [title="Monitor"]', $("host-list")).click();
  await until("the host's reading", () => $("monitor-where").value === "lab" && !$("monitor-body").classList.contains("waiting") && $("monitor-name").textContent, 20000);
  expect($("memory-figure").textContent !== "–" && all("#monitor-processes tbody tr").length > 5, "the host's reading was empty");
  expect($("monitor-panes-part").hidden, "the host's reading listed this machine's panes");
  $("monitor-where").value = "";
  $("monitor-where").dispatchEvent(new Event("change"));
  await until("this machine's reading", () => !$("monitor-body").classList.contains("waiting"), 20000);
  key("3", { ctrlKey: true, metaKey: true });
});

test("a session started on a host joins its domain, and opens there again", async () => {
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
});

test("a Claude Code session on a host runs there as a chat, and reads as one from its record there", async () => {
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
});
