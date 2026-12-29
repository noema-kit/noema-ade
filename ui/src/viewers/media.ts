// A picture, sound or film. A picture fits the tab until a click shows it at
// its own size, where the pointer was, and a pinch at any other; the system's
// own player plays the rest.

import { el } from "../shared/dom";
import { menuItem } from "../shared/menu";
import { nameOf } from "../shared/path";
import { filmAt, pinches, type Source, type Viewer } from "./viewer";

const EDGE = 16; // The room left around a picture that fits the tab, in pixels.
const LARGEST = 8; // The largest a pinch makes a picture, of its own size.

/** Shows what `source` names as `kind`: a drawing from its `text`, where what was typed in it may not be saved yet. */
export const media = (source: Source, kind: "picture" | "audio" | "video", text?: string) => (kind === "picture" ? picture(source, text) : player(source, kind));

function picture(source: Source, text?: string): Viewer {
  const image = el("img", { alt: nameOf(source.path()), draggable: false });
  const box = el("div", { className: "picture", tabIndex: -1 }, image);
  const size = el("span", { className: "size" });
  // A drawing that names no size of its own takes the tab's; anything else is no larger by itself than it is.
  const most = text !== undefined && !/<svg\b[^>]*\swidth\s*=/i.test(text) ? Infinity : 1;
  let scale = 0; // How large it is shown, of its own size, or 0 while it fits the tab.
  // The tab is measured with the room its scroll bars take, as one that fits has none.
  const fit = () => Math.min(most, (box.offsetWidth - 2 * EDGE) / image.naturalWidth, (box.offsetHeight - 2 * EDGE) / image.naturalHeight);
  const now = () => scale || fit();

  /** Shows it at `next` of its own size, or to fit at 0, keeping the point of it at `at` where it is. */
  function resize(next: number, at?: { clientX: number; clientY: number }) {
    if (!image.naturalWidth || !box.clientWidth) return;
    const was = image.getBoundingClientRect();
    scale = next;
    image.style.width = `${image.naturalWidth * now()}px`;
    image.classList.toggle("larger", !next && fit() < 1);
    image.classList.toggle("smaller", next > fit());
    if (!at) return;
    const is = image.getBoundingClientRect();
    box.scrollLeft += is.left + ((at.clientX - was.left) / was.width) * is.width - at.clientX;
    box.scrollTop += is.top + ((at.clientY - was.top) / was.height) * is.height - at.clientY;
  }

  image.addEventListener("click", (event) => resize(scale || fit() >= 1 ? 0 : 1, event));
  pinches(box, now, (scale, at) => resize(Math.max(Math.min(1, fit()), Math.min(LARGEST, scale)), at));
  const watched = new ResizeObserver(() => resize(scale));
  watched.observe(box);
  const ready = new Promise<void>((done, failed) => {
    image.addEventListener("load", () => {
      size.textContent = `${image.naturalWidth} × ${image.naturalHeight}`;
      resize(scale);
      done();
    }, { once: true });
    image.addEventListener("error", () => failed(new Error("This picture cannot be shown here.")), { once: true });
  });
  image.src = text === undefined ? source.address : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  return {
    node: box,
    ready,
    tools: size,
    choices: () => [
      menuItem("Fit", () => resize(0), { on: !scale }),
      menuItem("Actual size", () => resize(1), { on: scale === 1, hint: `${Math.round(now() * 100)}%` }),
    ],
    close: () => watched.disconnect(),
  };
}

function player(source: Source, kind: "audio" | "video"): Viewer {
  const media = el(kind, { controls: true, preload: "metadata", src: kind === "video" ? filmAt(source.address) : source.address });
  const ready = new Promise<void>((done, failed) => {
    media.addEventListener("loadedmetadata", () => done(), { once: true });
    media.addEventListener("error", () => failed(new Error(`This ${kind === "audio" ? "sound" : "video"} cannot be played here.`)), { once: true });
  });
  const name = kind === "audio" && el("p", { textContent: nameOf(source.path()) });
  return {
    node: el("div", { className: `player ${kind}` }, name, media),
    ready,
    focus: () => media.focus({ preventScroll: true }),
    close() {
      // Taken off the page it would play on, and hold what it had read.
      media.pause();
      media.removeAttribute("src");
      media.load();
    },
  };
}
