// Files that open in no editor: a PDF, a table, a picture and a sound, each in a viewer of its own, and a note that shows them within it.

import { sourceOf } from "../../app/requests";
import { panes, state, timing } from "../../main";
import { $, el } from "../../shared/dom";
import { openTarget } from "../../side/side";
import { before, expect, painted, sleep, test, until } from "../harness";
import { EditorView } from "@codemirror/view";
import { all, choose, dragBy, files, inView, key, newest, newShell, offered, onDisk, one, pinch, press, sideEditor, sideFront, sideFrontName, sideNames, sideTabs, typeIn, VIEW } from "../page";

let work = ""; // The made-up world's folder, whose `shelf` `scripts/test/shelf.mjs` fills.
const copies: string[] = []; // What was copied. The person's own clipboard is left alone.

before(async () => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void copies.push(text) } });
  work = (await until("the sessions", () => state.snapshot.sessions.find((session) => session.folder)))!.folder!;
  newShell();
  await until("a shell", () => panes.at(-1)?.id != null);
  typeIn(newest().term.textarea!, `cd '${work}/shelf' && clear\r`);
  await until("the shell's folder", () => $("files-pick").title.endsWith("/shelf"));
  $("show-folders").click();
  await until("the shelf in the Folders view", () => document.body.classList.contains("foldered") && all(".side-row", $("files-tree")).length > 5);
});

/** Opens a file from the tree. */
async function open(name: string) {
  (await until(`${name} in the tree`, () => all(".side-row", $("files-tree")).find((row) => one(".name", row).textContent === name))).click();
  await until(`${name} in front`, () => sideFrontName() === name);
}
const copied = () => copies.at(-1);
/** Brings the tab of a file that is open forward again. */
async function back(name: string) {
  press(sideTabs().find((tab) => one(".title", tab).textContent === name)!);
  await until(`${name} again`, () => sideFrontName() === name);
}
/** A button in the corner of the file in front. */
const tool = (label: string) => inView<HTMLButtonElement>(`.file-tools [aria-label="${label}"]`);
/** Pinches as `pinch` does, but what it stretches is drawn anew only once it ends, however slow the machine is to show it. */
function hold(...on: Parameters<typeof pinch>) {
  const { rest } = timing;
  timing.rest = 60000;
  const grip = pinch(...on);
  return { ...grip, end: () => ((timing.rest = rest), grip.end()) };
}
/** What the menu under More says, each choice that is on with a star. */
function more() {
  tool("More").click();
  return all(".side-menu .item").map((item) => `${item.classList.contains("on") || item.getAttribute("aria-checked") === "true" ? "*" : ""}${one(".label", item).textContent}`).join();
}
const rightClickAt = (node: Element) => {
  const { left, top, width, height } = node.getBoundingClientRect();
  node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left + width / 2, clientY: top + height / 2 }));
};
/** Finds `text` in the file in front, by the bar its keys open, and answers what the bar says of it. */
async function find(text: string) {
  key("f", { metaKey: true });
  const input = await until("the find bar", () => document.querySelector<HTMLInputElement>(`${VIEW} .find:not([hidden]) input`));
  input.value = text;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  return until(`what was found of ${text}`, () => inView(".find .count").textContent);
}

// PDFs

const pageAt = (number: number) => inView(`.page[data-page-number="${number}"]`);
/** The text of a page, once it is drawn. */
const textOf = (number: number) => document.querySelector(`${VIEW} .page[data-page-number="${number}"] .textLayer`)?.textContent ?? "";
/** The page the corner says it is at, and the one that is at the top of the view. */
const numbered = () => document.querySelector<HTMLInputElement>(`${VIEW} .pages input`)?.value; // None until the PDF is read.
const atTop = () => all(`${VIEW} .pdfViewer .page`).find((page) => page.getBoundingClientRect().bottom > inView(".pdf-box").getBoundingClientRect().top + 1)!.dataset.pageNumber;
async function goTo(page: string) {
  inView(".pages input").focus();
  inView<HTMLInputElement>(".pages input").value = page;
  key("Enter");
  await until(`page ${page}`, () => numbered() === page && textOf(Number(page)).includes(`Page ${page} of`));
}

