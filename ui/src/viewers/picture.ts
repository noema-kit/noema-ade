// A picture in a box: it fits until a click shows it at its own size, where
// the pointer was, and a pinch at any other. Larger than the box it is dragged
// about or scrolled. A file's tab and a chat's enlarged picture share it.

import { dragging, el } from "../shared/dom";
import { middleOf, pinches, type Point, stretches } from "./stretch";

const LARGEST = 8; // The largest a pinch makes a picture, of its own size.
const STILL = 3; // How far a press may stray and still be a click, in pixels.

/** Shows `image`, `edge` pixels from the sides of its box where it fits, and by itself no larger than `most` of its own size. `aside` is told of a click that sizes nothing. */
export function pictureBox(image: HTMLImageElement, { edge = 16, most = 1, aside }: { edge?: number; most?: number; aside?(): void } = {}) {
  image.draggable = false;
  const sheet = el("div", { className: "picture-sheet" }, image);
  const frame = el("div", {}, sheet);
  const node = el("div", { className: "picture", tabIndex: -1 }, frame);
  let scale = 0; // How large it is shown, of its own size, or 0 while it fits the box.
  // The box is measured with the room its scroll bars take, as one that fits has none.
  const fit = () => Math.min(most, (node.offsetWidth - 2 * edge) / image.naturalWidth, (node.offsetHeight - 2 * edge) / image.naturalHeight);
  const wanted = () => scale || fit();
  const shows = () => image.naturalWidth > 0 && node.clientWidth > 0;

  let laid = 0;
  const sizing = stretches({
    box: node,
    sheet,
    edge,
    part: () => sheet,
    laid: () => laid,
    lay(to) {
      laid = to;
      image.style.width = `${image.naturalWidth * to}px`;
      node.classList.add("sized");
      mark();
    },
  });
  /** Has the pointer say what a press does: shows it larger, or drags it. */
  function mark() {
    const least = fit();
    node.classList.toggle("larger", laid <= least && least < 1);
    node.classList.toggle("loose", laid > least);
  }

  /** Shows it at `next` of its own size, or to fit at 0, keeping the point of it at `at` where it is. */
  function resize(next: number, at?: Point) {
    if (!shows()) return;
    scale = next;
    laid ||= image.getBoundingClientRect().width / image.naturalWidth;
    sizing.jump(wanted(), at ?? middleOf(node));
  }

  pinches(node, sizing.shown, (to, at) => {
    if (!shows()) return;
    scale = Math.max(Math.min(1, fit()), Math.min(LARGEST, to));
    sizing.stretch(scale, at);
  }, sizing.rest);

  let pressed = { clientX: 0, clientY: 0, left: 0, top: 0, strayed: false };
  node.addEventListener("pointerdown", ({ clientX, clientY }) => {
    pressed = { clientX, clientY, left: node.scrollLeft, top: node.scrollTop, strayed: false };
    node.focus({ preventScroll: true }); // A press that may drag takes no keys by itself.
  });
  dragging(frame, ({ clientX, clientY, pointerType }) => {
    if (pointerType === "touch") return; // A finger scrolls it by itself.
    const [x, y] = [clientX - pressed.clientX, clientY - pressed.clientY];
    pressed.strayed ||= Math.hypot(x, y) > STILL;
    if (pressed.strayed) node.scrollTo(pressed.left - x, pressed.top - y);
  });
  node.addEventListener("click", (event) => {
    if (pressed.strayed) return void (pressed.strayed = false); // A drag ends in a click too.
    const on = event.target !== node;
    if (on && (scale || fit() < 1)) resize(scale ? 0 : 1, event);
    else aside?.();
  });

  const watched = new ResizeObserver(() => {
    if (!shows()) return;
    if (!laid) return resize(scale);
    if (wanted() !== sizing.shown()) return sizing.stretch(wanted(), middleOf(node), true);
    sizing.seen();
    mark();
  });
  watched.observe(node);
  const ready = new Promise<void>((done, failed) => {
    image.addEventListener("load", () => (resize(scale), done()), { once: true });
    image.addEventListener("error", () => failed(new Error("This picture cannot be shown here.")), { once: true });
  });

  return {
    node,
    /** Done once it is read; fails where it cannot be. */
    ready,
    resize,
    /** How large it is asked to be, of its own size, or 0 to fit, and how large that is. */
    size: () => [scale, wanted()] as const,
    close() {
      watched.disconnect();
      sizing.close();
    },
  };
}
