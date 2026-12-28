// What a pane's program asks of ADE: the pages it serves, and `noema-ade` in a pane.

import { serverIn, showPane } from "../../app/panes";
import { run as ask } from "../../app/snapshot";
import { panes, screenText, state, type TermPane } from "../../main";
import { $ } from "../../shared/dom";
import { before, expect, test, until } from "../harness";
import { all, inView, key, newest, newShell, one, openChat, seed, side, sideAdd, sideClear, sideEditor, sideFront, sideFrontName, sideNames, snapshot, titles, typeIn, VIEW } from "../page";

before(seed);

/** What has Python serve its folder on `port`. Its own `http.server` first looks up this machine's name, which can take longer than a case waits. */
const serving = (port: number) => JSON.stringify(["-c", 'import http.server as h, socketserver as s, sys; s.TCPServer.allow_reuse_address = True; d = s.TCPServer((sys.argv[1], int(sys.argv[2])), h.SimpleHTTPRequestHandler); print("port", sys.argv[2], flush=True); d.serve_forever()', "127.0.0.1", String(port)]);

test("Web shows the pages a pane serves: the port a program it started listens on, in a frame beside it", async () => {
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const pane = newest();
  await until("the shell's prompt", () => screenText(0).includes("$"));
  // A server its folder's launch file names, as Claude's desktop app reads one, comments and all.
  const site = 20000 + Math.floor(Math.random() * 20000);
  const launch = `{ /* the site */ "configurations": [{ "name": "site", "runtimeExecutable": "python3", "runtimeArgs": ${serving(site)}, "port": ${site} }] }`;
  typeIn(pane.term.textarea!, `mkdir -p .claude && printf '%s' '${launch}' > .claude/launch.json\r`);
  typeIn(pane.term.textarea!, `python3 -c 'import http.server as h, socketserver as s; d=s.TCPServer(("127.0.0.1", 0), h.SimpleHTTPRequestHandler); print("serving", d.server_address[1], flush=True); d.serve_forever()'\r`);
  const port = (await until("the server's port", () => /serving (\d+)/.exec(screenText(0))))[1];
  sideAdd("Browser");
  const frame = inView<HTMLIFrameElement>("iframe");
  await until("its page", () => frame.src === `http://localhost:${port}/`);
  expect(!inView(".web-stage").hidden && inView<HTMLInputElement>(".web-form input").value === `localhost:${port}`, `Web showed ${inView<HTMLInputElement>(".web-form input").value}`);
  // The Servers menu lists the launch file's servers, each to run, then the other ports the pane serves, the one shown checked.
  const listed = async () => {
    inView("[aria-label=Servers]").click();
    const box = await until("the Servers menu", () => document.querySelector<HTMLElement>(".side-menu"));
    return { box, rows: all(".item", box).map((item) => `${one(".label", item).textContent}${item.getAttribute("aria-checked") === "true" ? "✓" : ""}${item.querySelector(".state.on") ? "■" : ""}`).join() };
  };
  const away = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  let menu = await listed();
  expect(menu.rows === `site,localhost:${port}✓,Edit launch.json`, `the Servers menu read ${menu.rows}`);
  away();
  // Another address on this Mac shows there too, as typed, and Back and Forward walk the pages shown.
  inView<HTMLInputElement>(".web-form input").value = `127.0.0.1:${port}/README`;
  inView<HTMLFormElement>(".web-form").requestSubmit();
  await until("the address typed", () => frame.src === `http://127.0.0.1:${port}/README`);
  inView<HTMLButtonElement>("[aria-label=Back]").click();
  await until("the page before", () => frame.src === `http://localhost:${port}/` && !inView<HTMLButtonElement>("[aria-label=Forward]").disabled);
  inView<HTMLButtonElement>("[aria-label=Forward]").click();
  await until("the page after", () => frame.src === `http://127.0.0.1:${port}/README` && inView<HTMLButtonElement>("[aria-label=Forward]").disabled);
  // The start page lists the pages shown lately, newest first, and one opens at a click.
  inView<HTMLButtonElement>("[aria-label='Start page']").click();
  await until("the start page", () => !frame.hasAttribute("src") && !inView(".web-empty").hidden && inView(".web-stage").hidden);
  // A list longer than the panel scrolls under the address bar, not up behind it.
  const start = inView(".web-empty");
  const filler = document.createElement("div");
  filler.style.height = "3000px";
  start.append(filler);
  expect(one("svg", start).getBoundingClientRect().top >= inView(".section-head").getBoundingClientRect().bottom && start.scrollHeight > start.clientHeight, "a long start page ran up behind the address bar");
  filler.remove();
  const lately = all(".presets:first-of-type .name", inView(".web-empty")).map((name) => name.textContent);
  expect(lately[0] === `127.0.0.1:${port}/README` && lately[1] === `localhost:${port}`, `Recent read ${lately.join()}`);
  one(".preset", inView(".web-empty")).click();
  await until("the page again", () => frame.src === `http://127.0.0.1:${port}/README`);
  // A viewport draws the page at a phone's size, scaled to the panel.
  inView("[aria-label=More]").click();
  all(".side-menu .item").find((item) => item.textContent?.includes("Phone"))!.click();
  expect(inView(".web-stage").classList.contains("sized") && frame.style.width === "390px", "the page was not drawn at a phone's size");
  inView("[aria-label=More]").click();
  all(".side-menu .item").find((item) => item.textContent?.includes("Responsive"))!.click();
  // The server named runs from the menu in a shell of its own in the background, and its page shows once it is served.
  await until("the menu gone", () => !document.querySelector(".side-menu"));
  menu = await listed();
  all(".item", menu.box).find((item) => one(".label", item).textContent === "site")!.click();
  await until("the server's page", () => frame.src === `http://localhost:${site}/`, 20000);
  const server = panes.find((open) => open.name === "site");
  expect(Boolean(server?.away && !server.tab.isConnected && state.active === pane), "the server's shell took a tab or the keys");
  expect(!titles("open-list").includes("site"), "the open list held the server's shell");
  menu = await listed();
  expect(menu.rows === `site✓■,localhost:${port},Stop all servers,Edit launch.json`, `the Servers menu read ${menu.rows} with the server running`);
  away();
  // Its logs are its shell, which takes a tab.
  await until("the menu gone", () => !document.querySelector(".side-menu"));
  inView("[aria-label=More]").click();
  all(".side-menu .item").find((item) => item.textContent?.includes("Server logs"))!.click();
  await until("the server's tab", () => server!.tab.isConnected && titles("open-list").includes("site"));
  one(".close", server!.tab).click();
  sideClear();
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("`noema-ade` in a pane prints a page of its guide, finds the session that said a phrase, and waits on a session's agent only where a pane runs it", async () => {
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const pane = newest();
  const said = () => screenText(pane);
  const flat = () => said().replaceAll("\n", "");
  await until("the shell's prompt", () => said().includes("$"));
  const titled = (title: string) => state.snapshot.sessions.find((session) => session.title === title)!;
  typeIn(pane.term.textarea!, `noema-ade guide panes | head -1; noema-ade guide rockets; noema-ade session search "REPLAYED once"; noema-ade session wait ${titled("Beta").id}; echo "awaited $?"\r`);
  await until("their answers", () => /awaited \d/.test(said()));
  expect(said().includes("# Panes: shells and terminals"), `the guide's page read:\n${said()}`);
  expect(flat().includes("The guide has no page `rockets`; it has preview, panes, sessions, workers, visual, organize"), `a page that is not there said:\n${said()}`);
  expect(flat().includes("It is [replayed once] per mount.") && said().includes(titled("Beta").id) && !said().includes(titled("Alpha").id), `the search said:\n${said()}`);
  expect(flat().includes("That session is open in no pane of ADE's window") && said().includes("awaited 1"), `a wait on a session no pane runs said:\n${said()}`);
  // One a pane runs is waited on until its agent rests, and answered with what it said last.
  const chat = await openChat(titled("Alpha"));
  await until("its agent", () => chat.runs === "chat" && chat.id !== null);
  typeIn(pane.term.textarea!, `clear; noema-ade session wait ${titled("Alpha").id} --timeout 30; echo "rested $?"\r`);
  await until("the wait's answer", () => /rested \d/.test(said()), 40000);
  expect(flat().includes(`${chat.keeper} · Alpha: `) && said().includes("Two, changed") && said().includes("rested 0"), `a wait on a session at rest said:\n${said()}`);
  // While its agent works the wait goes on, and one that ran out fails.
  chat.status.take("state=working");
  typeIn(pane.term.textarea!, `clear; noema-ade session wait ${titled("Alpha").id} --timeout 1; echo "worked $?"\r`);
  await until("the wait that ran out", () => /worked \d/.test(said()));
  expect(flat().includes("Alpha: Still at work after 1 s.") && said().includes("worked 1"), `a wait on a session at work said:\n${said()}`);
  chat.status.take("state=done");
  one(".close", chat.tab).click();
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("`noema-ade` in a pane opens a shell behind the pane in front and types into it, tells a session's chat, and starts a session on a task of its own", async () => {
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const pane = newest();
  const said = () => screenText(pane);
  const flat = () => said().replaceAll("\n", "");
  await until("the shell's prompt", () => said().includes("$"));
  const titled = (title: string) => state.snapshot.sessions.find((session) => session.title === title)!;
  // The shell it opens takes a tab, and the person's pane stays in front.
  typeIn(pane.term.textarea!, `noema-ade pane open --name helper; echo "opened $?"\r`);
  await until("the shell opened", () => /opened \d/.test(said()));
  const helper = panes.find((open) => open.name === "helper") as TermPane;
  expect(helper?.shell && flat().includes(`Opened the shell ${helper.keeper}`) && said().includes("opened 0"), `opening a shell said:\n${said()}`);
  expect(state.active === pane && !pane.node.hidden && helper.node.hidden, "the shell an agent opened took the front");
  typeIn(pane.term.textarea!, `noema-ade pane send ${helper.keeper} "echo from-$((40 + 2))"\r`);
  await until("the line typed there", () => screenText(helper).includes("from-42"));

  // A session open as a chat takes what it is told as the person's own words; one no pane runs takes nothing.
  typeIn(pane.term.textarea!, `clear; noema-ade session send ${titled("Beta").id} "Hello"; echo "refused $?"\r`);
  await until("the refusal", () => /refused \d/.test(said()));
  expect(flat().includes("That session is open in no pane of ADE's window") && said().includes("refused 1"), `telling a session no pane runs said:\n${said()}`);
  const chat = await openChat(titled("Alpha"));
  await until("its agent", () => chat.runs === "chat" && chat.id !== null);
  const sent = () => all(".you", chat.chat!.node).map((you) => you.textContent);
  typeIn(pane.term.textarea!, `clear; noema-ade session send ${titled("Alpha").id} "Think it over"; echo "told $?"\r`);
  await until("the telling's answer", () => /told \d/.test(said()));
  expect(flat().includes(`${chat.keeper} · Alpha: told.`) && said().includes("told 0"), `telling a session said:\n${said()}`);
  await until("the words in its chat", () => sent().includes("Think it over"));
  await until("its answer", () => all(".reply", chat.chat!.node).at(-1)?.textContent === "Thought it over.");

  // A session it starts runs as a chat in a tab behind, told its task.
  showPane(pane);
  const before = panes.length;
  typeIn(pane.term.textarea!, `clear; noema-ade session start --agent claude --name Worker "Think it over"; echo "started $?"\r`);
  await until("the start's answer", () => /started \d/.test(said()), 20000);
  const worker = panes.at(-1) as TermPane;
  expect(panes.length === before + 1 && worker.runs === "chat" && flat().includes(`as the session ${worker.key!.split("/")[1]}`) && said().includes("started 0"), `starting a session said:\n${said()}`);
  expect(state.active === pane, "the session an agent started took the front");
  await until("its task in its chat", () => all(".you", worker.chat!.node).some((you) => you.textContent === "Think it over"));
  await until("its answer", () => all(".reply", worker.chat!.node).at(-1)?.textContent === "Thought it over.");
  for (const open of [worker, chat, helper, pane]) one(".close", open.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("`noema-ade session start` starts a session of any agent, one named in Settings among them, and tells the ID the agent chose, by which it is waited on and read", async () => {
  await ask("set_agents", { agents: [{ name: "Stand", command: '"$(dirname "$NOEMA_ADE_ANTIGRAVITY")/chat/agy" named' }] });
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const pane = newest();
  const said = () => screenText(pane);
  const flat = () => said().replaceAll("\n", "");
  await until("the shell's prompt", () => said().includes("$"));
  typeIn(pane.term.textarea!, `noema-ade session start --agent rockets Hello; echo "refused $?"\r`);
  await until("the refusal", () => /refused \d/.test(said()));
  expect(flat().includes("No agent `rockets`; there are claude, codex, antigravity, Stand") && said().includes("refused 1"), `an agent that is not there said:\n${said()}`);
  for (const [agent, called] of [["codex", "Codex"], ["antigravity", "Antigravity"], ["Stand", "Stand"]]) {
    showPane(pane);
    typeIn(pane.term.textarea!, `clear; noema-ade session start --agent ${agent} "Hello"; echo "started $?"\r`);
    await until(`the start of ${called}`, () => /started \d/.test(said()), 20000);
    const worker = panes.at(-1) as TermPane;
    const [, id] = /as the session (\S+?)\. It runs/.exec(flat()) ?? [];
    expect(flat().includes(`Started ${called} in `) && said().includes("started 0"), `starting ${called} said:\n${said()}`);
    // Codex's stand-in answers a turn it kept, with the words that began it.
    await until("its task in its chat", () => all(".you", worker.chat!.node).length > 0);
    expect(id && worker.key === `${worker.agent}/${id}`, `${called} runs as ${worker.key}, and was told as ${id}`);
    typeIn(pane.term.textarea!, `clear; noema-ade session wait ${id} --timeout 20; echo "waited $?"\r`);
    await until("the wait's answer", () => /waited \d/.test(said()), 30000);
    expect(flat().includes(`${worker.keeper} · `) && said().includes("waited 0"), `waiting on ${called} said:\n${said()}`);
    // ADE can read no record of an agent named in Settings, so its open chat tells what was said.
    if (called === "Stand") {
      typeIn(pane.term.textarea!, `clear; noema-ade session read ${id}; noema-ade pane list; echo "read $?"\r`);
      await until("the session's words", () => /read \d/.test(said()));
      expect(flat().includes(`Stand ${id} · `) && said().includes("You: Hello") && flat().includes("Stand chat"), `reading ${called} said:\n${said()}`);
    }
    one(".close", worker.tab).click();
  }
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  await ask("set_agents", { agents: [] });
});

test("`noema-ade` in a pane shows a file in the pane's own panel, marks what it opens while the person is away but drops the page of a server stopped meanwhile, leaves another pane's panel alone, and runs, reads and stops a server, and refuses a pane that is gone", async () => {
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const pane = newest();
  const term = pane.term;
  const said = () => screenText(pane);
  await until("the shell's prompt", () => said().includes("$"));
  // The fixture repository, beside the store the pane's own `noema-ade` reaches ADE through.
  const site = 20000 + Math.floor(Math.random() * 20000);
  const launch = `{ "configurations": [{ "name": "docs", "runtimeExecutable": "python3", "runtimeArgs": ${serving(site)}, "port": ${site} }] }`;
  typeIn(term.textarea!, `cd "$(dirname "$NOEMA_ADE_STORE")/repo" && mkdir -p .claude && printf '%s' '${launch}' > .claude/launch.json && noema-ade context\r`);
  await until("the pane's context", () => said().includes(`${pane.keeper} · shell`) && said().includes("docs (:"));
  expect(said().includes("The person is looking at this pane."), `context said:\n${said()}`);

  // A call from a pane that is gone does nothing, an unmet wait fails, and the guide prints the skill.
  typeIn(term.textarea!, `clear; NOEMA_ADE_PANE=gone noema-ade context; noema-ade pane wait ${pane.keeper} --text "$(echo ab)cd" --timeout 1; echo "waited $?"; noema-ade guide | head -2\r`);
  await until("their answers", () => said().includes("waited ") && said().includes("name: noema-ade"));
  expect(said().replaceAll("\n", "").includes("Your pane gone isn't open in ADE's window, so nothing was done"), `a gone pane's call said:\n${said()}`);
  expect(said().includes("waited 1"), `an unmet wait said:\n${said()}`);

  typeIn(term.textarea!, "noema-ade show README.md:3\r");
  await until("the file at its line", () => document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).number === 3);
  await until("its answer", () => said().includes("Shown in the side panel."));
  sideClear();

  // Asked while the person is on the map, it opens in the pane's panel all the same, marked until they look; a page opened so of a server stopped since is dropped.
  const flat = () => said().replaceAll("\n", "");
  key("3", { ctrlKey: true, metaKey: true });
  await until("the map", () => state.view === "map");
  typeIn(term.textarea!, "noema-ade show notes.md && noema-ade preview start docs && noema-ade preview stop docs\r");
  await until("its answers", () => flat().includes("Opened in this pane's side panel, marked for when the person comes to this pane.") && said().includes("Stopped docs."), 30000);
  expect(flat().includes(`docs serves http://localhost:${site}/, opened in this pane's side panel for when the person comes to it.`), `the page opened out of sight was told as:\n${said()}`);
  expect($("side").hidden, "the panel opened while the person was on the map");
  key("1", { ctrlKey: true, metaKey: true });
  // The hidden panel's toggle says something waits there, and looking at it takes the mark away.
  await until("the toggle's mark", () => one(".side-toggle").classList.contains("unseen"));
  side();
  await until("the file opened meanwhile", () => sideNames() === "notes.md" && !sideFront()!.classList.contains("unseen") && !one(".side-toggle").classList.contains("unseen"));

  // What one pane's agent opens while another pane has the keys goes to its own panel, and the panel on screen stays the other's.
  newShell();
  const other = await until("another shell", () => (newest() !== pane && newest().id != null ? newest() : null));
  await until("the other pane's empty panel", () => state.active === other && sideNames() === "");
  typeIn(term.textarea!, "clear; noema-ade show README.md\r");
  await until("its answer", () => flat().includes("Opened in this pane's side panel"), 15000);
  expect(sideNames() === "" && !$("side").hidden, `the other pane's panel showed ${sideNames()}`);
  one(".close", other.tab).click();
  await until("the first pane's panel again", () => state.active === pane && sideNames() === "notes.md,README.md" && sideFrontName() === "README.md");
  sideClear();

  // The panes list names this one as the caller's, and a server named in the launch file runs, prints and stops. Its page, the changes and a file are three tabs, none in place of another.
  typeIn(term.textarea!, "clear; noema-ade show --changes && noema-ade pane list && noema-ade preview start docs\r");
  await until("the list", () => flat().includes(`${pane.keeper} · shell`) && flat().includes("· you"));
  await until("the server's page", () => document.querySelector<HTMLIFrameElement>(`${VIEW} iframe`)?.src === `http://localhost:${site}/`, 30000);
  await until("its answer", () => flat().includes(`docs serves http://localhost:${site}/, shown in the side panel.`));
  typeIn(term.textarea!, "noema-ade show notes.md\r");
  await until("the three tabs", () => sideNames() === `Changes,localhost:${site},notes.md` && sideFrontName() === "notes.md");
  // They are kept with the pane for the next run.
  await until("the tabs kept", async () => (await snapshot()).panes.open.find((kept) => kept.keeper === pane.keeper)?.side?.tabs.map((tab) => tab.kind).join() === "changes,page,file");
  sideClear();
  const server = panes.find((open) => open.name === "docs");
  expect(Boolean(server?.away && state.active === pane), "the server's shell took a tab or the keys");
  // The same folder reached through a link names the same server.
  typeIn(term.textarea!, "ln -s \"$PWD\" ../linked\r");
  const linked = (server?.folder ?? "").replace(/\/repo$/, "/linked");
  await until("the server through the link", async () => (await serverIn("docs", linked)) === server);
  typeIn(term.textarea!, "clear; noema-ade pane read docs --lines 5 && noema-ade preview stop docs\r");
  await until("what it printed, then its stop", () => said().includes(`port ${site}`) && said().includes("Stopped docs."));
  expect(!panes.includes(server!), "the server's shell stayed");
  typeIn(term.textarea!, "rm -r .claude ../linked\r");
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});
