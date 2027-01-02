// A PDF, drawn by PDF.js: its pages one under another, with text to select
// and find, its outline and links, and a size that fits the tab. It opens
// where it was left.

import { AnnotationEditorType, AnnotationMode, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
// It takes the module above from the page as it loads, so it comes after it.
import { EventBus, FindState, PDFFindController, PDFLinkService, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { icon } from "../app/icons";
import { button, el } from "../shared/dom";
import { cased, findBar } from "../shared/find";
import { menu, menuGroups, menuItem } from "../shared/menu";
import { nameOf } from "../shared/path";
import { data, matched, matchTheme, open } from "./pdf-file";
import { keepPlace, type Place, placeOf, type Zoom } from "./places";
import { middleOf, pinches, type Point, stretches } from "./stretch";
import { type Heading, outlineMenu, type Source, type Viewer } from "./viewer";

const EDGE = 10; // The room left around a page that fits the tab, in pixels.
const WIDEST = 1.5; // How large a page grows by itself to fill a wide tab.
const LEVELS = [0.25, 0.33, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 6, 8];

/** Follows a PDF's links: a place in it by `jump`, which can be come back from, and an address in the browser. */
class Links extends PDFLinkService {
  readonly #jump: (go: () => void) => void;
  readonly #back: () => void;
  readonly #web: (address: string) => void;

  constructor(eventBus: EventBus, jump: (go: () => void) => void, back: () => void, web: (address: string) => void) {
    super({ eventBus });
    this.#jump = jump;
    this.#back = back;
    this.#web = web;
  }

  // PDF.js's own gives the page it goes to the keys whenever that is drawn next, even once the person works elsewhere.
  override async goToDestination(to: string | unknown[]) {
    const pdf: PDFDocumentProxy | null = this.pdfDocument;
    const place = typeof to === "string" ? await pdf?.getDestination(to) : await to;
    const at = place?.[0];
    if (!pdf || !place || at === undefined) return;
    const page = typeof at === "number" ? at + 1 : (pdf.cachedPageNumber(at as never) ?? (await pdf.getPageIndex(at as never)) + 1);
    if (pdf === this.pdfDocument) this.#jump(() => this.pdfViewer.scrollPageIntoView({ pageNumber: page, destArray: place, ignoreDestinationZoom: true }));
  }

  override addLinkAttributes(link: HTMLAnchorElement, address: string) {
    link.href = link.title = address;
    link.onclick = () => (this.#web(address), false);
  }

  override executeNamedAction(action: string) {
    if (action === "GoBack") this.#back();
    else super.executeNamedAction(action);
  }
}

/** The headings of a PDF's outline, each under the one it belongs to. */
async function headingsOf(pdf: PDFDocumentProxy, links: Links) {
  type Entries = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>;
  const list = (entries: Entries, level: number): Heading[] =>
    entries.flatMap(({ title, dest, items }) => [{ text: title.trim() || "Untitled", level, go: () => dest && links.goToDestination(dest) }, ...list(items as Entries, level + 1)]);
  return list((await pdf.getOutline().catch(() => null)) ?? [], 1);
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;

/** Text selected in a PDF as one paragraph: its lines joined, a word broken over two made whole, and no space put between Chinese or Japanese letters. */
export const joined = (text: string) =>
  text
    .replace(/(\p{Ll})[-\u00ad\u2010]\s*\n\s*(?=\p{Ll})/gu, "$1")
    .replace(/\s*\n\s*/g, (gap, at: number) => (CJK.test(text[at - 1] ?? "") && CJK.test(text[at + gap.length] ?? "") ? "" : " "))
    .trim();

/** Shows the PDF that `source` names. */
export function pdf(source: Source): Viewer {
  const over = new AbortController(); // Told once the tab lets go of it.
  const sheet = el("div", { className: "pdfViewer" });
  const box = el("div", { className: "pdf-box", tabIndex: -1 }, el("div", {}, sheet));
  const bus = new EventBus();
  const links = new Links(bus, jump, goBack, source.web);
  const viewer = new PDFViewer({
    container: box,
    viewer: sheet,
    eventBus: bus,
    linkService: links,
    findController: new PDFFindController({ eventBus: bus, linkService: links, delay: 120 }),
    annotationMode: AnnotationMode.ENABLE,
    annotationEditorMode: AnnotationEditorType.DISABLE,
    imageResourcesPath: data("images"),
  });
  links.setViewer(viewer);
  const [ready, drawn] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];

  // Where it is

  const left = placeOf(source.path());
  let zoom: Zoom = left?.zoom ?? "auto";
  let at: Place | null = null; // Where it is now, once it has been laid out in a tab with a size.
  let start = source.at || !left ? headOf(source.at ?? 1) : left;
  const trail: Place[] = []; // Where each jump was made from, to go back to.

  function headOf(page: number): Place {
    return { page, left: 0, top: null, zoom };
  }

  function goTo({ page, left, top }: Place) {
    const pageNumber = Math.max(1, Math.min(page, viewer.pagesCount));
    viewer.scrollPageIntoView({ pageNumber, destArray: [null, { name: "XYZ" }, left, top, null], allowNegativeOffset: true });
    if (top === null) box.scrollTop -= EDGE;
    viewer.update(); // By itself it learns of this with the next frame, and until then sizes the pages about where it was.
  }

  /** Goes elsewhere in the PDF, to come back from. */
  function jump(go: () => void) {
    if (at) trail.push(at);
    go();
    back.hidden = !trail.length;
  }

  function goBack() {
    const from = trail.pop();
    if (from) goTo(from);
    back.hidden = !trail.length;
  }

  const save = () => at && keepPlace(source.path(), { ...at, zoom });

  // How large

  /** The scale `wanted` comes to on the page in view, in the tab as large as it is. */
  function scaleOf(wanted: Zoom) {
    if (typeof wanted === "number") return wanted;
    const page = viewer.getPageView(viewer.currentPageNumber - 1);
    const wide = ((box.clientWidth - 2 * EDGE) * page.scale) / page.width;
    if (wanted === "width") return wide;
    return Math.min(wide, wanted === "auto" ? WIDEST : ((box.clientHeight - 2 * EDGE) * page.scale) / page.height);
  }

  const sizing = stretches({
    box,
    sheet,
    column: true,
    edge: 0,
    part: pageAt,
    laid: () => viewer.currentScale,
    lay: (scale) => (viewer.currentScale = scale),
  });

  /** The page at a point of the window, or else the nearest. */
  function pageAt({ clientY }: Point) {
    let at = viewer.currentPageNumber - 1;
    const page = (by = 0): HTMLElement | undefined => viewer.getPageView(at + by)?.div;
    while (page(1) && page()!.getBoundingClientRect().bottom < clientY) at++;
    while (page(-1) && page()!.getBoundingClientRect().top > clientY) at--;
    return page()!;
  }

  /** Sizes the pages at once, keeping what is at the top. */
  function resize(wanted: Zoom) {
    zoom = wanted;
    sizing.jump(scaleOf(wanted), middleOf(box, "top"));
    save();
  }

  /** Stretches the pages about the point `at`, to be drawn again once they rest. */
  function stretch(scale: number, at: Point) {
    zoom = Math.max(LEVELS[0], Math.min(scale, LEVELS.at(-1)!));
    sizing.stretch(zoom, at);
  }

  /** Sizes them one step larger or smaller, about the middle of the tab. */
  function step(by: 1 | -1) {
    const next = by > 0 ? LEVELS.find((level) => level > sizing.shown() * 1.02) : LEVELS.findLast((level) => level < sizing.shown() * 0.98);
    if (next) stretch(next, middleOf(box));
  }

  pinches(box, sizing.shown, stretch, sizing.rest);

  // Laying it out

  /** Puts the pages where they were left, once they are known and the tab has a size. */
  function settle() {
    if (at || !viewer.pagesCount || !box.clientWidth) return;
    viewer.currentScale = scaleOf(zoom);
    at = start;
    goTo(start);
    const top = box.scrollTop;
    // Pages of other sizes than the first are known a moment later, and may move the rest.
    bus.on("pagesloaded", () => !viewer.hasEqualPageSizes && box.scrollTop === top && goTo(start));
  }

  bus.on("pagesinit", () => {
    settle();
    tools.hidden = false;
    of.textContent = `/ ${viewer.pagesCount}`;
    number.style.width = `${String(viewer.pagesCount).length + 1}ch`;
    ready.resolve();
  });
  bus.on("pagerendered", () => drawn.resolve());
  bus.on("updateviewarea", ({ location }: { location: { pageNumber: number; left: number; top: number } }) => {
    if (!at) return;
    at = { page: location.pageNumber, left: Math.round(location.left), top: Math.round(location.top), zoom };
    save();
  });

  const watched = new ResizeObserver(() => {
    if (!box.clientWidth) {
      // Out of sight, it keeps only the pages it will show first: each takes megabytes.
      for (const page of viewer.getCachedPageViews()) if (Math.abs(page.id - viewer.currentPageNumber) > 1) page.destroy();
    } else if (!at) settle();
    else if (typeof zoom === "number") (sizing.seen(), viewer.update());
    else sizing.stretch(scaleOf(zoom), middleOf(box, "top"), true);
  });
  watched.observe(box);
  /** Draws the pages again as sharp as the screen, once the window moves to another or the page's zoom changes. */
  const sharpen = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => (viewer.refresh(), sharpen()), { once: true, signal: over.signal });
  sharpen();

  // Its controls

  const number = el("input", { className: "page", type: "text", inputMode: "numeric", value: "1", spellcheck: false, autocomplete: "off" });
  number.setAttribute("aria-label", "Page");
  const of = el("span");
  const shown = () => (number.value = String(viewer.currentPageNumber));
  bus.on("pagechanging", () => document.activeElement !== number && shown());
  number.addEventListener("focus", () => number.select());
  number.addEventListener("blur", shown);
  number.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    const page = Number(number.value);
    if (event.key === "Enter" && Number.isInteger(page) && page > 0) jump(() => goTo(headOf(page)));
    focus();
  });

  const bar = findBar({
    label: "Find in the PDF",
    seek(by, typed) {
      const query = bar.input.value;
      bus.dispatch("find", { source: bar, type: typed ? "" : "again", query, caseSensitive: cased(query), entireWord: false, highlightAll: true, findPrevious: by < 0, matchDiacritics: false });
      if (!query) bar.tell(0, 0);
    },
    closed() {
      bus.dispatch("findbarclose", { source: bar });
      focus();
    },
  });
  type Found = { state?: number; matchesCount: { current: number; total: number } };
  const tell = ({ state, matchesCount: { current, total } }: Found) => (total || state === FindState.NOT_FOUND) && bar.tell(current, total);
  bus.on("updatefindmatchescount", tell);
  bus.on("updatefindcontrolstate", tell);

  let headings: Heading[] = [];
  const back = button("tool", icon("back"), "Back to where you were", goBack);
  const outline = button("tool", icon("outline"), "Outline", () => outlineMenu(outline, headings));
  const tools = el(
    "span",
    { className: "viewer-tools" },
    back,
    outline,
    el("label", { className: "pages", title: "Page" }, number, of),
    button("tool", icon("minus"), "Smaller", () => step(-1)),
    button("tool", icon("add"), "Larger", () => step(1)),
    button("tool", icon("search"), "Find", () => bar.open()),
  );
  // Each shows once there is something for it to do.
  tools.hidden = back.hidden = outline.hidden = true;

  /** What a right click offers: what is selected, as it is or as a quotation, and a link to the page, both as notes hold them. */
  box.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const selection = getSelection();
    const said = String(selection);
    // What is selected elsewhere in the window is not from this PDF.
    const range = said.trim() && box.contains(selection!.anchorNode) ? selection!.getRangeAt(0) : null;
    const pageOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(".page")?.dataset.pageNumber;
    const name = nameOf(source.path());
    const link = (page: string, words = "") => `[[${name}#page=${page}${words}]]`;
    const here = pageOf(event.target as Node) ?? String(viewer.currentPageNumber);
    const from = (range && pageOf(range.startContainer)) ?? here;
    menu(box, menuGroups(
      range ? [
        menuItem("Copy", () => source.copy(said)),
        menuItem("Copy as quote", () => source.copy(`> ${joined(said)}\n>\n> ${link(from, `|${name.replace(/\.pdf$/i, "")}, page ${from}`)}\n`)),
      ] : [],
      [menuItem("Copy link to this page", () => source.copy(link(here)))],
    ), { x: event.clientX, y: event.clientY });
    // WebKit lets go of what is selected as the menu takes the keys.
    if (range) selection!.addRange(range);
  });
  // A middle click would open a link in a window of its own.
  box.addEventListener("auxclick", (event) => (event.target as Element).closest("a") && event.preventDefault());

  const node = el("div", { className: "pdf" }, box, bar.node);
  const focus = () => (node.querySelector<HTMLElement>(".pdf-lock input") ?? box).focus({ preventScroll: true });

  /** Asks for the password of a locked PDF, in its place. */
  function locked(give: (password: string) => void, wrong: boolean) {
    const input = el("input", { type: "password", placeholder: "Password", autocomplete: "off" });
    input.setAttribute("aria-label", "Password");
    const form = el("form", { className: "pdf-lock side-empty" }, icon("lock"), el("p", { textContent: wrong ? "That password does not open it." : "This PDF is locked." }), input, el("button", { className: "primary", textContent: "Open" }));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      form.remove();
      give(input.value);
      focus();
    });
    const held = node.contains(document.activeElement);
    node.append(form);
    if (held || wrong) input.focus();
    ready.resolve();
    drawn.resolve();
  }

  const { pdf, close } = open(source.address, source.size, locked);
  pdf.then(async (pdf) => {
    if (over.signal.aborted) return;
    links.setDocument(pdf);
    viewer.setDocument(pdf);
    // The outline is read after the first page, which the person waits for.
    await drawn.promise;
    headings = await headingsOf(pdf, links);
    outline.hidden = !headings.length;
  }, (why: Error) => (ready.reject(why), drawn.resolve()));

  return {
    node,
    ready: ready.promise,
    drawn: drawn.promise,
    tools,
    choices: () => [
      // By itself a page fits the width too, up to a size that reads well.
      menuItem("Fit width", () => resize("width"), { on: zoom === "width" || (zoom === "auto" && scaleOf("width") <= WIDEST) }),
      menuItem("Fit page", () => (resize("page"), goTo(headOf(viewer.currentPageNumber))), { on: zoom === "page" }),
      menuItem("Actual size", () => resize(1), { on: zoom === 1, hint: `${Math.round(viewer.currentScale * 100)}%` }),
      menuItem("Match the theme", () => matchTheme(!matched()), { on: matched() }),
    ],
    goTo: (page) => (at ? jump(() => goTo(headOf(page))) : (start = headOf(page))),
    find: () => bar.open(),
    focus,
    close() {
      over.abort();
      watched.disconnect();
      sizing.close();
      viewer.setDocument(null as never);
      links.setDocument(null);
      close();
    },
  };
}