test("a PDF opens at its first page, goes to one by its number, its outline or a link, and back, and opens again where it was left", async () => {
  await open("paper.pdf");
  await until("the first page", () => textOf(1).includes("Page 1 of the paper"));
  expect(document.activeElement === inView(".pdf-box"), "the PDF did not take the keys");
  expect(numbered() === "1" && inView(".pages").textContent === "/ 12" && tool("Back to where you were").hidden, `the corner said ${numbered()} ${inView(".pages").textContent}`);
  await goTo("5");
  expect(atTop() === "5" && document.activeElement === inView(".pdf-box"), `page ${atTop()} came to the top, with the keys on ${document.activeElement?.className}`);
  tool("Back to where you were").click();
  await until("the first page again", () => atTop() === "1" && tool("Back to where you were").hidden);

  await until("the outline", () => !tool("Outline").hidden);
  tool("Outline").click();
  expect(offered() === "Opening,Middle,A closer look,An aside,Ending", `the outline read ${offered()}`);
  choose("An aside");
  await until("the heading's page", () => atTop() === "7");
  tool("Back to where you were").click();

  // A web address opens in the browser, and a place in the PDF here.
  const [ending, site] = await until("the first page's links", () => {
    const links = all("a", pageAt(1));
    return links.length === 2 ? links : null;
  });
  site.click();
  await until("the web address opened", async () => (await onDisk(`${work}/opened`).catch(() => ""))?.includes("https://example.com/"));
  ending.click();
  await until("the last page", () => numbered() === "12");

  await goTo("9");
  inView(".pdf-box").scrollTop += 90;
  const left = inView(".pdf-box").scrollTop;
  await painted();
  await painted();
  one(".close", sideFront()!).click();
  await until("the tab closed", () => sideNames() === "");
  await open("paper.pdf");
  await until("the page it was left at", () => textOf(9).includes("Page 9 of"));
  expect(Math.abs(inView(".pdf-box").scrollTop - left) <= 2, `it was left at ${left} px, and opened at ${inView(".pdf-box").scrollTop}`);
});

test("a PDF's text is found over the ends of its lines, copies as a quotation that links to its page, and shows larger, whole or at its own size", async () => {
  await goTo("1");
  const first = await find("broken");
  await until("all that is found", () => inView(".find .count").textContent === "1/12").catch((error) => {
    throw new Error(`${error.message}: ${first}, then ${inView(".find .count").textContent}`);
  });
  key("Enter");
  await until("the next one", () => inView(".find .count").textContent === "2/12" && pageAt(2).querySelector(".highlight.selected"));
  // A capital asks for one.
  await find("Broken");
  await until("nothing", () => inView(".find .count").textContent === "No results");
  key("Escape");
  await until("the marks gone", () => !document.querySelector(`${VIEW} .highlight`));
  expect(inView(".find").hidden && document.activeElement === inView(".pdf-box"), "Escape did not close the bar and give back the keys");

  await goTo("3");
  const lines = all(".textLayer span", pageAt(3)).filter((line) => /bro-|ken over/.test(line.textContent ?? ""));
  getSelection()!.setBaseAndExtent(lines[0].firstChild!, 0, lines[1].firstChild!, lines[1].textContent!.length);
  rightClickAt(lines[0]);
  expect(offered() === "Copy,Copy as quote,Copy link to this page", `the PDF offered ${offered()}`);
  choose("Copy as quote");
  expect(copied() === "> A line that is broken over two lines.\n>\n> [[paper.pdf#page=3|paper, page 3]]\n", `the quotation read ${JSON.stringify(copied())}`);
  // What is selected in a chat beside it is not its to quote.
  const elsewhere = document.body.appendChild(el("p", { className: "markdown", textContent: "Said in a chat." }));
  getSelection()!.selectAllChildren(elsewhere);
  expect(String(getSelection()).trim() === "Said in a chat.", `what was selected elsewhere read ${getSelection()}`);
  rightClickAt(pageAt(3));
  expect(offered() === "Copy link to this page", `with text selected elsewhere the PDF offered ${offered()}`);
  choose("Copy link to this page");
  expect(copied() === "[[paper.pdf#page=3]]", `the link read ${copied()}`);
  elsewhere.remove();

  const wide = () => Math.round(pageAt(3).getBoundingClientRect().width);
  const before = wide();
  tool("Larger").click();
  await until("a larger page", () => wide() > before);
  expect(more() === "Fit width,Fit page,Actual size,Match the theme,Open in its own app", "More offered other choices");
  choose("Fit page");
  await until("the whole page", () => pageAt(3).getBoundingClientRect().height <= inView(".pdf-box").clientHeight && atTop() === "3");
  expect(more().includes("*Fit page"), "More does not say which size is on");
  choose("Actual size");
  // Its 300 points are 400 of the screen's pixels.
  await until("its own size", () => wide() === 400);

  // A pinch stretches the pages as they are drawn, about the point under it, and draws them again where they came to.
  const box = inView(".pdf-box").getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  const under = () => {
    const page = all(`${VIEW} .pdfViewer .page`).find((page) => page.getBoundingClientRect().bottom > at.clientY)!;
    const { top, height } = page.getBoundingClientRect();
    return Number(page.dataset.pageNumber) + (at.clientY - top) / height;
  };
  const held = under();
  const grip = hold(inView(".pdf-box"), at);
  grip.to(1.5);
  grip.to(2);
  await until("the pages stretched", () => wide() === 800);
  const laid = pageAt(3).offsetWidth;
  const stretched = under();
  grip.end();
  await until("the pages drawn at that size", () => pageAt(3).offsetWidth === 800);
  expect(laid === 400, `the pages were laid out again while they were pinched, ${laid} wide`);
  expect(Math.abs(stretched - held) < 0.01 && Math.abs(under() - held) < 0.01, `${held} was under the fingers, then ${stretched}, and ${under()} once drawn`);

  // Put out of sight before it is drawn again, it is where it was as it comes back.
  tool("Smaller").click();
  await painted();
  const [small, place] = [wide(), under()];
  const paper = sideFront()!;
  await open("table.csv");
  await sleep(300);
  press(paper);
  await until("the PDF drawn at that size", () => sideFrontName() === "paper.pdf" && Math.abs(pageAt(3).offsetWidth - small) <= 1);
  expect(small < 800 && Math.abs(under() - place) < 0.02, `${place} was in the middle of a PDF put out of sight, and ${under()} as it came back`);
  one(".close", sideTabs().find((tab) => one(".title", tab).textContent === "table.csv")!).click();
});

