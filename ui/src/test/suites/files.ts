// The side panel and the lists about a folder: Changes, the Files list with its editor, and the Folders view.

import { panes, screenText, state } from "../../main";
import { $ } from "../../shared/dom";
import { fileKind } from "../../shared/file-icons";
import { shared } from "../../side/panel";
import { before, expect, test, until } from "../harness";
import { all, choose, clickLink, files, goTo, inView, key, linksOn, listed, newest, newShell, offered, offeredTabs, onDisk, one, pointer, press, rightClick, row, seed, side, sideAdd, sideClear, sideEditor, sideFront, sideFrontName, sideNames, sideTabs, sign, take, toast, typeIn, VIEW } from "../page";

before(seed);

test("a pane's Changes button shows every change against its last commit, and one can be put back and brought back", async () => {
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const { term } = newest();
  const folder = state.snapshot.sessions.find((session) => session.folder)?.folder;
  typeIn(term.textarea!, `cd '${folder}/repo' && clear\r`);
  const repo = (await until("the repository", async () => (await files("changes", { folder: `${folder}/repo` })).changes?.root))!;
  const notes = `${repo}/notes.md`;

  sideAdd("Changes");
  const heads = () => all(".change-head", inView(".changes-list")).map((head) => `${head.dataset.kind} ${head.querySelector(".name")!.textContent} ${head.querySelector(".counts")!.textContent}`);
  await until("the changes", () => heads().join() === "modified notes.md +1−1,untracked new.md +1").catch((error) => {
    throw new Error(`${error.message}: [${heads().join()}] picker ${inView(".picker").textContent}`);
  });
  expect(all(".change-head svg.file-icon", inView(".changes-list")).length === 2, "a changed file has no sign");
  expect(inView(".picker").textContent!.includes("main→working tree"), `the picker says ${inView(".picker").textContent}`);
  await until("both comparisons", () => all(".change-editor", inView(".changes-list")).length === 2);
  expect(one(".cm-deletedChunk", inView(".changes-list")).textContent!.includes("Two"), "the removed line is not shown");

  // Staged changes are none; the picker goes back to everything uncommitted.
  inView(".picker").click();
  const choose = async (label: string) => {
    const item = await until(label, () => all(".side-menu .item").find((node) => node.querySelector(".label")?.textContent === label));
    item.click();
  };
  await choose("Staged changes");
  await until("no staged change", () => inView(".changes-list").querySelector(".side-empty .lead")?.textContent === "No changes");
  inView(".picker").click();
  await choose("Uncommitted changes");
  await until("the changes again", () => all(".change-editor", inView(".changes-list")).length === 2);

  // Putting a change back writes the file at once, and Undo brings it back.
  one(".cm-revert", inView(".changes-list")).dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await until("the change put back", async () => (await onDisk(notes)) === "One\nTwo\nThree\n");
  await until("the undo", () => !$("toast").hidden && $("toast").textContent!.includes("Undo"));
  all("button", $("toast")).find((button) => button.textContent === "Undo")!.click();
  await until("the change back", async () => (await onDisk(notes)) === "One\nTwo, changed\nThree\n");
  sideClear();
});

