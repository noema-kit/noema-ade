// What a note shows within it, by `![[…]]` as Obsidian has it or by `![](…)`:
// a player, a page of a PDF, or another note or one section of it. Each stands
// as a link until it comes near the view, so a long note opens at once, and
// stays the link where only a tab can show what it names. A picture shows as
// the page is made, in `markdown.ts`.

import { el } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { nameOf, parentOf } from "../shared/path";
import { filmAt } from "../viewers/viewer";
import { type Links, render, sectionOf, type Shown } from "./markdown";

const NEAR = "600px"; // How far out of view something is made ready.
const NOTE = /\.(md|markdown)$/i;

/** How tall each embed last was, so a note drawn again keeps its reader's place before they are ready. */
const heights = new Map<string, number>();
/** What an embed is known by there: a note is a link within itself, and hundreds of lines within another. */
const nameIn = ({ note }: Links, source: string, words = "") => `${note}\n${source}|${words}`;
export const heightOf = (links: Links, source: string, words?: string) => heights.get(nameIn(links, source, words));
const measured = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) if (contentRect.height) heights.set((target as HTMLElement).dataset.embed!, contentRect.height);
});

/** What shows each embed that waits to come near the view. */
const waiting = new WeakMap<Element, () => unknown>();
const watcher = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    watcher.unobserve(target);
    waiting.get(target)?.();
  }
}, { rootMargin: NEAR, scrollMargin: NEAR });

/** The width the words after an embed give it, as `300` or `300x200`, where they are no words. */
export const widthOf = (words = "") => /^(\d+)(?:x\d+)?$/.exec(words)?.[1];

/** An embed as a note writes it. */
export interface Embed {
  /** What it names, and the words after it, as the note writes them. */
  source: string;
  words?: string;
  /** Where in the file it leads, as its `#` says: a heading, or a PDF's page as `page=3`. */
  place: string;
  /** The file's full path, or null where there is none. */
  find(): Promise<string | null>;
  /** Opens it, and stands for it until it shows and where it cannot. */
  link: HTMLElement;
}

/** Shows what `embed` names, once it is near the view and again whenever the file changes. */
export function embedFile(embed: Embed, links: Links) {
  const box = el("span", { className: "embedded" }, embed.link);
  const name = nameIn(links, embed.source, embed.words);
  const height = heights.get(name);
  if (height) box.style.cssText = `display: block; min-height: ${height}px`;
  box.dataset.embed = name;
  waiting.set(box, async () => {
    const path = await embed.find();
    const file = path && (await links.file(path, () => watcher.observe(box)));
    const [kind, ...shown] = (path && file && (await show(path, file, embed, links))) || ["", embed.link];
    box.dataset.kind = kind;
    box.style.cssText = "";
    box.replaceChildren(...shown);
  });
  watcher.observe(box);
  measured.observe(box);
  return box;
}

/** What shows the file at `path` within a note, after its kind, or null where only a tab can. */
async function show(path: string, file: Shown, { words, place, link }: Embed, links: Links): Promise<[string, ...Node[]] | null> {
  const width = widthOf(words);
  /** The link, as a line that says what shows here. */
  const caption = (name: string) => {
    link.className = "source";
    link.replaceChildren(fileIcon(path), (!width && words) || name);
    return link;
  };
  const sized = <T extends HTMLElement>(node: T) => {
    if (width) node.style.width = `${width}px`;
    return node;
  };
  switch (file.shows) {
    case "picture":
      return ["picture", sized(el("img", { src: file.address, alt: words ?? nameOf(path) }))];
    case "audio":
      return ["audio", caption(nameOf(path)), el("audio", { controls: true, preload: "metadata", src: file.address })];
    case "video":
      return ["video", sized(el("video", { controls: true, preload: "metadata", src: filmAt(file.address), title: nameOf(path) }))];
    case "pdf": {
      const { pdfPage } = await import("../viewers/pdf-page");
      const page = Number(/^page=(\d+)/.exec(place)?.[1]);
      const sheet = sized(pdfPage(file.address, file.size, page || 1, (why) => sheet.replaceWith(el("span", { className: "why", textContent: why }))));
      sheet.addEventListener("click", () => link.click());
      return ["pdf", sheet, caption(page ? `${nameOf(path)}, page ${page}` : nameOf(path))];
    }
  }
  const within = NOTE.test(path) && file.text !== undefined ? links.within?.(path, place) : null;
  const text = within ? sectionOf(file.text!, place) : null;
  if (!within || text === null) return null;
  const holder = el("div");
  render(holder, text, parentOf(path), within);
  return ["note", caption(nameOf(path).replace(NOTE, "")), ...holder.childNodes];
}