test("a locked PDF opens with its password, one that is damaged says so, and one that is built again keeps its place", async () => {
  await open("locked.pdf");
  const form = () => document.querySelector<HTMLFormElement>(`${VIEW} .pdf-lock`);
  const give = async (password: string) => {
    const input = one("input", (await until("the question for a password", form))!);
    expect(document.activeElement === input, "the password's field did not take the keys");
    input.value = password;
    form()!.requestSubmit();
  };
  await give("guess");
  await until("the refusal", () => form()?.textContent?.includes("does not open it"));
  await give("open sesame");
  await until("its page", () => !form() && textOf(1).includes("Kept from others"));

  await open("broken.pdf");
  await until("what is wrong", () => inView(".doc").textContent?.includes("This PDF is damaged.") && inView(".doc button").textContent === "Open in its app");

  await open("paper.pdf");
  await until("where it was", () => textOf(3).includes("Page 3 of the paper"));
  const path = `${work}/shelf/paper.pdf`;
  const was = await (await fetch(sourceOf((await files("read", { path })).file!.address!))).text();
  const { fetch: sent } = window;
  const asked: string[] = [];
  window.fetch = (to, request) => (asked.push(String(to)), sent(to, request));
  try {
    const half = "%PDF-1.4\nhalf of it";
    await files("write", { path, text: half, force: true });
    await until("the half that is written read", () => asked.some((to) => to.includes(`-${half.length}/`)), 15000);
  } finally {
    window.fetch = sent;
  }
  await sleep(300);
  expect(textOf(3).includes("Page 3 of the paper"), `a PDF half written showed "${inView(".doc").textContent?.slice(0, 80)}"`);
  await files("write", { path, text: was.replaceAll("of the paper", "of the draft"), force: true });
  await until("the new pages", () => textOf(3).includes("Page 3 of the draft"), 15000);
  expect(atTop() === "3" && all(`${VIEW} .pdf`).length === 1, `the new one shows page ${atTop()}`);
});

test("a PDF that takes long to read holds up nothing: the panel goes on seeing what changes, and whoever opened it hears once its tab closes", async () => {
  const { fetch: sent } = window;
  // No part of it is ever answered.
  window.fetch = (to, request) => (String(to).endsWith("/locked.pdf") ? new Promise(() => {}) : sent(to, request));
  const seen = async (name: string) => {
    await files("create", { path: `${work}/shelf/${name}` });
    await until(`${name} in the tree`, () => all(".side-row .name", $("files-tree")).some((node) => node.textContent === name));
  };
  try {
    one(".close", sideTabs().find((tab) => one(".title", tab).textContent === "locked.pdf")!).click();
    let told = false;
    openTarget(`${work}/shelf/locked.pdf`).then(() => (told = true));
    await until("its tab", () => sideFrontName() === "locked.pdf" && document.querySelector(`${VIEW} .pdf`));
    // A look that began before the tab came forward may see the first.
    await seen("one.txt");
    await seen("two.txt");
    expect(!told, "it was said to be open before any of it was read");
    one(".close", sideFront()!).click();
    await until("the end of the wait for it", () => told);
    await seen("three.txt");
  } finally {
    window.fetch = sent;
  }
});

