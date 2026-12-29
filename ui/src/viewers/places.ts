// Where each PDF was left, for when it opens again: as a book's mark, kept
// for the latest ones read and carried along when a file is moved.

import { keep, kept } from "../shared/dom";
import { inside } from "../shared/path";

/** How a page is sized: across the tab, so but no larger than reads well, whole in the tab, or by a factor of its own size. */
export type Zoom = "width" | "auto" | "page" | number;

/** The page at the top of the view, the point of it at the view's corner, in the page's own units, and its size. A `top` of null is the page's head. */
export interface Place {
  page: number;
  left: number;
  top: number | null;
  zoom: Zoom;
}

const MOST = 200; // The PDFs whose places are kept.
const NAME = "pdf-places";
let places = new Map<string, Place>(read());
let timer = 0;

function read(): [string, Place][] {
  try {
    return JSON.parse(kept(NAME) ?? "[]");
  } catch {
    return []; // Places kept in a way this ADE does not read start empty.
  }
}

/** Stores the places a moment later, once for all that a scroll passes. */
function store() {
  clearTimeout(timer);
  timer = window.setTimeout(() => keep(NAME, JSON.stringify([...places].slice(-MOST))), 400);
}

export const placeOf = (path: string) => places.get(path);

/** Keeps where the PDF at `path` is, as the latest of all. */
export function keepPlace(path: string, place: Place) {
  places.delete(path);
  places.set(path, place);
  store();
}

/** Follows a PDF, or those of a folder, moved from `from` to `to`. */
export function placesMoved(from: string, to: string) {
  if (![...places.keys()].some((path) => inside(path, from))) return;
  places = new Map([...places].map(([path, place]) => [inside(path, from) ? to + path.slice(from.length) : path, place]));
  store();
}
