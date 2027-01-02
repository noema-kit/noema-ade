// Sizing what a viewer shows, by a pinch or as its tab's own size changes.
//
// While that goes on, what shows is stretched as it was last drawn, which
// WebKit does without laying out or drawing anything again. Once it rests it
// is laid out and drawn at its new size, where it was stretched to.

import { timing } from "../shared/timing";

/** A point of the window. */
export interface Point {
  clientX: number;
  clientY: number;
}

/** The middle of `box`, or of its top edge. */
export function middleOf(box: HTMLElement, edge?: "top"): Point {
  const { left, top, width, height } = box.getBoundingClientRect();
  return { clientX: left + width / 2, clientY: edge ? top : top + height / 2 };
}

/** What is sized, in a box that scrolls it. */
interface Sized {
  box: HTMLElement;
  /** All the box holds. What it lies in keeps the room it was laid out in, or the box would scroll as it is stretched. */
  sheet: HTMLElement;
  /** The part of it that is at a point, or nearest: the picture, or a page. */
  part(at: Point): Element;
  /** Whether its parts stand one under another from the top of the box, rather than one in the middle. */
  column?: boolean;
  /** The room left around it, in pixels. */
  edge: number;
  /** How large it is laid out. */
  laid(): number;
  /** Lays it out and draws it at `scale`. */
  lay(scale: number): void;
}

/** Where what is `size` long begins in `room`: at `at`, or as near as leaves no more than `edge` free at either end. */
const within = (at: number, size: number, room: number, edge: number) => Math.min(edge, Math.max(room - size - edge, at));

/** Sizes what `sized` tells of, keeping the point of it that it is sized about in place. */
export function stretches({ box, sheet, part, column, edge, laid, lay }: Sized) {
  /** What it is sized about: a part, how far across and down it, and where that stays in the window. */
  let grip: { part: Element; across: number; down: number; at: Point } | null = null;
  let scale = 0; // How large it is to show, while it is held by the grip.
  let [times, left, top] = [1, 0, 0]; // How it is stretched, of how it is laid out.
  let [frame, timer] = [0, 0];

  function hold(at: Point) {
    const held = part(at);
    const is = held.getBoundingClientRect();
    const share = (at: number, from: number, size: number) => Math.max(0, Math.min(1, (at - from) / size));
    const [across, down] = [share(at.clientX, is.left, is.width), share(at.clientY, is.top, is.height)];
    grip = { part: held, across, down, at: { clientX: is.left + across * is.width, clientY: is.top + down * is.height } };
  }

  /** Where the grip's point shows now. */
  function point() {
    const { left, top, width, height } = grip!.part.getBoundingClientRect();
    return { clientX: left + grip!.across * width, clientY: top + grip!.down * height };
  }

  function draw() {
    cancelAnimationFrame(frame);
    frame = 0;
    const [room, whole, piece] = [box, sheet, grip!.part].map((node) => node.getBoundingClientRect());
    const next = scale / laid();
    const by = next / times; // From how it shows now.
    const { at, across, down } = grip!;
    const width = piece.width * by;
    const x = width + 2 * edge <= box.clientWidth ? (box.clientWidth - width) / 2 : within(at.clientX - room.left - across * width, width, box.clientWidth, edge);
    // A column runs on above and below the part that is held.
    const run = column ? whole : piece;
    const height = run.height * by;
    const wanted = at.clientY - room.top - (down * piece.height + piece.top - run.top) * by;
    const y = height + 2 * edge <= box.clientHeight ? (column ? edge : (box.clientHeight - height) / 2) : within(wanted, height, box.clientHeight, edge);
    left += room.left + x - (piece.left - whole.left) * by - whole.left;
    top += room.top + y - (run.top - whole.top) * by - whole.top;
    times = next;
    sheet.style.transform = `translate(${left}px, ${top}px) scale(${times})`;
  }

  /** Draws it as large as it shows. Out of sight it has no place to be drawn at, and waits until it is `seen`. */
  function rest() {
    clearTimeout(timer);
    timer = 0;
    if (!grip || !box.clientWidth) return;
    if (frame) draw();
    const was = point();
    sheet.style.transform = sheet.style.willChange = "";
    [times, left, top] = [1, 0, 0];
    lay(scale);
    const is = point();
    box.scrollLeft += is.clientX - was.clientX;
    box.scrollTop += is.clientY - was.clientY;
    grip = null;
  }

  /** Stretches it to `to` about the point `at`, which stays the one it was first told until it rests. `now` is for a change the page is laid out for already. */
  function stretch(to: number, at: Point, now = false) {
    if (!grip) hold(at);
    scale = to;
    sheet.style.willChange = "transform";
    clearTimeout(timer);
    timer = window.setTimeout(rest, timing.rest);
    if (now) draw();
    else frame ||= requestAnimationFrame(draw);
  }

  return {
    /** How large it shows. */
    shown: () => (grip ? scale : laid()),
    stretch,
    rest,
    /** Draws it if it was to rest out of sight. One still being stretched rests by itself. */
    seen: () => void (timer || rest()),
    /** Draws it at `to` at once, about the point `at`. */
    jump(to: number, at: Point) {
      rest();
      stretch(to, at);
      rest();
    },
    close() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      grip = null;
    },
  };
}

/** Has a pinch over `box` size what it shows: from `now()` to what `to` is told, about a point of the window, until `end`. */
export function pinches(box: HTMLElement, now: () => number, to: (scale: number, at: Point) => void, end: () => void) {
  let from = 1; // How large it was as the pinch began.
  if ("GestureEvent" in window) {
    type Pinch = MouseEvent & { scale: number };
    box.addEventListener("gesturestart", (event) => (event.preventDefault(), (from = now())));
    box.addEventListener("gesturechange", (event) => (event.preventDefault(), to(from * (event as Pinch).scale, event as Pinch)));
    box.addEventListener("gestureend", (event) => (event.preventDefault(), end()));
    return;
  }
  // Other browsers tell a pinch as the wheel turned with Control held, and not where it begins or ends.
  let over = 0;
  box.addEventListener("wheel", (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    if (event.timeStamp > over) from = now();
    over = event.timeStamp + 400;
    to((from *= Math.exp(-event.deltaY / 100)), event);
  }, { passive: false });
}