// Tables

test("a CSV opens as a table whose heads stay in sight, finds a value far down, shows one cut short in full, copies a row, and turns to its source and back where it was", async () => {
  await open("table.csv");
  const words = (row: Element) => all(".cell", row).map((cell) => cell.textContent).join("|");
  const rows = () => all(`${VIEW} .csv .rows .row`);
  await until("its rows", () => rows().length > 5);
  const first = rows().slice(0, 4).map(words).join(" / ");
  expect(words(inView(".csv .head .row")) === "name|year|cost" && first === 'Lamp, brass|1931|12.5 / The "good" chair|1954| / Two|| / In two\nlines|2001|-3', `the table began ${first}`);
  expect(rows().length < 100 && inView(".viewer-tools .size").textContent === `${(2005).toLocaleString()} rows`, `${rows().length} rows were drawn, of ${inView(".viewer-tools .size").textContent}`);

  const long = all(".cell", rows()[4])[0];
  long.click();
  await until("the value in full", () => document.querySelector(`${VIEW} .csv .whole`)?.textContent?.endsWith("A long tale. The end."));
  key("Escape");
  await until("the table again", () => !document.querySelector(`${VIEW} .csv .whole`) && document.activeElement === inView(".csv-box"));
  rightClickAt(all(".cell", rows()[1])[0]);
  expect(offered() === "Copy value,Copy row", `a cell offered ${offered()}`);
  choose("Copy value");
  expect(copied() === 'The "good" chair', `the value copied was ${copied()}`);
  rightClickAt(all(".cell", rows()[1])[0]);
  choose("Copy row");
  expect(copied() === '"The ""good"" chair",1954,', `the row copied was ${copied()}`);

  expect((await find("item 1500")) === "1/1", `the bar said ${inView(".find .count").textContent}`);
  const on = await until("the value found", () => document.querySelector<HTMLElement>(`${VIEW} .cell.found.on`));
  const [cell, head, box] = [on, inView(".csv .head"), inView(".csv-box")].map((node) => node.getBoundingClientRect());
  expect(on.textContent === "Item 1500" && cell.top >= head.bottom && cell.bottom <= box.bottom && Math.abs(head.top - box.top) < 1, `${on.textContent} was brought to ${cell.top}, under heads at ${head.top}`);
  key("Escape");
  const top = words(rows().find((row) => row.getBoundingClientRect().top >= inView(".csv .head").getBoundingClientRect().bottom - 1)!);
  key("e", { metaKey: true });
  await until("its source", () => document.querySelector(`${VIEW} .cm-editor`));
  const line = () => sideEditor().state.doc.lineAt(sideEditor().state.selection.main.head).text;
  await until(() => `the row at the top, ${top}, not ${line()}`, () => line().replaceAll(",", "|") === top);
  sideEditor().focus();
  key("e", { metaKey: true });
  await until("the table where it was", () => document.querySelector(`${VIEW} .csv .row.gone`) && words(inView(".csv .row.gone")) === top);
});

// Pictures and sound