test("the Files list shows a tree beside the panes, its filter finds files and Search finds text, and a file opens in a tab to preview, edit as it reads and save, with Vim's keys too", async () => {
  const pane = newest();
  const { term } = pane;
  const repo = (await files("changes", { folder: `${state.snapshot.sessions.find((session) => session.folder)?.folder}/repo` })).changes!.root!;
  const notes = `${repo}/notes.md`;
  side();
  // Everything on the panel's strip shares one middle: the button for whose tabs show, the button for one more tab, Fill the window and the panel's toggle.
  const middle = (node: Element) => {
    const box = node.getBoundingClientRect();
    return box.top + box.height / 2;
  };
  const level = (what: string, node: Element) => expect(Math.abs(middle(node) - middle($("side-scope"))) <= 1, `${what} sits ${Math.round(middle(node) - middle($("side-scope")))} px off the buttons' middle (the strip is ${$("side-strip").clientWidth} px wide, and it shows as ${getComputedStyle(node).display})`);
  // With no tab open, the panel says what to do next. The tree is the Files list's, which the rail shows in the sessions' view too.
  await until("the panel blank", () => !$("side").hidden && $("side").classList.contains("blank") && $("blank-search").offsetParent !== null && $("blank-choose").offsetParent === null);
  const offered = all(".folder-blank button span").filter((row) => row.offsetParent).map((row) => `${row.textContent} ${row.nextElementSibling!.textContent}`).join();
  expect(offered === "Changes ⇧⌘D,Browser ⇧⌘B,Search ⌘F" && all(".folder-blank button > svg").filter((sign) => sign.parentElement!.offsetParent).length === 3, `the blank panel offered ${offered}`);
  expect(listed("sessions") && $("folder-bar").offsetParent === null, "the sessions' view did not start on their list");
  sign("files").click();
  await until("the Files list", () => listed("files") && $("files-tree").offsetParent !== null && $("list-body").offsetParent === null && $("files-pick").title.endsWith("/repo"));
  for (const [what, node] of [["the button for one more tab", $("side-add")], ["Fill the window", $("side-wide")], ["the panel's toggle", one("#side-strip .side-toggle")]] as const) level(what, node);
  const tree = () => all(".side-row", $("files-tree")).map((row) => `${row.dataset.kind ?? ""} ${row.querySelector(".name")!.textContent}`.trim());
  await until("the tree", () => tree().join() === "untracked new.md,modified notes.md,README.md").catch((error) => {
    throw new Error(`${error.message}: [${tree().join()}] under ${$("files-pick").title}; changes ${JSON.stringify(shared.panel.changes?.files.map((change) => `${change.kind} ${change.path}`))} at ${shared.panel.changes?.root}`);
  });

  // A Markdown file opens as it reads, and its links open in ADE.
  all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("README.md"))!.click();
  const page = () => document.querySelector<HTMLElement>(`${VIEW} .markdown`);
  await until("the preview", () => page()?.querySelector("h1")?.textContent === "Title");
  level("a tab", sideFront()!);
  expect(page()!.querySelector("td")?.textContent === "1" && page()!.querySelector<HTMLInputElement>("li.task input")?.checked, "the table or the task did not show");
  // HTML in the file shows as plain elements, and its scripts never run.
  expect(page()!.querySelector("p[align=center] b")?.textContent === "Bold" && !page()!.querySelector("script") && !("ran" in window), "the file's HTML was not kept plain");
  // What Obsidian and GitHub add: a callout, a highlight, math, a footnote, an alignment and a diagram.
  expect(page()!.querySelector(".callout[data-callout=tip] .title")?.textContent === "Remember", "the callout did not show");
  // A blank `>` line between a callout's items is no text, and front matter's lists show as chips.
  const summary = page()!.querySelector(".callout[data-callout=summary] .callout-content")?.textContent ?? "";
  expect(summary.includes("One") && !summary.includes(">"), `the callout's list read "${summary}"`);
  expect(all(".properties .tag", page()!).map((tag) => tag.textContent).join() === "a,b", "the front matter's tags did not show");
  expect(page()!.querySelector("mark")?.textContent === "marked" && page()!.querySelector("sup.cite a")?.textContent === "1", "the highlight or the footnote did not show");
  expect(page()!.querySelector<HTMLElement>("td:nth-child(2)")?.style.textAlign === "center", "the column was not centred");
  const plain = [...page()!.querySelectorAll("p")].find((line) => line.textContent?.startsWith("Ran"));
  expect(plain?.textContent === "Ran [ -f a ] and [b]." && !plain.querySelector("a"), "brackets that lead nowhere became links");
  // Bold that ends on full-width punctuation before a Chinese letter, as agents write Chinese.
  const bold = [...page()!.querySelectorAll("strong")].map((word) => word.textContent).join();
  expect(bold.includes("卷（Volume）,分区（MP）"), `Chinese bold read as ${bold}`);
  // Math between `\(` and `\)` or `\[` and `\]` too, as agents write it, a formula set apart whose lines begin as a list's,
  // one in a quote, text after a close, and a `|` in a formula, which does not cut a table's row. Escaped brackets and prices stay text.
  await until("the math", () => page()!.querySelectorAll(".math .katex").length === 8);
  const formulas = all(".math.display", page()!).map((math) => math.textContent ?? "");
  expect(!all("li", page()!).some((item) => item.textContent?.includes("b")) && ["+ b", "- d"].every((line) => formulas.some((math) => math.includes(line))), `a formula's line became a list: ${formulas}`);
  expect(!page()!.querySelector("blockquote .math.display")?.textContent?.includes(">"), "a formula in a quote kept the quote's `>`");
  expect(all("p", page()!).some((line) => line.textContent === "for all a."), "the text after a formula's close was lost");
  const escaped = all("p", page()!).find((line) => line.textContent?.startsWith("[Breaking] stays, and $5 is no "));
  expect(escaped?.querySelectorAll(".math").length === 1, `escaped brackets or a price read as math: ${escaped?.innerHTML}`);
  const row = all("tr", page()!).at(-1) as HTMLTableRowElement;
  expect(row.cells.length === 2 && row.cells[0].querySelector(".math")?.textContent?.includes("log|X|"), `the formula's row read "${row.innerHTML}"`);
  await until("the diagram", () => page()?.querySelector(".diagram svg"), 15000);
  one("a.wiki", page()!).click();
  await until("the linked note in a tab", () => sideNames() === "README.md,notes.md");
  // ⌥⌘P offers the panel's tabs, the one not in front chosen, and ⌘P the sessions, wherever the keys are. A hidden panel shows for a tab gone to.
  expect(goTo(true) === "README.md,notes.md > README.md", `⌥⌘P offered ${offeredTabs()}`);
  expect($("commands-input").placeholder.includes("file") && one(".choice .kind svg", $("commands-list")).dataset.file === "readme", "⌥⌘P did not offer files");
  take();
  await until("the other file", () => sideFrontName() === "README.md" && $("side").contains(document.activeElement));
  expect(goTo().split(" > ")[0] === panes.map((open) => open.title.textContent).join() && $("commands-input").placeholder.includes("session"), `⌘P offered ${offeredTabs()}`);
  key("Escape");
  side(false);
  expect(goTo(true) === "README.md,notes.md > README.md", `with the panel hidden, ⌥⌘P offered ${offeredTabs()}`);
  key("ArrowDown");
  take();
  await until("the panel with the note", () => !$("side").hidden && sideFrontName() === "notes.md");
  // The lit sign pressed again hides the column. Filling the window without it, the panel's tabs start after the buttons at the top left.
  sign("files").click();
  expect(!state.listed && !document.querySelector("#rail-lists .on") && $("list").offsetParent === null, "the lit sign did not hide the column");
  $("side-wide").click();
  const [start, room] = [$("side-scope").getBoundingClientRect().left, $("chrome").getBoundingClientRect().right];
  $("side-wide").click();
  sign("files").click();
  expect(listed("files"), "the sign did not bring the column back");
  expect(start >= room, `the tabs began at ${start}, under the buttons at the top left, which end at ${room}`);
  // The tab in front can be closed, by a button that shows.
  expect(getComputedStyle(one(".close", sideFront()!)).opacity === "1", "the tab in front had no close button");
  // A link to a file's line, as `notes.md:3`, opens that file.
  press(sideTabs()[0]);
  await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
  [...page()!.querySelectorAll("a")].find((link) => link.textContent === "its third line")!.click();
  await until("the note, not a file named for its line", () => sideNames() === "README.md,notes.md" && sideFrontName() === "notes.md");
  // A `file:` URL, as Antigravity links a file, opens that file; its tab then closes, and the note comes to the front again.
  press(sideTabs()[0]);
  await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
  [...page()!.querySelectorAll("a")].find((link) => link.textContent === "by its URL")!.click();
  await until("the file its URL names", () => sideFrontName() === "new.md");
  one(".close", sideFront()!).click();
  press(sideTabs().find((tab) => one(".title", tab).textContent === "notes.md")!);
  await until("the note in front", () => sideNames() === "README.md,notes.md" && sideFrontName() === "notes.md");

  // Live preview draws the Markdown in its editor, each mark shown only where the cursor is, and edits and saves.
  press(sideTabs()[0]);
  await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
  // As in Obsidian, the file's controls show only under the pointer, and one button goes from reading to editing.
  expect(getComputedStyle(one(`${VIEW} .file-tools`)).opacity === "0", "the file's controls showed with no pointer over the file");
  one(`${VIEW} .file-tools [aria-label='Live preview']`).click();
  const readme = `${repo}/README.md`;
  const written = await onDisk(readme);
  const lineOf = (text: string) => all(".cm-line", sideEditor().contentDOM).find((line) => line.textContent?.includes(text));
  await until("the heading drawn", () => document.querySelector(`${VIEW} .cm-editor`) && lineOf("Title")?.classList.contains("cm-md-h1") && lineOf("Title")!.textContent === "Title");
  expect(lineOf("是逻辑")!.textContent!.startsWith("卷（Volume）是") && sideEditor().contentDOM.querySelector(".cm-md-check") && sideEditor().contentDOM.querySelector(".cm-md-link[data-href='notes.md']"), "the bold, the task or the link was not drawn");
  sideEditor().dispatch({ selection: { anchor: sideEditor().state.doc.toString().indexOf("# Title") + 3 } });
  await until("the heading's mark where the cursor is", () => lineOf("Title")!.textContent === "# Title");
  sideEditor().dispatch({ selection: { anchor: sideEditor().state.doc.length } });
  await until("the heading's mark hidden again", () => lineOf("Title")!.textContent === "Title");
  sideEditor().dispatch({ changes: { from: sideEditor().state.doc.length, insert: "Added.\n" } });
  sideEditor().focus();
  key("s", { metaKey: true });
  await until("the live edit saved", async () => (await onDisk(readme)) === `${written}Added.\n`);
  await files("write", { path: readme, text: written, force: true });
  // ⌘E reads it again, as in Obsidian.
  sideEditor().focus();
  key("e", { metaKey: true });
  await until("the preview again", () => page()?.querySelector("h1")?.textContent === "Title");
  press(sideTabs().find((tab) => one(".title", tab).textContent === "notes.md")!);

  // Its source edits and saves; a change made elsewhere comes in unless typing is in the way.
  const view = (await until("the source", async () => {
    if (document.querySelector(`${VIEW} .cm-editor`)) return true;
    // Source is under More.
    document.querySelector<HTMLElement>(`${VIEW} .file-tools [aria-label=More]`)?.click();
    all("[role^=menuitem]", document.body).find((item) => item.textContent?.includes("Source"))?.click();
    return false;
  }), sideEditor());
  view.dispatch({ changes: { from: view.state.doc.length, insert: "Four\n" } });
  await until("the unsaved mark", () => document.querySelector("#side-tabs .tab.front .unsaved-dot:not([hidden])"));
  view.focus();
  key("s", { metaKey: true });
  await until("the save", async () => (await onDisk(notes)) === "One\nTwo, changed\nThree\nFour\n" && !document.querySelector("#side-tabs .tab.front .unsaved-dot:not([hidden])"));
  await files("write", { path: notes, text: "One\nFive\n", force: true });
  await until("the change made elsewhere", () => sideEditor().state.doc.toString() === "One\nFive\n", 8000);
  sideEditor().dispatch({ changes: { from: 0, insert: "Mine\n" } });
  await files("write", { path: notes, text: "Other\n", force: true });
  await until("the banner", () => !inView(".file-banner").hidden, 8000);
  all("button", inView(".file-banner")).find((button) => button.textContent === "Save mine")!.click();
  await until("my text saved", async () => (await onDisk(notes)) === "Mine\nOne\nFive\n" && inView(".file-banner").hidden);

  // With Vim's keys, chosen in Settings, `dd` cuts a line and `:w` saves.
  const editorKeys = (value: string) => one(`#editor-keys-choice [data-value=${value}]`).click();
  editorKeys("vim");
  await until("Vim's keys", () => sideEditor().scrollDOM.classList.contains("cm-vimMode"));
  sideEditor().dispatch({ selection: { anchor: 0 } });
  sideEditor().focus();
  key("d");
  key("d");
  await until("the line cut", () => sideEditor().state.doc.toString() === "One\nFive\n");
  key(":");
  const command = await until("Vim's command line", () => document.querySelector<HTMLInputElement>(`${VIEW} .cm-vim-panel input`));
  command.value = "w";
  key("Enter", { keyCode: 13 }); // Vim's command line reads the old key code.
  await until("the save by :w", async () => (await onDisk(notes)) === "One\nFive\n" && !document.querySelector("#side-tabs .tab.front .unsaved-dot:not([hidden])"));
  editorKeys("standard");
  await until("the usual keys", () => !sideEditor().scrollDOM.classList.contains("cm-vimMode"));

  // ⌘W in the editor closes its tab, not the pane.
  sideEditor().focus();
  key("w", { metaKey: true });
  await until("the tab closed", () => sideNames() === "README.md" && pane.node.isConnected);

  // The tab still open is listed above the tree, as the one in front.
  expect(all("#files-open .side-row.on .name").map((row) => row.textContent).join() === "README.md", `Open listed ${$("files-open").textContent}`);

  // The line under the Open part drags it shorter, down to a row.
  const top = $("files-open").getBoundingClientRect().top;
  pointer($("files-split"), "pointerdown", [100, top + 30]);
  pointer($("files-split"), "pointermove", [100, top + 4]);
  pointer($("files-split"), "pointerup", [100, top + 4]);
  expect(!$("files-split").hidden && $("files-open").style.maxHeight === "36px", `the Open part was dragged to ${$("files-open").style.maxHeight}`);
  $("files-open").style.maxHeight = "";
  localStorage.removeItem("noema-deck-files-open-height");

  // Search finds a file by the letters of its name, and text in the folder's files, each place under its file; a place opens the file there.
  const search = (field: HTMLInputElement, text: string) => {
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  sign("search").click();
  await until("the Search list", () => listed("search") && document.activeElement === $("search-text") && $("files-pick").offsetParent === null);
  search($("search-text"), "nts");
  await until("the name found", () => document.querySelector("#search-found .found-name .name")?.textContent === "notes.md");
  search($("search-text"), "five");
  const place = await until("the text found", () => document.querySelector<HTMLElement>("#search-found .found-line"));
  expect(one(".found-text", place).textContent === "Five" && one("mark", place).textContent === "Five" && one("#search-found .found-file .name").textContent === "notes.md", `the search found ${$("search-found").textContent}`);
  place.click();
  await until("the file at the place", () => sideFrontName() === "notes.md" && document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).number === 2);
  one(".close", sideFront()!).click();
  await until("the tab closed again", () => sideNames() === "README.md");

  // Source Control lists the folder's commits under its changes, and one opens as what it changed, which cannot be put back.
  sign("changes").click();
  const commit = await until("the commits", () => (listed("changes") ? document.querySelector<HTMLElement>("#folder-source .side-row.commit") : null));
  expect(all("#folder-source .side-row.commit .name").map((row) => row.textContent).join() === "First" && one(".ref", commit).textContent === "main" && $("source-branch").textContent === "main", `the history read ${$("folder-source").textContent} on ${$("source-branch").textContent}`);
  commit.click();
  await until("what the commit changed", () => sideFrontName() === "Changes" && all(".change-head .name", inView(".changes-list")).map((row) => row.textContent).join() === "README.md,notes.md" && inView(".picker .from").textContent === "before");
  await until("its comparisons", () => all(".change-editor", inView(".changes-list")).length === 2);
  expect(!inView(".changes-list").querySelector(".cm-revert") && !document.querySelector(`${VIEW} .session-chip`), "a commit's change offered to be put back, or to show only the session's");
  one(".close", sideFront()!).click();
  await until("the tab closed again", () => sideNames() === "README.md");
  sign("files").click();

  // ⌘-click on a path with a line opens the file there.
  typeIn(term.textarea!, `clear && echo 'see notes.md:2'\r`);
  const lines = () => screenText(pane).split("\n");
  await until("the text", () => lines().some((line) => line.startsWith("see ")));
  const link = (await linksOn(term, lines().findIndex((line) => line.startsWith("see ")) + 1)).find((found) => found.text === "notes.md:2");
  expect(link, "no link to notes.md:2");
  await clickLink(term, link);
  await until("the file at its line", () => document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).number === 2);

  // The core tells which files a session's agent wrote.
  const alpha = state.snapshot.sessions.find((session) => session.title === "Alpha")!;
  const { changes } = await files("changes", { folder: repo, session: { agent: alpha.agent, id: alpha.id } });
  expect(changes?.written?.join() === "notes.md", `Alpha wrote ${changes?.written}`);

  // The strip's first button shows the folder's own tabs beside the pane, and the session's again; what the pane's program shows brings the session's back.
  expect(sideNames() === "README.md,notes.md" && !$("side-scope").classList.contains("on"), `the session's tabs were ${sideNames()}`);
  $("side-scope").click();
  await until("the folder's tabs", () => $("side-scope").classList.contains("on") && sideNames() === "" && $("side").classList.contains("blank") && shared.panel.root === repo);
  all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("new.md"))!.click();
  await until("a file among the folder's tabs", () => sideNames() === "new.md");
  typeIn(term.textarea!, "noema-ade show notes.md:1\r");
  await until("the session's tabs back", () => !$("side-scope").classList.contains("on") && sideFrontName() === "notes.md" && sideNames() === "README.md,notes.md");
  $("side-scope").click();
  await until("the folder's tabs kept", () => sideNames() === "new.md");
  one(".close", sideFront()!).click();
  $("side-scope").click();
  await until("the session's tabs", () => !$("side-scope").classList.contains("on") && sideNames() === "README.md,notes.md");

  sign("sessions").click();
  expect(listed("sessions") && $("list-body").offsetParent !== null, "the sessions' list did not come back");
  sideClear();
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("Folders shows the folder the active pane works in: its tree, changes, links and the sessions that wrote a file in the list, its files in the middle with the keys for search and tabs, and the panes docked beside, where a pane's `show` lands, and Sessions puts all back", async () => {
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  const pane = newest();
  const { term } = pane;
  typeIn(term.textarea!, `cd "$(dirname "$NOEMA_ADE_STORE")/repo" && clear\r`);
  await until("the pane's folder", () => $("files-pick").title.endsWith("/repo"));
  const box = (node: Element) => node.getBoundingClientRect();
  const foldered = () => document.body.classList.contains("foldered");
  try {

  // The switch turns to Folders, which takes the folder the pane works in, and to the list that view was left on: its tree.
  $("show-folders").click();
  await until("the Folders view", () => foldered() && $("files-pick").title.endsWith("/repo") && listed("files"));
  expect($("views").dataset.view === "folders" && $("show-folders").classList.contains("on") && !$("show-shell").classList.contains("on"), "the switch did not turn to Folders");
  expect($("list-body").offsetParent === null && $("new-session").offsetParent === null, "the list still showed the sessions");
  const laid = () => Math.abs(box($("side")).left - box($("list")).right) <= 1 && Math.abs(box($("side")).right - box($("shell")).left) <= 1 && Math.abs(box($("shell")).right - innerWidth) <= 1;
  await until("the middle between the list and the panes", laid).catch((error) => {
    throw new Error(`${error.message}: the middle lies from ${box($("side")).left} to ${box($("side")).right}, the panes from ${box($("shell")).left}, the list to ${box($("list")).right}`);
  });
  expect($("side-wide").offsetParent === null && $("side-scope").offsetParent === null, "the middle kept the side panel's own buttons");
  // The edge between the two drags what stands beside wider, here the panes, and a double click gives it its usual width.
  const drag = (to: number) => ["pointerdown", "pointermove", "pointerup"].forEach((type, nth) => pointer($("board-edge"), type, [nth ? to : box($("board-edge")).left + 3, 300]));
  const dock = box($("shell")).width;
  drag(innerWidth - dock - 40);
  expect(Math.abs(box($("shell")).width - dock - 40) <= 1 && laid(), `the edge left the panes ${box($("shell")).width} px wide, from ${dock}`);
  $("board-edge").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  expect(Math.abs(box($("shell")).width - 460) < 1 && laid(), `a double click left the panes ${box($("shell")).width} px wide`);

  // The folder heads the list, and ⌘F puts the keys in the Search list, which finds a file by its name.
  await until("the tree", () => all(".side-row", $("files-tree")).some((row) => row.textContent?.includes("README.md")));
  expect($("files-pick").offsetParent !== null && $("files-root").textContent === "repo", "the list was not headed by the folder");
  (document.activeElement as HTMLElement).blur();
  key("f", { metaKey: true });
  await until("the Search list", () => listed("search") && document.activeElement === $("search-text"));
  $("search-text").value = "notes";
  $("search-text").dispatchEvent(new Event("input", { bubbles: true }));
  await until("the file found", () => all("#search-found .found-name .name").map((row) => row.textContent).join() === "notes.md");
  sign("files").click();
  await until("the tree back", () => listed("files") && all(".side-row", $("files-tree")).some((row) => row.textContent?.includes("README.md")));

  // A file of the tree opens in the middle under the sign its name takes, drawn in one of the theme's tints, not the text's colour.
  const readme = all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("README.md"))!;
  const drawn = one<SVGElement>("svg.file-icon", readme);
  const tint = getComputedStyle(drawn.firstElementChild!).stroke;
  expect(drawn.dataset.file === "readme" && tint.includes("(") && tint !== getComputedStyle(drawn).color, `a README's sign was ${drawn.dataset.file}, drawn in ${tint}`);
  readme.click();
  await until("the file in the middle", () => sideFrontName() === "README.md" && document.querySelector(`${VIEW} .markdown`));
  expect(one<SVGElement>(".kind svg", sideFront()!).dataset.file === "readme", "the file's tab does not carry its sign");
  all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("notes.md"))!.click();
  await until("the note in the middle", () => sideFrontName() === "notes.md");

  // Links: the note that links to it, each place under it with the link marked, and the session whose agent wrote it.
  const tab = (name: string) => sign(name).click();
  tab("links");
  await until("what links to it", () => listed("links") && $("files-tree").offsetParent === null && $("links-file").textContent === "notes.md" && all(".side-row:not(.link-place) .name", $("folder-linked")).map((row) => row.textContent).join() === "README,Alpha" && all(".link-place mark", $("folder-linked")).length >= 2);

  // Changes: Source Control stages a file and takes it out again, as VS Code does, and a file opens as its comparison.
  tab("changes");
  const changed = await until("the changes in the list", () => all(".side-row", $("folder-source")).find((row) => row.textContent?.includes("new.md")));
  expect(!$("source-branch").hidden && $("source-branch").textContent && one(".count", sign("changes")).textContent && $("folder-compare").offsetParent !== null && $("files-fold").offsetParent === null, "the branch, the count or the list's own tool was not shown");
  changed.querySelector<HTMLElement>('.tool[title="Stage changes"]')!.click();
  const staged = await until("the file staged", () => all(".group-head", $("folder-source")).some((head) => head.textContent?.startsWith("Staged Changes")) ? all(".side-row", $("folder-source")).find((row) => row.textContent?.includes("new.md") && row.querySelector('.tool[title="Unstage changes"]')) : undefined);
  staged.querySelector<HTMLElement>('.tool[title="Unstage changes"]')!.click();
  const back = await until("the file unstaged", () => !all(".group-head", $("folder-source")).some((head) => head.textContent?.startsWith("Staged Changes")) ? all(".side-row", $("folder-source")).find((row) => row.textContent?.includes("new.md") && row.querySelector('.tool[title="Stage changes"]')) : undefined);
  back.click();
  await until("the change in the middle", () => sideFrontName() === "new.md" && sideNames() === "README.md,notes.md,new.md");
  tab("files");

  // What the pane's own program shows lands in the middle, the pane working in the folder shown.
  typeIn(term.textarea!, "noema-ade show README.md\r");
  await until("the pane's file in the middle", () => sideFrontName() === "README.md" && screenText(pane).includes("Shown in the side panel."));
  expect(foldered() && sideNames() === "README.md,notes.md,new.md", `the tabs were ${sideNames()}`);

  // The toggle at the window's corner hides the panes and brings them back.
  one(".side-toggle").click();
  await until("the panes hidden", () => !document.body.classList.contains("beside") && getComputedStyle($("shell")).visibility === "hidden" && Math.abs(box($("side")).right - innerWidth) <= 1);
  expect(one(".side-toggle").closest("#side-strip"), "the toggle left the window's corner");
  one(".side-toggle").click();
  await until("the panes back", () => document.body.classList.contains("beside") && laid());

  // Sessions puts the panes back in the middle, with the pane's own panel, which took none of this, and the list that view was left on.
  $("show-shell").click();
  await until("the Sessions view", () => !foldered() && listed("sessions") && Math.abs(box($("shell")).left - box($("list")).right) <= 1 && $("views").dataset.view === "shell");
  expect($("side").hidden && $("list-body").offsetParent !== null, "the side panel or the list did not come back as they were");
  // The map is the sessions' own: it opens from their head, the switch still names Sessions, and its button goes back to the panes.
  $("show-map").click();
  expect($("shell").hidden && $("show-map").classList.contains("on") && $("show-shell").classList.contains("on") && $("views").dataset.view === "shell" && listed("sessions"), "the map did not open as the sessions' own");
  $("show-map").click();
  expect(!$("shell").hidden && !$("show-map").classList.contains("on") && !foldered(), "the map's button did not go back to the panes");
  side();
  expect(sideNames() === "", `the pane's own panel held ${sideNames()}`);
  // Beside the panes the panel has a width of its own, which the same edge drags.
  drag(innerWidth - 600);
  expect(Math.abs(box($("side")).width - 600) < 1, `the edge left the panel ${box($("side")).width} px wide`);
  // The panel, just shown, slides to its place beside the panes.
  await until("the panel beside the panes", () => Math.abs(box($("shell")).right - box($("side")).left) <= 1);
  $("board-edge").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  expect(Math.abs(box($("side")).width - 560) < 1 && getComputedStyle($("board-edge")).display === "block", `a double click left the panel ${box($("side")).width} px wide`);
  side(false);
  expect(getComputedStyle($("board-edge")).display === "none", "the edge stayed with nothing beside the panes");

  // The folder keeps its tabs for the next time, and for the next run where the page can keep anything.
  key("2", { ctrlKey: true, metaKey: true });
  await until("the folder's tabs again", () => foldered() && sideNames() === "README.md,notes.md,new.md");

  // The middle's + starts a shell in the folder shown, and a right click in the tree one where the file lies; each joins the panes at the right.
  const root = $("files-pick").title;
  const beside = panes.length;
  const shells = [
    () => ($("side-add").click(), choose("Terminal")),
    () => {
      all(".side-row", $("files-tree")).find((row) => row.textContent?.includes("README.md"))!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 90, clientY: 200 }));
      choose("Open in Terminal");
    },
  ];
  for (const open of shells) {
    open();
    const shell = await until("the shell", () => (panes.length === beside + 1 && newest().id != null ? newest() : null));
    expect(foldered() && shell.shell && root.endsWith(shell.folder!.replace(/^~/, "")), `the shell opened in ${shell.folder}, not ${root}`);
    one(".close", shell.tab).click();
    await until("the shell closed", () => panes.length === beside);
  }

  // The keys of Sessions turn round with the boards: ⌘P goes to a file of the folder, from a pane too, and ⌥⌘P to a session, showing the dock if it was hidden.
  pane.term.focus();
  const other = sideNames().split(",").find((name) => name !== sideFrontName())!;
  expect(goTo() === `README.md,notes.md,new.md > ${other}` && $("commands-input").placeholder.includes("file"), `in Folders ⌘P offered ${offeredTabs()}`);
  take();
  await until("the folder's other file", () => sideFrontName() === other && $("side").contains(document.activeElement));
  one(".side-toggle").click();
  expect(!state.docked, "the dock did not hide");
  expect(goTo(true) === `${pane.title.textContent} > ${pane.title.textContent}` && $("commands-input").placeholder.includes("session"), `in Folders ⌥⌘P offered ${offeredTabs()}`);
  take();
  await until("the session beside the files", () => foldered() && state.docked && pane.node.contains(document.activeElement));
  // From the monitor, which Folders may be left for, ⌘P comes back to a file.
  key("4", { ctrlKey: true, metaKey: true });
  expect(goTo().startsWith("README.md,notes.md,new.md > "), `on the monitor ⌘P offered ${offeredTabs()}`);
  take();
  await until("the folder's files again", () => foldered() && $("monitor").hidden && sideFrontName() === "README.md");

  // Out of a pane, the keys for tabs are for the folder's own: they cycle them and close the one in front, and the pane stays.
  (document.activeElement as HTMLElement).blur();
  const before = sideFrontName();
  key("]", { code: "BracketRight", shiftKey: true, metaKey: true });
  await until("the next tab of the folder", () => sideFrontName() !== before);
  key("1", { metaKey: true });
  await until("the folder's first tab", () => sideFrontName() === "README.md");
  (document.activeElement as HTMLElement).blur();
  key("w", { metaKey: true });
  await until("the folder's tab closed", () => sideNames() === "notes.md,new.md");
  expect(panes.includes(pane) && foldered(), "⌘W out of a pane closed the pane");
  expect(localStorage.getItem("noema-deck-view") !== "folders" || localStorage.getItem("noema-deck-folders")?.includes("notes.md"), `the folders kept were ${localStorage.getItem("noema-deck-folders")}`);
  while (sideTabs().length) one(".close", sideTabs()[0]).click();
  } finally {
    // The steps that follow start from the Sessions view, with the panes showing.
    if (!document.body.classList.contains("beside")) one(".side-toggle").click();
    $("show-shell").click();
  }
  await until("the Sessions view", () => !foldered());
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("a right click in the tree makes, renames, copies, moves and trashes files, and their tabs follow", async () => {
  const desk = `${state.snapshot.sessions.find((session) => session.folder)?.folder}/desk`;
  await files("create", { path: `${desk}/a.md` });
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  typeIn(newest().term.textarea!, `cd '${desk}' && clear\r`);
  sign("files").click();
  const tree = $("files-tree");
  const names = () => all(".side-row .name", tree).map((node) => node.textContent).join();
  const shows = (wanted: string) => until(() => `the tree ${wanted}, not ${names()}`, () => names() === wanted && !tree.querySelector("input"));
  const on = (name: string) => rightClick(all(".side-row", tree).find((node) => one(".name", node).textContent === name)!);
  const box = () => until("the box for a name", () => tree.querySelector<HTMLInputElement>("input.rename"));
  const give = async (name: string, end = "Enter") => {
    const input = await box();
    expect(document.activeElement === input, "the box for a name did not take the keys");
    input.value = name;
    key(end);
  };
  await until("the folder", () => $("files-pick").title.endsWith("/desk") && names() === "a.md");

  // Beside the rows, the click is on the folder shown.
  rightClick(tree);
  expect(offered() === "New file…,New folder…,Open in Terminal,Show in Finder,Copy path", `beside the rows the menu offered ${offered()}`);
  choose("New folder…");
  await give("Notes");
  await shows("Notes,a.md");
  on("Notes");
  expect(offered() === "New file…,New folder…,Open in Terminal,Show in Finder,Cut,Copy,Duplicate,Copy path,Copy relative path,Rename…,Move to Trash", `a folder's menu offered ${offered()}`);
  // It shows whole, its last item in sight.
  const menu = one(".side-menu");
  expect(menu.scrollHeight <= menu.clientHeight + 1, `the menu cut ${menu.scrollHeight - menu.clientHeight} px off`);
  choose("New file…");
  await give("today.md");
  // It shows unfolded in its folder, and opens to write in.
  await shows("Notes,today.md,a.md");
  await until("the new note's editor", () => sideFrontName() === "today.md" && document.activeElement?.closest(".cm-editor"));
  sideEditor().dispatch({ changes: { from: 0, insert: "Typed" } });

  // A name taken is refused, and stays to be changed; Escape lets it go.
  $("files-add").click();
  expect(offered() === "New file…,New folder…", `the button offered ${offered()}`);
  choose("New file…");
  await give("a.md");
  await until("the refusal", () => toast() === "a.md is already there");
  expect((await box()).value === "a.md", "the name refused was thrown away");
  key("Escape");
  await shows("Notes,today.md,a.md");

  // A folder renamed takes its open file along, with what was typed and not saved.
  on("Notes");
  choose("Rename…");
  await give("Days");
  await shows("Days,today.md,a.md");
  expect(sideNames() === "today.md" && sideFront()!.title.endsWith("/desk/Days/today.md"), `the tab stayed at ${sideFront()?.title}`);
  expect(sideEditor().state.doc.toString() === "Typed", "what was typed was lost");
  sideEditor().focus();
  key("s", { metaKey: true });
  await until("the note saved where it is now", async () => (await onDisk(`${desk}/Days/today.md`).catch(() => "")) === "Typed");

  // Only the name before the ending is picked, and leaving the box takes it.
  on("a.md");
  choose("Rename…");
  const input = await box();
  expect(input.value.slice(input.selectionStart!, input.selectionEnd!) === "a", "the ending was picked too");
  input.value = "b.md";
  input.blur();
  await shows("Days,today.md,b.md");

  // A copy takes a free name; cut and pasted, it moves.
  on("b.md");
  choose("Duplicate");
  await shows("Days,today.md,b copy.md,b.md");
  on("b copy.md");
  choose("Cut");
  expect(all(".side-row.cut .name", tree).map((node) => node.textContent).join() === "b copy.md", "what was cut is not marked");
  on("Days");
  choose("Paste");
  await shows("Days,b copy.md,today.md,b.md");
  on("Days");
  expect(!offered().includes("Paste"), "what was cut was offered again");

  // The Trash takes a folder's tabs too, and Undo puts it back.
  choose("Move to Trash");
  await shows("b.md");
  await until("the note's tab closed", () => sideNames() === "");
  expect(toast() === "Moved Days to the Trash", `the message was ${toast()}`);
  all("button", $("toast"))[0].click();
  await until("the folder back", () => names().startsWith("Days"));
  expect((await onDisk(`${desk}/Days/today.md`)) === "Typed", "the note did not come back whole");
});

