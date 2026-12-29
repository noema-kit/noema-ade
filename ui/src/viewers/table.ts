// A table kept as text, its values apart by commas or the like. The first row
// heads it and stays in sight, as each row's number does; a value too long for
// its column opens in full at a click. The text stays as it came, with where
// each value begins, and only what is in view is drawn, so a file of many
// megabytes opens at once.

import { icon } from "../app/icons";
import { button, el, fillRows, type Wanted } from "../shared/dom";
import { cased, findBar } from "../shared/find";
import { menu, menuItem } from "../shared/menu";
import type { Source, Viewer } from "./viewer";

const ROW = 28; // A row's height, in pixels, as its style has it.
const TALLEST = 15_000_000; // The tallest the rows are laid out, in pixels: an engine draws nothing past about twice that.
const SAMPLED = 200; // The first rows, which tell how wide a column is and whether it holds numbers.
const [NARROWEST, WIDEST] = [56, 340]; // How wide a column is, in pixels.
const LETTERS = 300; // The most letters of a value drawn in its cell.
const FOUND_MOST = 100_000; // The most values found at once.
const NUMBER = /^\s*[-+]?(\d[\d,]*\.?\d*|\.\d+)(e[-+]?\d+)?\s*%?\s*$/i;

/** Where the values of a table lie in its text. */
interface Values {
  /** Where each value begins, row after row, and after the last one where another would. Each ends a letter before the next begins. */
  starts: number[];
  /** Each row's first value, and after the last row how many values there are. */
  rows: number[];
  /** The line each row begins on. */
  lines: number[];
}

/** What stands between the values: tabs in a TSV, and else what the first line has the most of. */
function separatorOf(path: string, text: string) {
  if (/\.tsv$/i.test(path)) return "\t";
  const first = text.slice(0, text.indexOf("\n") + 1 || undefined).replace(/"[^"]*"/g, "");
  return [",", ";", "\t", "|"].map((sign) => [sign, first.split(sign).length] as const).reduce((most, next) => (next[1] > most[1] ? next : most))[0];
}

/** Finds the values of `text`, by the rules most programs write them by (RFC 4180): one in quotes may hold separators, line breaks and quotes written twice. */
function read(text: string, separator: string): Values {
  const [starts, rows, lines]: number[][] = [[], [], []];
  const [apart, quote, end] = [separator, '"', "\n"].map((sign) => sign.charCodeAt(0));
  let at = text.startsWith("\ufeff") ? 1 : 0;
  for (let line = 1; at < text.length; line++) {
    rows.push(starts.length);
    lines.push(line);
    for (let sign = apart; sign === apart; at++) {
      starts.push(at);
      if (text.charCodeAt(at) === quote) {
        for (at++; at < text.length; at++) {
          const inner = text.charCodeAt(at);
          if (inner === end) line++;
          else if (inner === quote && text.charCodeAt(at + 1) !== quote) break;
          else if (inner === quote) at++;
        }
      }
      while (at < text.length && (sign = text.charCodeAt(at)) !== apart && sign !== end) at++;
      if (at >= text.length) sign = end;
    }
  }
  starts.push(at);
  rows.push(starts.length - 1);
  return { starts, rows, lines };
}

/** A value as its text means it: out of its quotes, those in it once. */
function plain(raw: string) {
  if (!raw.startsWith('"')) return raw;
  let end = raw.indexOf('"', 1);
  while (end >= 0 && raw[end + 1] === '"') end = raw.indexOf('"', end + 2);
  return (end < 0 ? raw.slice(1) : raw.slice(1, end)).replaceAll('""', '"') + (end < 0 ? "" : raw.slice(end + 1));
}