test("a picture fits its tab until a click shows it at its own size where it was clicked, a drawing turns to its source and back, and a sound is ready to play", async () => {
  await open("drawing.svg");
  const picture = async () => {
    const image = await until("the picture", () => document.querySelector<HTMLImageElement>(`${VIEW} .picture img`));
    await until("its size", () => inView(".file-tools .size").textContent === "3000 × 1500");
    return image;
  };
  const image = await picture();
  const box = inView(".picture");
  const [small, room] = [image.getBoundingClientRect(), box.getBoundingClientRect()];
  expect(small.width < room.width && small.width > room.width / 2, `a picture of 3000 pixels shows ${small.width} wide in ${room.width}`);
  const at = { clientX: small.left + small.width * 0.75, clientY: small.top + small.height * 0.5 };
  image.dispatchEvent(new MouseEvent("click", { bubbles: true, ...at }));
  const large = image.getBoundingClientRect();
  expect(large.width === 3000 && Math.abs((at.clientX - large.left) / large.width - 0.75) < 0.01, `a click showed it ${large.width} wide, with ${(at.clientX - large.left) / large.width} of it under the pointer`);
  image.dispatchEvent(new MouseEvent("click", { bubbles: true, ...at }));
  expect(Math.abs(image.getBoundingClientRect().width - small.width) < 1, "a second click did not fit it to the tab again");

  // A pinch stretches it about the point under it, and it is drawn again in that place. Then it is dragged about, which is no click.
  const grip = hold(box, at);
  grip.to(1.5);
  await until("the picture stretched", () => Math.abs(image.getBoundingClientRect().width - small.width * 1.5) < 1);
  box.style.paddingRight = "1px"; // Its box told of another size, as by a scroll bar, the pinch goes on.
  await painted();
  const share = () => (at.clientX - image.getBoundingClientRect().left) / image.getBoundingClientRect().width;
  const [laid, stretched] = [image.offsetWidth, share()];
  box.style.paddingRight = "";
  grip.end();
  await until("the picture drawn at that size", () => Math.abs(image.offsetWidth - small.width * 1.5) <= 1);
  expect(Math.abs(laid - small.width) <= 1, `the picture was laid out again while it was pinched, ${laid} wide`);
  expect(Math.abs(stretched - 0.75) < 0.01 && Math.abs(share() - 0.75) < 0.01, `${stretched} of it was under the fingers, and ${share()} once drawn`);
  const was = image.getBoundingClientRect();
  dragBy(box, [40, 0]);
  const is = image.getBoundingClientRect();
  expect(is.left - was.left === 40 && is.width === was.width, `dragged 40 px, it moved by ${is.left - was.left} and was ${is.width} wide, from ${was.width}`);
  image.dispatchEvent(new MouseEvent("click", { bubbles: true, ...at }));
  await until("the picture fitted again", () => Math.abs(image.getBoundingClientRect().width - small.width) < 1);
  tool("Source").click();
  await until("its source", () => document.querySelector(`${VIEW} .cm-editor`) && sideEditor().state.doc.toString().startsWith("<svg"));
  tool("Preview").click();
  await picture();

  await open("tone.wav");
  const sound = await until("the player", () => document.querySelector<HTMLAudioElement>(`${VIEW} .player audio`));
  await until("the sound", () => sound.readyState >= 1);
  expect(Math.abs(sound.duration - 1) < 0.1 && inView(".player").textContent === "tone.wav", `a sound of a second is ${sound.duration} s long`);
  while (sideTabs().length) one(".close", sideTabs()[0]).click();
});

// Within a note

const embeds = (within = one(VIEW)) => all(".embedded", within);
/** Whether the heading `text` of the note in front is at the top of the view: its own, not one in a note that it shows. */
const headed = (text: string) => all(`${VIEW} .preview > .markdown > h2`).some((head) => head.textContent === text && Math.abs(head.getBoundingClientRect().top - inView(".preview").getBoundingClientRect().top) < 30);
/** What a note shows within it, each by its kind and its words. */
const told = () => embeds().map((embed) => `${embed.dataset.kind || "link"}: ${embed.innerText.trim().replace(/\s+/g, " ")}`);

test("a note shows a picture, a PDF's page, a sound and another note's section within it, and its links open where they lead", async () => {
  await open("note.md");
  const note = await until("the note", () => document.querySelector<HTMLElement>(`${VIEW} .preview > .markdown`));
  await until("its picture", () => note.querySelector("img")?.naturalWidth === 3000);
  expect(note.querySelector("img")!.getBoundingClientRect().width === 80, "the picture did not take the width it was given");
  const shows = [
    "pdf: paper.pdf, page 2",
    "audio: A tone",
    "note: part Wanted The wanted words, with a note.1 Under it What lies under. The note itself. ↩",
    "note: part After What comes after. note",
    "link: note", // The note in a note it shows itself, which would go on without end.
    "pdf: This PDF is locked. locked.pdf",
    "link: table.csv",
    "link: gone",
  ];
  await until("the PDF's page", () => note.querySelector(".pdf-page canvas"));
  // Each is shown as it comes near.
  await until(() => `what the note shows, not ${JSON.stringify(told())}`, () => (embeds().at(-1)!.scrollIntoView({ block: "end" }), told().join() === shows.join()));
  inView(".preview").scrollTop = 0;
  await painted();

  // The heading is the note's own, though one within it that comes before has its name.
  tool("More").click();
  choose("Outline");
  await until("the outline", () => offered() === "The note,Wanted");
  choose("Wanted");
  await until("the note's own heading", () => headed("Wanted"));

  const follow = (words: string) => all("a", note).find((link) => link.textContent === words)!.click();
  follow("page 8");
  await until("the page linked to", () => sideFrontName() === "paper.pdf" && numbered() === "8");
  await back("note.md");
  one(".pdf-page", note).click();
  await until("the page shown", () => sideFrontName() === "paper.pdf" && numbered() === "2");
  for (const [words, heading] of [["a section", "Wanted"], ["another", "After"]]) {
    await back("note.md");
    follow(words);
    await until(`${heading} in the other note`, () => sideFrontName() === "part.md" && headed(heading));
  }
  await back("note.md");
});

