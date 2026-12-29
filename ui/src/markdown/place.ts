// The place of a note's reader. What the note shows within it loads only as
// it comes near the view, and moves all that is under it, so the note keeps
// the place itself: of what the view starts in, or of what was gone to.

import { liftOf } from "../shared/lift";

const SETTLED = 1500; // Milliseconds without a change after which what was gone to is held no more.
/** What holds blocks one under another, in which the view may start at any. */
const HOLDS = "ul, ol, li, blockquote, details, div, section, article, table, tbody, p:has(> .embedded), .embedded[data-kind=note]";

/** Where in its text each block of a note was drawn from, and for the note itself where that text begins in its file, after its front matter. */
export const drawnFrom = new WeakMap<Node, { from: number; to: number }>();

/** The element with `id` in the note that `page` is, and not in one shown within it. */
export const placeIn = (page: Element | null, id: string) => [...(page?.querySelectorAll(`#${CSS.escape(id)}`) ?? [])].find((found) => found.closest(".markdown") === page);

/** What goes to a place in each note that keeps its reader's, and holds it. */
const keepers = new WeakMap<Element, (go: () => void) => void>();

/** Keeps the place of the reader of the note in `scroller`. */
export function steady(scroller: HTMLElement) {
  const page = scroller.firstElementChild as HTMLElement;
  const lift = liftOf(scroller, page);
  let noted: [node: Element, at: number][] = []; // What the view starts in: a block, and what lies there within it, each with where it stands in the note.
  let goal: (() => void) | null = null; // Goes again to what was gone to, until all is in or the person scrolls on.
  let at = 0; // How far the view was scrolled then.
  let timer = 0;

  const standing = (node: Element) => node.getBoundingClientRect().top - page.getBoundingClientRect().top;
  /** Lifts the note by as much as what was noted has moved in it, and notes what the view starts in now. */
  function keep(moved = false) {
    // Where the innermost is made anew, as one whose file changed, what it stood in answers for it.
    const kept = noted.findLast(([node]) => node.isConnected);
    const by = kept ? standing(kept[0]) - kept[1] : 0;
    if (Math.abs(by) >= 0.01) lift.raise(by);
    noted = [];
    const edge = scroller.getBoundingClientRect().top;
    for (let node = endsBelow(page, edge); node; node = node.matches(HOLDS) ? endsBelow(node, edge) : undefined) noted.push([node, standing(node)]);
    lift.settleSoon(moved);
  }
  function go() {
    goal!();
    at = scroller.scrollTop;
    noted = [];
    clearTimeout(timer);
    timer = window.setTimeout(() => ((goal = null), keep()), SETTLED);
  }

  scroller.addEventListener("scroll", () => {
    // WebKit scrolls a view to its top as its tab hides, and back as it shows.
    if (!scroller.clientHeight || (goal && Math.abs(scroller.scrollTop - at) <= 2)) return;
    goal = null;
    keep(true);
  }, { passive: true });
  new ResizeObserver(() => scroller.clientHeight && (goal ? go() : keep())).observe(page);

  keepers.set(scroller, (next) => {
    lift.settle();
    goal = next;
    go();
  });
}

/** The first child of `node` that ends below `edge`. Each stands under the one before. */
function endsBelow({ children }: Element, edge: number): Element | undefined {
  let [low, high] = [0, children.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (children[middle].getBoundingClientRect().bottom > edge + 1) high = middle;
    else low = middle + 1;
  }
  return children[low];
}

/** Brings `place` to the top of the view, `smooth`ly if asked and nothing on the way may still load. */
export function goTo(place: Element, smooth = false) {
  const scroller = place.closest(".preview");
  const hold = scroller?.querySelector(".embedded") && keepers.get(scroller);
  if (hold) hold(() => place.scrollIntoView({ block: "start" }));
  else place.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
}

/** The place in its file of what is at the top of the view of the note in `scroller`: a count of letters, which may end part of the way through one. */
export function topOf(scroller: HTMLElement) {
  const edge = scroller.getBoundingClientRect().top;
  const page = scroller.firstElementChild!;
  let block: Element | undefined;
  // A list is made of blocks too, and a note shown within this one is not.
  for (let within: Element | undefined = page; within; within = [...within.children].find((child) => drawnFrom.has(child) && child.getBoundingClientRect().bottom > edge + 1)) block = within;
  if (scroller.scrollTop <= 0 || !block || block === page) return 0;
  const { top, height } = block.getBoundingClientRect();
  const { from, to } = drawnFrom.get(block)!;
  return drawnFrom.get(page)!.from + from + (Math.max(0, edge - top) / height) * (to - from);
}

/** Brings what was drawn from the place `at` in its file to the top of the view of the note in `scroller`. */
export function toTop(scroller: HTMLElement, at: number) {
  const page = scroller.firstElementChild!;
  const place = at - drawnFrom.get(page)!.from;
  let block = page;
  for (let within: Element | undefined = page; within; within = [...within.children].findLast((child) => (drawnFrom.get(child)?.from ?? Infinity) <= place)) block = within;
  if (block === page) return;
  const { from, to } = drawnFrom.get(block)!;
  const part = Math.min(1, (place - from) / (to - from));
  keepers.get(scroller)?.(() => {
    const { top, height } = block.getBoundingClientRect();
    scroller.scrollTop += top + part * height - scroller.getBoundingClientRect().top;
  });
}
