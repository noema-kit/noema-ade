// Takes the README's screenshots: drives a headless Chrome over the DevTools
// protocol through ADE's own interface, served from the made-up world.
// Usage: shoot.mjs DEBUG_PORT PAGE_URL FOLDER
import { writeFileSync } from "node:fs";

const [debug, page, out] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const target = await (await fetch(`http://127.0.0.1:${debug}/json/new?${page}`, { method: "PUT" })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => (socket.onopen = resolve));
let last = 0;
const waiting = new Map();
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  waiting.get(message.id)?.(message);
  waiting.delete(message.id);
};
const call = (method, params = {}) =>
  new Promise((resolve) => {
    waiting.set(++last, resolve);
    socket.send(JSON.stringify({ id: last, method, params }));
  });
async function run(source) {
  const { result } = await call("Runtime.evaluate", { expression: `(async () => { ${source} })()`, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
/** Takes the page, or the part of it the element `within` names with some room around it. */
async function shot(name, within) {
  await sleep(700);
  // Clicks made by the script leave a focus ring a person's would not.
  await run(`if (!document.activeElement?.closest('.pane')) document.activeElement?.blur();`);
  const clip = within && (await run(`const { x, y, width, height } = document.querySelector(${JSON.stringify(within)}).getBoundingClientRect(); return { x: x - 40, y: y - 20, width: width + 80, height: height + 40, scale: 1 };`));
  const { result } = await call("Page.captureScreenshot", { format: "jpeg", quality: 92, ...(clip && { clip }) });
  writeFileSync(`${out}/${name}.jpg`, Buffer.from(result.data, "base64"));
  console.log("took", name);
}

// What the composer shows Claude Code ran with, as the agent told it last.
const choices = (pairs) => pairs.map(([value, label]) => ({ value, label, detail: "" }));
const SETTINGS = [
  { name: "model", label: "Model", now: "opus", choices: choices([["opus", "Opus 5.5"], ["sonnet", "Sonnet 5.5"]]) },
  { name: "effort", label: "Effort", now: "high", choices: choices([["medium", "Medium"], ["high", "High"]]) },
  { name: "mode", label: "Mode", now: "default", choices: choices([["default", "Ask before edits"], ["acceptEdits", "Edit automatically"]]) },
];

/** Makes the window `height` points tall, for a shot that holds more than the rest. */
const tall = (height = 800) => call("Emulation.setDeviceMetricsOverride", { width: 1280, height, deviceScaleFactor: 2, mobile: false });

// In front, as a page out of sight gets no frames and slow timers.
await call("Page.bringToFront");
await tall();
await call("Page.navigate", { url: page });
await sleep(2500);

// Helpers inside the page.
await run(`
  const { app } = await adeTest();
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  app.map.still = true;
  window.ade = {
    app, $, wait,
    async look(theme, mode, page) {
      $("show-settings").click(); await wait(300);
      $("theme-choice").querySelector('[data-theme="' + theme + '"]').click(); await wait(500);
      if (mode) { $("mode-choice").querySelector('[data-mode="' + mode + '"]').click(); await wait(500); }
      if (page) { $("settings-nav").querySelector('[data-page="' + page + '"]').click(); await wait(900); }
      else { $("close-settings").click(); await wait(300); }
    },
    row: (name) => [...document.querySelectorAll("#tree .node.domain")].find((node) => node.querySelector(".title")?.textContent === name),
    async unfold(...names) { for (const name of names) { const row = ade.row(name); if (row.getAttribute("aria-expanded") === "false") row.click(); await wait(150); } },
    async fold(...names) { for (const name of names) { const row = ade.row(name); if (row?.getAttribute("aria-expanded") === "true") row.click(); await wait(150); } },
    async fit() { app.map.fit((app.state.listed ? $("list") : $("rail")).getBoundingClientRect().right, innerWidth - ($("panel").hidden ? 0 : app.state.widths.panel)); await wait(400); },
    pick: (label) => [...document.querySelectorAll(".side-menu .item")].find((item) => item.querySelector(".label").textContent === label).click(),
    tree: (name) => [...document.querySelectorAll("#files-tree .side-row")].find((node) => node.querySelector(".name")?.textContent === name),
    async until(test) { for (let tries = 0; tries < 60 && !test(); tries++) await wait(100); },
    async type(pane, text) { await app.send("pane", { command: "write", args: { pane: pane.id, data: text } }); },
  };
`);

for (const mode of ["light", "dark"]) {
  // The map, the tree and a domain's sessions.
  await run(`
    await ade.look("noema", "${mode}");
    ade.app.show("map");
    await ade.unfold("System", "Operating system", "Kernel");
    ade.row("Kernel").querySelector('[title="Show on the map"]').click(); await ade.wait(400);
    await ade.fit();
  `);
  await shot(`map-${mode}`);

  // Usage and the profile, in Settings.
  await run(`
    await ade.look("noema", "${mode}", "usage");
    [...document.querySelectorAll("#usage-tabs button")].find((button) => button.textContent === "Analytics").click();
    await ade.wait(900);
  `);
  await shot(`usage-${mode}`);
  await run(`ade.$("settings-nav").querySelector('[data-page="profile"]').click(); await ade.wait(900);`);
  await shot(`profile-${mode}`);

  // Tiled terminals: an editor, the history and the files.
  await run(`
    ade.$("close-settings").click(); await ade.wait(200);
    for (const pane of [...ade.app.panes]) pane.tab.querySelector(".close").click();
    await ade.wait(400);
    // The panes are laid out first, and each is typed in once its prompt shows.
    ade.$("new-session").click(); ade.pick("New shell"); await ade.wait(1200);
    // A split is a choice of its group's + menu.
    const split = async (pane, way) => {
      pane.tab.closest(".group").querySelector(".add").click();
      ade.pick("Split " + way);
      await ade.wait(1200);
    };
    await split(ade.app.panes[0], "right");
    await split(ade.app.panes[1], "down");
    const [editor, history, files] = ade.app.panes;
    const ready = (pane) => pane.id !== null && pane.term.buffer.active.getLine(pane.term.buffer.active.cursorY)?.translateToString().includes("❯");
    for (let tries = 0; tries < 100 && ![editor, history, files].every(ready); tries++) await ade.wait(100);
    await ade.type(editor, "cd ~/code/kernel && clear && vim -u NONE -c 'syntax on' -c 'set number tabstop=4 nowrap laststatus=0' mm/fault.c\\r");
    await ade.type(history, "cd ~/code/kernel && clear && git log --oneline --graph -n 9\\r");
    await ade.type(files, "cd ~/code/kernel && clear && wc -l mm/* Makefile\\r");
    await ade.wait(1500);
    editor.term.focus();
  `);
  await shot(`terminal-${mode}`);
  await run(`for (const pane of [...ade.app.panes]) pane.tab.querySelector(".close").click(); await ade.wait(400);`);

  // A session as a chat, between the list of sessions and the changes its agent made. The stand-in
  // agent tells nothing, so the composer names what Claude Code last started with.
  await run(`
    localStorage.setItem("noema-deck-settings-Claude Code", JSON.stringify(${JSON.stringify(SETTINGS)}));
    await ade.unfold("System", "Operating system", "Kernel");
    const row = [...document.querySelectorAll("#tree .node")].find((node) => node.querySelector(".title")?.textContent === "Trace a page fault through the kernel");
    row.querySelector('[aria-label="Read as a chat"]').click();
    await ade.until(() => document.querySelector(".pane:not([hidden]) .chat .reply"));
    // The session's own panel, with the changes its agent made in a tab from the panel's + menu.
    document.querySelector(".side-toggle").click();
    ade.$("side-add").click();
    ade.pick("Changes");
    await ade.until(() => document.querySelector("#side .changes-list .change-head"));
    await ade.wait(800);
    // From the question down, in the room the list and the panel leave.
    document.querySelector(".pane:not([hidden]) .chat .scroll").scrollTop = 0;
  `);
  await shot(`chat-${mode}`);
  // The Folders view on the folder that session works in: its tree in the list, a file in the middle, the session docked beside.
  await run(`
    document.querySelector("#side-tabs .tab .close")?.click();
    document.querySelector(".side-toggle").click();
    ade.$("show-folders").click();
    ade.app.pickList("files");
    // The file the session changed opens in the middle, from its folder unfolded.
    await ade.until(() => ade.tree("mm"));
    if (!ade.tree("fault.c")) ade.tree("mm").click();
    await ade.until(() => ade.tree("fault.c"));
    ade.tree("fault.c").click();
    await ade.until(() => document.querySelector("#side .cm-editor"));
    await ade.wait(800);
  `);
  await shot(`folders-${mode}`);
  // Source Control on that folder: what changed, the history as a graph, and the change compared in the middle.
  await run(`
    document.querySelector("#side-tabs .tab .close").click();
    ade.app.pickList("changes");
    await ade.until(() => document.querySelector("#folder-source .side-row"));
    document.querySelector("#folder-source .side-row").click();
    await ade.until(() => document.querySelector("#side .changes-list .change-head"));
    await ade.wait(800);
  `);
  await shot(`source-${mode}`);
  await run(`
    document.querySelectorAll("#side-tabs .tab .close").forEach((close) => close.click());
    ade.$("show-shell").click();
    for (const pane of [...ade.app.panes]) pane.tab.querySelector(".close").click();
    await ade.wait(400);
  `);

  // What an agent draws in its chat with ADE's tools, and the box its turn ends with.
  await tall(900);
  await run(`
    await ade.fold("System");
    await ade.unfold("AI", "Agents", "Agent memory");
    const row = [...document.querySelectorAll("#tree .node")].find((node) => node.querySelector(".title")?.textContent === "Memory that survives a restart");
    row.querySelector('[aria-label="Read as a chat"]').click();
    await ade.until(() => document.querySelector(".pane:not([hidden]) .chat .next"));
    await ade.wait(800);
    document.querySelector(".pane:not([hidden]) .chat .scroll").scrollTop = 0;
  `);
  await shot(`visual-${mode}`);

  // A paired phone's page, twice, in the look the window keeps: the sessions by domain, and that session as a chat.
  await tall(1000);
  await run(`
    const stage = document.body.appendChild(Object.assign(document.createElement("div"), { id: "phones" }));
    Object.assign(stage.style, { position: "fixed", inset: "0", zIndex: "99", display: "grid", placeItems: "center", background: getComputedStyle(document.body).backgroundColor });
    const pair = stage.appendChild(document.createElement("div"));
    Object.assign(pair.style, { display: "flex", gap: "56px" });
    const phone = async (hash) => {
      const shell = pair.appendChild(document.createElement("div"));
      const frame = shell.appendChild(Object.assign(document.createElement("iframe"), { src: "/phone.html" + hash }));
      Object.assign(frame.style, { display: "block", width: "390px", height: "828px", border: "0" });
      await ade.until(() => frame.contentDocument?.querySelector(".list .row.domain, .talk:not([hidden]) .reply"));
      // The page's own ground fills the rounded corners, as the bars of a phone's browser would.
      Object.assign(shell.style, { padding: "30px 0 16px", border: "9px solid #1c1c1e", borderRadius: "50px", overflow: "hidden", background: getComputedStyle(frame.contentDocument.body).backgroundColor, boxShadow: "0 0 0 1px rgb(128 128 128 / 0.4)" });
      return frame.contentDocument;
    };
    localStorage.removeItem("noema-deck-phone-open");
    const list = await phone("");
    for (const name of ["AI", "Agents"]) {
      await ade.until(() => [...list.querySelectorAll(".list .row.domain")].some((row) => row.querySelector(".title").textContent === name));
      [...list.querySelectorAll(".list .row.domain")].find((row) => row.querySelector(".title").textContent === name).click();
      await ade.wait(300);
    }
    const session = ade.app.state.snapshot.sessions.find((kept) => kept.title === "Memory that survives a restart");
    const talk = await phone("#/" + session.agent + "/" + session.id);
    await ade.until(() => talk.querySelector(".talk:not([hidden]) .next"));
    await ade.wait(800);
  `);
  await shot(`phone-${mode}`, "#phones > div");
  await run(`
    ade.$("phones").remove();
    localStorage.removeItem("noema-deck-phone-open");
    for (const pane of [...ade.app.panes]) pane.tab.querySelector(".close").click();
    await ade.fold("Agent memory", "Agents", "AI");
    await ade.wait(400);
  `);
  await tall();
}

// Galaxy.
await run(`
  await ade.look("galaxy");
  ade.app.show("map");
  ade.$("close-panel").click(); await ade.wait(300);
  await ade.fit();
  await ade.wait(3000); // The gas is painted between frames and then fades in.
`);
await shot("galaxy");
socket.close();