/** The last of `list`, which climbs, that is at most `most`. */
function lastUpTo(list: number[], most: number) {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle] <= most) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** Shows `text`, the table that `source` names. */
export function table(source: Source, given: string): Viewer {
  // Old Mac programs end lines with a return alone.
  const text = given.includes("\n") ? given : given.replaceAll("\r", "\n");
  const { starts, rows, lines } = read(text, separatorOf(source.path(), text));
  const count = Math.max(0, lines.length - 1); // The rows under the first, which heads them.
  const raw = (value: number) => text.slice(starts[value], starts[value + 1] - 1).replace(/\r$/, "");
  /** The value of row `row`, counted from the heads at 0, in `column`, or -1 where that row is shorter. */
  const valueAt = (row: number, column: number) => (rows[row] + column < rows[row + 1] ? rows[row] + column : -1);

  // Its columns: how wide each is, by its first rows, and where it begins

  const columns = lines.reduce((most, _, row) => Math.max(most, rows[row + 1] - rows[row]), 0);
  const gutter = 24 + String(count).length * 8;
  const ruler = document.createElement("canvas").getContext("2d")!;
  ruler.font = `12.5px ${getComputedStyle(document.documentElement).getPropertyValue("--font-ui")}`;
  const lefts = [gutter];
  const numbers: boolean[] = [];
  for (let column = 0; column < columns; column++) {
    const seen: string[] = [];
    for (let row = 0; row < Math.min(lines.length, SAMPLED); row++) if (valueAt(row, column) >= 0) seen.push(plain(raw(valueAt(row, column)).slice(0, LETTERS)));
    const longest = seen.reduce((most, next) => (next.length > most.length ? next : most), "");
    lefts.push(lefts[column] + Math.max(NARROWEST, Math.min(WIDEST, Math.ceil(ruler.measureText(longest).width) + 24)));
    const filled = seen.slice(1).filter((value) => value.trim());
    numbers.push(filled.length > 0 && filled.filter((value) => NUMBER.test(value)).length > filled.length * 0.8);
  }

  // What is in view

  const head = el("div", { className: "head" });
  const body = el("div", { className: "rows" });
  const tall = Math.min(TALLEST, count * ROW);
  const all = el("div", { className: "all" }, body);
  all.style.height = `${tall}px`;
  head.style.width = all.style.width = `${lefts[columns]}px`;
  const box = el("div", { className: "csv-box", tabIndex: -1 }, head, all);
  for (const [node, role] of [[box, "table"], [head, "rowgroup"], [all, "presentation"], [body, "rowgroup"]] as const) node.setAttribute("role", role);
  box.style.setProperty("--gutter", `${gutter}px`);
  box.setAttribute("aria-rowcount", String(count + 1));
  box.setAttribute("aria-colcount", String(columns));
  const room = () => box.clientHeight - ROW; // The height of the rows in view, under the heads.
  /** How far the rows move as the box scrolls by one pixel: more than one only where they are taller than an engine draws. */
  const pace = () => (tall > room() ? Math.max(1, (count * ROW - room()) / (tall - room())) : 1);
  const scrolled = () => box.scrollTop * pace();

  let found: number[] = []; // The values found, in their order,
  let marks = new Set<number>(); // the same to look one up,
  let on = -1; // and which of them is on.
  let shown = 0; // Counts the finds, as rows drawn before one are drawn again.
  let gone = 0; // The row last gone to.

  function drawRow(row: number, from: number, to: number) {
    const node = el("div", { className: "row" }, el("span", { className: "number", textContent: row ? String(row) : "" }));
    node.setAttribute("role", "row");
    node.setAttribute("aria-rowindex", String(row + 1));
    node.classList.toggle("gone", row > 0 && row === gone);
    for (let column = from; column < to; column++) {
      const value = valueAt(row, column);
      const cell = el("span", { className: "cell", textContent: value < 0 ? "" : plain(raw(value).slice(0, LETTERS)) });
      cell.setAttribute("role", row ? "cell" : "columnheader");
      cell.setAttribute("aria-colindex", String(column + 1));
      cell.dataset.value = String(value);
      cell.classList.toggle("figure", numbers[column]);
      cell.classList.toggle("found", marks.has(value));
      cell.classList.toggle("on", value >= 0 && value === found[on]);
      cell.style.cssText = `left: ${lefts[column]}px; width: ${lefts[column + 1] - lefts[column]}px`;
      node.append(cell);
    }
    return node;
  }

  /** Draws the rows and columns in view, and a few around them. */
  function draw() {
    if (!box.clientHeight) return;
    const top = scrolled();
    const [first, last] = [Math.max(1, Math.floor(top / ROW) - 5), Math.min(count, Math.ceil((top + room()) / ROW) + 6)];
    const from = Math.max(0, lastUpTo(lefts, box.scrollLeft + gutter) - 1);
    const to = Math.min(columns, lastUpTo(lefts, box.scrollLeft + box.clientWidth) + 2);
    const wanted = (row: number): Wanted => [`${row} ${from} ${to} ${shown}`, () => drawRow(row, from, to)];
    fillRows(head, [wanted(0)]);
    fillRows(body, Array.from({ length: Math.max(0, last - first + 1) }, (_, at) => wanted(first + at)));
    body.style.top = `${box.scrollTop - top + (first - 1) * ROW}px`;
  }

  /** Scrolls so that `row` is `under` rows below the heads. */
  const scrollTo = (row: number, under = 0) => (box.scrollTop = ((row - 1 - under) * ROW) / pace());

  /** Brings a row into view, and a value of it, where they are not. The heads always are. */
  function bring(row: number, value = -1) {
    const above = (row - 1) * ROW - scrolled();
    if (row && (above < 0 || above + ROW > room())) scrollTo(row, Math.floor(room() / ROW / 4));
    const column = value - rows[row];
    if (value >= 0 && (lefts[column] < box.scrollLeft + gutter || lefts[column + 1] > box.scrollLeft + box.clientWidth)) box.scrollLeft = lefts[column] - gutter - 40;
    draw();
  }

  /** Goes to the row that holds `line` of the file, and marks it. */
  function goTo(line: number) {
    gone = Math.max(0, lastUpTo(lines, line));
    shown++;
    bring(gone);
  }

  box.addEventListener("scroll", () => {
    if (whole?.isConnected) focus();
    draw();
  }, { passive: true });
  let placed = false; // Whether it is where it was to open, which takes a tab with a size.
  const watched = new ResizeObserver(() => {
    if (!box.clientHeight) return;
    if (!placed && source.at) goTo(source.at);
    else if (!placed && source.was) scrollTo(lastUpTo(lines, source.was));
    placed = true;
    draw();
  });
  watched.observe(box);

  // Finding

  function seek(by: 1 | -1, typed: boolean) {
    const query = bar.input.value;
    if (typed) {
      found = [];
      // Quotes in a value are written twice in the text, where it is looked for.
      const wanted = new RegExp(query.replaceAll('"', '""').replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), cased(query) ? "g" : "gi");
      for (let match; query && found.length < FOUND_MOST && (match = wanted.exec(text)); ) {
        const value = lastUpTo(starts, match.index);
        // One that runs on into the next value is no match, and one value is found once.
        if (match.index + match[0].length < starts[value + 1]) (found.push(value), (wanted.lastIndex = starts[value + 1]));
        else wanted.lastIndex = match.index + 1;
      }
      marks = new Set(found);
      const top = rows[Math.max(1, Math.ceil(scrolled() / ROW) + 1)] ?? 0;
      on = Math.max(0, found.findIndex((value) => value >= top));
    } else if (found.length) on = (on + by + found.length) % found.length;
    shown++;
    bar.tell(found.length ? on + 1 : 0, found.length);
    if (found.length) bring(lastUpTo(rows, found[on]), found[on]);
    else draw();
  }
  const bar = findBar({
    label: "Find in the table",
    seek,
    closed() {
      [found, marks, on] = [[], new Set(), -1];
      shown++;
      draw();
      focus();
    },
  });

  // Reading and copying a value

  const cellAt = (event: Event) => {
    const cell = (event.target as Element).closest<HTMLElement>(".cell");
    return cell && Number(cell.dataset.value) >= 0 ? { cell, value: Number(cell.dataset.value) } : null;
  };
  let whole: HTMLElement | null = null; // A value in full, over its cell.

  /** Shows a value that its cell cuts short in full, over it, until the keys go elsewhere or the table moves. */
  function open(cell: HTMLElement, value: number) {
    whole = el("div", { className: "whole", tabIndex: -1, textContent: plain(raw(value)) });
    const [at, from] = [cell.getBoundingClientRect(), node.getBoundingClientRect()];
    whole.style.minWidth = `${at.width}px`;
    node.append(whole);
    whole.style.left = `${Math.max(8, Math.min(at.left - from.left, node.clientWidth - whole.offsetWidth - 8))}px`;
    whole.style.top = `${Math.max(8, Math.min(at.top - from.top, node.clientHeight - whole.offsetHeight - 8))}px`;
    whole.addEventListener("blur", () => whole?.remove());
    whole.addEventListener("keydown", (event) => event.key === "Escape" && (event.stopPropagation(), focus()));
    whole.focus({ preventScroll: true });
  }

  box.addEventListener("click", (event) => {
    const at = cellAt(event);
    // A drag that selected text ends in a click too.
    if (at && getSelection()?.isCollapsed !== false && (at.cell.scrollWidth > at.cell.clientWidth || raw(at.value).length > LETTERS)) open(at.cell, at.value);
  });
  box.addEventListener("contextmenu", (event) => {
    const at = cellAt(event);
    if (!at) return;
    event.preventDefault();
    const row = lastUpTo(rows, at.value);
    menu(box, [
      menuItem("Copy value", () => source.copy(plain(raw(at.value)))),
      menuItem("Copy row", () => source.copy(text.slice(starts[rows[row]], starts[rows[row + 1]] - 1).replace(/\r$/, ""))),
    ], { x: event.clientX, y: event.clientY });
  });

  const node = el("div", { className: "csv" }, box, bar.node);
  const focus = () => box.focus({ preventScroll: true });
  return {
    node,
    ready: count || columns ? Promise.resolve() : Promise.reject(new Error("This table is empty.")),
    tools: el("span", { className: "viewer-tools" }, el("span", { className: "size", textContent: `${count.toLocaleString()} ${count === 1 ? "row" : "rows"}` }), button("tool", icon("search"), "Find", () => bar.open())),
    goTo,
    line: () => lines[Math.min(count, Math.ceil(scrolled() / ROW) + 1)] ?? 1,
    find: () => bar.open(),
    focus,
    close: () => watched.disconnect(),
  };
}