test("a right click on a file's tab, or on its row in Open, closes it, the others, those after it, or all", async () => {
  const desk = `${state.snapshot.sessions.find((session) => session.folder)?.folder}/desk`;
  const four = ["1.txt", "2.txt", "3.txt", "4.txt"];
  const open = async () => {
    for (const name of four) if (!sideNames().includes(name)) (rowIn(name).click(), await until(`${name} open`, () => sideFrontName() === name && document.activeElement?.closest(`${VIEW} .cm-editor`)));
  };
  const rowIn = (name: string) => all(".side-row", $("files-tree")).find((node) => one(".name", node).textContent === name)!;
  const tab = (name: string) => sideTabs().find((node) => one(".title", node).textContent === name)!;
  for (const name of four) await files("create", { path: `${desk}/${name}` });
  await until("the files", () => all(".side-row .name", $("files-tree")).some((node) => node.textContent === "4.txt"));
  await open();
  rightClick(tab("2.txt"));
  expect(offered() === "Close,Close others,Close to the right,Close all,Open in Folders,Show in Files,Open in Terminal,Open in its app,Show in Finder,Copy path,Copy relative path", `the tab offered ${offered()}`);
  choose("Close to the right");
  expect(sideNames() === "1.txt,2.txt" && sideFrontName() === "2.txt", `to the right of 2.txt stayed ${sideNames()}, ${sideFrontName()} in front`);
  await open();
  rightClick(all(".side-row", $("files-open")).find((node) => one(".name", node).textContent === "3.txt")!);
  choose("Close others");
  expect(sideNames() === "3.txt" && sideFrontName() === "3.txt", `beside 3.txt stayed ${sideNames()}`);
  rightClick(tab("3.txt"));
  expect(offered().startsWith("Close,Open in Folders"), `the only tab offered ${offered()}`);
  choose("Show in Files");
  await until("its row in the tree", () => document.activeElement === rowIn("3.txt"));
  await open();
  rightClick(tab("1.txt"));
  choose("Close all");
  expect(sideNames() === "", `after Close all stayed ${sideNames()}`);
  sideClear();
  sign("sessions").click();
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
});

test("a file's sign is told by its name: the whole name first, then its longest ending, whatever the case, and a plain file's otherwise", () => {
  const told = ["Cargo.toml", "types.d.ts", "MAIN.RS", ".zshrc", "Makefile", "docs/notes.md", "no.such"].map(fileKind).join();
  expect(told === "cargo,typescript-def,rust,bash,makefile,markdown,_file", `the signs were ${told}`);
});
