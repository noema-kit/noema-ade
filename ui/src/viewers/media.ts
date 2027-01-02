// A picture, sound or film in a file's tab. The system's own player plays the
// last two.

import { el } from "../shared/dom";
import { menuItem } from "../shared/menu";
import { nameOf } from "../shared/path";
import { pictureBox } from "./picture";
import { filmAt, type Source, type Viewer } from "./viewer";

/** Shows what `source` names as `kind`: a drawing from its `text`, where what was typed in it may not be saved yet. */
export const media = (source: Source, kind: "picture" | "audio" | "video", text?: string) => (kind === "picture" ? picture(source, text) : player(source, kind));

function picture(source: Source, text?: string): Viewer {
  const image = el("img", { alt: nameOf(source.path()) });
  // A drawing that names no size of its own takes the tab's; anything else is no larger by itself than it is.
  const { node, ready, resize, size, close } = pictureBox(image, { most: text !== undefined && !/<svg\b[^>]*\swidth\s*=/i.test(text) ? Infinity : 1 });
  const told = el("span", { className: "size" });
  image.src = text === undefined ? source.address : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  return {
    node,
    ready: ready.then(() => (told.textContent = `${image.naturalWidth} × ${image.naturalHeight}`)),
    tools: told,
    choices: () => {
      const [asked, shown] = size();
      return [
        menuItem("Fit", () => resize(0), { on: !asked }),
        menuItem("Actual size", () => resize(1), { on: asked === 1, hint: `${Math.round(shown * 100)}%` }),
      ];
    },
    close,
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