test("a long note read from its end up stays where it is read while the pages above load", async () => {
  await open("long.md");
  await until("the note", () => document.querySelector(`${VIEW} .preview > .markdown`));
  const box = inView(".preview");
  const lines = all("p", box).filter((line) => !line.querySelector(".embedded"));
  box.scrollTop = box.scrollHeight;
  await painted();
  const [end, tall] = [box.scrollTop, box.scrollHeight];
  while (box.scrollTop > 0) {
    const line = lines.find((line) => line.getBoundingClientRect().top > box.getBoundingClientRect().top + 40)!;
    const was = line.getBoundingClientRect().top;
    const by = Math.min(80, box.scrollTop);
    box.scrollTop -= by;
    await painted();
    const moved = line.getBoundingClientRect().top - was;
    expect(Math.abs(moved - by) < 2, `at ${box.scrollTop} of ${end}, a step of ${by} px moved the line read by ${moved}`);
  }
  expect(box.scrollHeight > tall + 1500, `the pages did not load on the way: ${tall} px became ${box.scrollHeight}`);
  await back("note.md");
});

test("what a note shows within it follows its file, in the note as it reads and in Live preview, and what is at the top stays there from one to the other", async () => {
  const path = `${work}/shelf/part.md`;
  const text = (await onDisk(path))!;
  const page = inView(".preview > .markdown");
  await files("write", { path, text: text.replace("The wanted words", "The changed words"), force: true });
  await until("the new words", () => told()[2]?.includes("The changed words"), 15000);
  expect(inView(".preview > .markdown") === page, "the whole note was drawn again");

  // All that is shown above the heading loads anew in the editor, and the heading stays.
  one(`${VIEW} .preview > .markdown > h2`).scrollIntoView();
  tool("Live preview").click();
  const line = (text: string) => all(`${VIEW} .cm-line`).find((line) => line.textContent === text);
  const below = (node: Element) => node.getBoundingClientRect().top - inView(".cm-scroller").getBoundingClientRect().top;
  await until("the same shown there", () => document.querySelector(`${VIEW} .cm-editor`) && told().join().includes("The changed words"));
  await until("the heading at the top", () => line("Wanted") && Math.abs(below(line("Wanted")!)) < 10);

  await files("write", { path, text, force: true });
  await until("the words put back", () => told().join().includes("The wanted words"), 15000);

  // A click lands where it points though what is shown above has just grown by itself, as a picture does once it is read.
  const own = sideEditor().state.doc.toString().indexOf("## Wanted");
  sideEditor().dispatch({ selection: { anchor: own }, effects: EditorView.scrollIntoView(own, { y: "center" }) });
  const heading = await until("the heading further down", () => line("## Wanted"));
  await sleep(100); // The editor measures as it scrolls too.
  const was = below(heading);
  const grown = document.head.appendChild(el("style", { textContent: ".cm-md-embed > .embedded { padding-bottom: 90px; }" }));
  await until("the notes above grown", () => below(heading) > was + 50);
  await painted();
  await painted();
  const { left, top, height } = heading.getBoundingClientRect();
  expect(sideEditor().posAtCoords({ x: left + 1, y: top + height / 2 }) === own, "the editor takes a place under what it shows for another");
  grown.remove();

  sideEditor().dispatch({ effects: EditorView.scrollIntoView(own, { y: "start", yMargin: 0 }) });
  await painted();
  tool("Preview").click();
  await until("the heading at the top of the note as it reads", () => headed("Wanted"));
  while (sideTabs().length) one(".close", sideTabs()[0]).click();
});
