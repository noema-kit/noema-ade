// A Markdown file as it reads: headings, lists, tables, code and pictures,
// with its front matter as properties. It loads only when one is first shown.
//
// The text is parsed by the Markdown grammar CodeMirror already carries, with
// GitHub's tables, task lists and strikethrough, and the page is made element
// by element from the parse. HTML in the file is read into a document that
// runs and loads nothing, and only plain elements and attributes are copied
// from it, as GitHub does, so nothing a file holds can run.
// Links never navigate the page, and pictures come from the core, so nothing
// outside the app is fetched. What else a note shows within it is drawn by
// `embeds.ts`.

import type { SyntaxNode } from "@lezer/common";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { GFM, parser as commonMark } from "@lezer/markdown";
import { icon } from "../app/icons";
import { el } from "../shared/dom";
import { embedFile, widthOf } from "./embeds";
import { DIRECTIVE, formula, Vault } from "./extend";
import { drawnFrom, goTo, placeIn } from "./place";
import { decode, nameOf } from "../shared/path";
import type { OpenedFile } from "../shared/types";

/** What a rendered file needs of the page. */
export interface Links {
  /** The note itself, by its path, after those it is shown within, so what was made of it before is known. */
  note: string;
  /** Opens a path, made full from the file's own folder, at a line, or a PDF's page, or at a heading if one is named. */
  open(path: string, line: number | null, heading?: string): void;
  /** Opens a web address in the browser. */
  web(address: string): void;
  /** The file at a full path, to show within this one, or null. `changed` is called once it is another. */
  file(path: string, changed: () => void): Promise<Shown | null>;
  /** The full path of the file an Obsidian link names, as `note` or `folder/note.md`, or of this one for no name, or null. */
  resolve(name: string): Promise<string | null>;
  /** The links of the note at `path`, to show `part` of it within this one, or null where notes would show each other without end. */
  within?(path: string, part: string): Links | null;
  /** Runs a shell block's commands in a shell beside, where the page offers that. */
  run?(code: string): void;
}

/** A file to show within another: what shows it, where the page loads it from, and its text where it has some. */
export interface Shown extends Pick<OpenedFile, "shows" | "text"> {
  address: string;
  size: number;
}

/** The languages a block of shell commands is named by. */
const SHELL = new Set(["bash", "sh", "zsh", "shell", "console", "fish"]);

const parser = commonMark.configure([GFM, Vault]);

// A table's row is cut at each `|`, even one in a formula, as TeX's `|X|`.
// The parse reads the text with those turned to a character as long, which
// moves nothing, and the page is made from the text as it is.
const FORMULA = /\$\$[^\n]*?\$\$|\$(?![\s$])(?:\\.|[^$\\\n])+?(?<![\s\\])\$(?!\d)|\\\(.*?\\\)/g;
const parse = (text: string) => parser.parse(text.replace(FORMULA, (tex) => tex.replaceAll("|", "")));
/** Marks the grammar keeps, such as `#` and `**`, which the page leaves out. */
const MARKS = new Set(["HeaderMark", "QuoteMark", "ListMark", "EmphasisMark", "CodeMark", "LinkMark", "StrikethroughMark", "HighlightMark", "TableDelimiter", "TaskMarker", "CodeInfo", "LinkTitle", "LinkLabel"]);
/** Callouts by kind, as Obsidian and GitHub name them, and the colour family each takes. */
const CALLOUTS: Record<string, string> = {
  note: "note", info: "note", todo: "note", abstract: "summary", summary: "summary", tldr: "summary",
  tip: "tip", hint: "tip", important: "tip", success: "success", check: "success", done: "success",
  question: "question", help: "question", faq: "question", warning: "warning", caution: "warning", attention: "warning",
  failure: "danger", fail: "danger", missing: "danger", danger: "danger", error: "danger", bug: "danger",
  example: "example", quote: "quote", cite: "quote",
};
const PICTURE = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|heic|heif|tiff?|jxl)$/i;
const page = () => document.documentElement;

/** The HTML elements a file may use, and the attributes kept on them. */
const ELEMENTS = new Set(["P", "DIV", "SPAN", "H1", "H2", "H3", "H4", "H5", "H6", "A", "IMG", "B", "STRONG", "I", "EM", "U", "S", "DEL", "INS", "CODE", "PRE", "BR", "HR", "UL", "OL", "LI", "DL", "DT", "DD", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "BLOCKQUOTE", "SUB", "SUP", "DETAILS", "SUMMARY", "KBD", "SMALL", "MARK", "CENTER"]);
const ATTRIBUTES = ["align", "width", "height", "alt", "title", "colspan", "rowspan", "open"];
/** Elements whose content is never shown. */
const HIDDEN = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "TITLE", "HEAD", "SVG", "MATH", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT"]);

/** What Codex's desktop app did, by the directive that says so. */
const DID: Record<string, string> = { "browser-complete": "Browser", "created-thread": "Started a new chat" };

/** A directive's attributes, by name, as `path="/a/b.pdf" start=10`. */
function attributes(text: string) {
  const found: Record<string, string> = {};
  for (const [, name, quoted, bare] of text.matchAll(/([\w-]+)=(?:"((?:[^"\\]|\\.)*)"|(\S+))/g)) found[name] = quoted?.replace(/\\(.)/g, "$1") ?? bare;
  return found;
}

/**
 * A heading's anchor, as GitHub makes them, and the ID it takes on the page,
 * set apart from the window's own IDs.
 */
export const anchor = (text: string) => `md-${text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-")}`;

/** A property's value: words, or a list of them. */
type Value = string | string[];

/** YAML's quotes taken off a value, as `"2026-12-16"`. */
const unquote = (text: string) => (/^(["']).*\1$/.test(text) ? text.slice(1, -1) : text);
/** The items of a list written in a line, as `[a, "b, c"]`. */
const items = (text: string) => (text.match(/"[^"]*"|'[^']*'|[^,\s][^,]*/g) ?? []).map((item) => unquote(item.trim()));

/**
 * The front matter at the head of `text`, as Obsidian's properties, and the
 * text after it. It reads the YAML notes keep: `name: value`, a list as
 * `- item` lines or `[a, b]`, a block after `|` or `>`, and comments.
 */
function frontMatter(text: string): { properties: [string, Value][]; body: string } {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!found) return { properties: [], body: text };
  const properties: [string, Value][] = [];
  let block = ""; // `|` keeps a block's lines, `>` folds them into one.
  for (const line of found[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const pair = /^([^\s#-][^:]*):(?:[ \t]+(.*))?$/.exec(line);
    if (pair) {
      const value = (pair[2] ?? "").replace(/\s+#.*$/, "").trim();
      const list = /^\[(.*)\]$/.exec(value);
      block = /^[|>][+-]?$/.test(value) ? value[0] : "";
      properties.push([pair[1].trim(), list ? items(list[1]) : block ? "" : unquote(value)]);
      continue;
    }
    const last = properties.at(-1);
    if (!last) continue;
    const [, item] = /^\s*-\s+(.*)$/.exec(line) ?? [];
    const value = last[1];
    if (item && !block && (Array.isArray(value) || !value)) last[1] = [...(value || []), unquote(item.trim())];
    else if (typeof value === "string") last[1] = value ? `${value}${block === "|" ? "\n" : " "}${line.trim()}` : line.trim();
  }
  return { properties, body: text.slice(found[0].length) };
}

/** Each kind of property, by the icon it shows before its name, as Obsidian draws them. */
const KINDS = { text: "text", list: "outline", tags: "tag", date: "calendar", check: "checkbox", number: "number", link: "web", note: "fileText" } as const;
const DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/;

function kindOf(name: string, value: Value): keyof typeof KINDS {
  if (Array.isArray(value)) return /^tags?$/i.test(name) ? "tags" : "list";
  if (DATE.test(value)) return "date";
  if (/^(true|false)$/i.test(value)) return "check";
  if (/^-?\d+(\.\d+)?$/.test(value)) return "number";
  if (/^https?:\/\/\S+$/.test(value)) return "link";
  if (/^\[\[[^\]]+\]\]$/.test(value)) return "note";
  return "text";
}

/** The note's properties: a name with its kind's icon, and the value drawn as Markdown, a list's items as chips. */
function drawProperties(list: [string, Value][], folder: string, links: Links) {
  const words = (text: string) => {
    // A value reads as one line of Markdown, so `[[note]]`, links and `code` work in it.
    const line = parse(text).topNode.firstChild;
    const made = el("span");
    if (line?.name === "Paragraph" && !line.nextSibling) new Writer(text, folder, links).inline(line, line.from, line.to, made);
    else made.textContent = text;
    return made;
  };
  const rows = list.map(([name, value]) => {
    const kind = kindOf(name, value);
    const shown =
      kind === "check" ? [el("input", { type: "checkbox", checked: /^true$/i.test(value as string), disabled: true })]
      : Array.isArray(value) ? value.map((item) => (kind === "tags" ? el("span", { className: "tag", textContent: item.replace(/^#/, "") }) : el("span", { className: "chip" }, words(item))))
      : value ? [words(value)] : [];
    return [el("dt", {}, icon(KINDS[kind]), el("span", { textContent: name })), el("dd", { className: kind }, ...shown)];
  });
  return el("dl", { className: "properties" }, ...rows.flat());
}

/** The code each diagram was drawn from. */
const sources = new WeakMap<Element, string>();

/**
 * Draws `text`, a Markdown file in `folder`, into `into`. Answers with its
 * headings, for an outline. The diagrams of `before`, where the text was drawn
 * until now, move over rather than show as code until drawn again.
 */
export function render(into: HTMLElement, text: string, folder: string, links: Links, still = false, before?: HTMLElement) {
  const { properties, body } = frontMatter(text);
  const page = el("article", { className: "markdown" });
  drawnFrom.set(page, { from: text.length - body.length, to: text.length });
  if (properties.length) page.append(drawProperties(properties, folder, links));
  const tree = parse(body);
  const writer = new Writer(body, folder, links, still, [...(before?.querySelectorAll(".diagram") ?? [])]);
  writer.references(tree.topNode);
  writer.blocks(tree.topNode, page);
  writer.footnotes(page);
  into.replaceChildren(page);

  const headings = [...page.querySelectorAll<HTMLElement>("h1, h2, h3, h4")];
  const used = new Map<string, number>();
  for (const heading of headings) {
    const base = anchor(heading.textContent ?? "");
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    heading.id = count ? `${base}-${count}` : base;
  }
  return headings.map((heading) => ({ id: heading.id, text: heading.textContent ?? "", level: Number(heading.tagName[1]) }));
}

/**
 * What a note shows of itself within another: its text without properties, or
 * the section under `heading`, with the footnotes and addresses the rest
 * defines. Null where it has no such heading.
 */
export function sectionOf(text: string, heading: string) {
  const { body } = frontMatter(text);
  if (!heading) return body;
  const blocks: SyntaxNode[] = [];
  for (let node = parse(body).topNode.firstChild; node; node = node.nextSibling) blocks.push(node);
  const words = ({ from, to }: SyntaxNode) => body.slice(from, to);
  const level = ({ name }: SyntaxNode) => Number(/Heading(\d)$/.exec(name)?.[1] ?? 7);
  // A heading's own marks come off: `##` before it, maybe after it, or a line under it.
  const first = blocks.findIndex((node) => level(node) < 7 && anchor(words(node).replace(/^#+|\s#+\s*$|\n[=-]+\s*$/g, "")) === anchor(heading));
  if (first < 0) return null;
  const next = blocks.find((node, at) => at > first && level(node) <= level(blocks[first]));
  const [from, to] = [blocks[first].from, next?.from ?? body.length];
  const defined = blocks.filter((node) => /^(FootnoteDefinition|LinkReference)$/.test(node.name) && (node.from < from || node.from >= to));
  return [body.slice(from, to), ...defined.map(words)].join("\n\n");
}

/** Reads entities such as `&amp;`: a text area's content is text, so nothing in it runs or loads. */
const decoder = document.createElement("textarea");
const entity = (text: string) => ((decoder.innerHTML = text), decoder.value);

/** Makes the page from the parse, one node at a time. */
class Writer {
  #defined = new Map<string, string>(); // Reference links' addresses, by label.
  #notes = new Map<string, SyntaxNode>(); // Footnotes, by label.
  #cited: string[] = []; // Footnotes in the order first cited, which numbers them.

  /** `still`: the text is still being written, so its code waits plain, and a diagram as its code, rather than drawn again at each word. */
  constructor(readonly text: string, readonly folder: string, readonly links: Links, readonly still = false, readonly drawn: Element[] = []) {}

  #of = (node: SyntaxNode | null) => (node ? this.text.slice(node.from, node.to) : "");
  #slice = (from: number, to: number) => this.text.slice(from, to);

  /** Notes every `[label]: address` the file defines. */
  references(top: SyntaxNode) {
    for (let node = top.firstChild; node; node = node.nextSibling) {
      if (node.name === "FootnoteDefinition") {
        this.#notes.set(/^\[\^([^\]]+)\]/.exec(this.#of(node))![1], node);
        continue;
      }
      if (node.name !== "LinkReference") continue;
      const label = this.#of(node.getChild("LinkLabel")).slice(1, -1).toLowerCase();
      this.#defined.set(label, this.#of(node.getChild("URL")).replace(/^<|>$/g, ""));
    }
  }

  /** The footnotes cited, numbered, each with a way back to where it was cited. */
  footnotes(into: HTMLElement) {
    if (!this.#cited.length) return;
    const list = el("ol");
    for (const label of this.#cited) {
      const node = this.#notes.get(label);
      const item = el("li", { id: `md-note-${label}` });
      if (node) {
        // A footnote is Markdown of its own, read apart from the page.
        const said = this.#of(node).replace(/^\[\^[^\]]+\]:\s*/, "").replace(/^(?: {2,}|\t)/gm, "");
        const writer = new Writer(said, this.folder, this.links);
        writer.blocks(parse(said).topNode, item);
        const back = el("a", { className: "back", textContent: "↩", title: "Back to where it is cited" });
        back.addEventListener("click", () => placeIn(into, `md-cite-${label}`)?.scrollIntoView({ block: "center" }));
        (item.lastElementChild ?? item).append(" ", back);
      }
      list.append(item);
    }
    into.append(el("section", { className: "footnotes" }, el("hr"), list));
  }

  blocks(parent: SyntaxNode, into: Node) {
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      const last = into.lastChild;
      this.block(node, into);
      if (into.lastChild && into.lastChild !== last) drawnFrom.set(into.lastChild, { from: node.from, to: node.to });
    }
  }

  block(node: SyntaxNode, into: Node) {
    // A quotation's `>` and the like mark the blocks, and are no block: a list
    // in a quotation keeps the `>` of a blank line between its items.
    if (MARKS.has(node.name)) return;
    const heading = /Heading(\d)$/.exec(node.name);
    if (heading) {
      const made = el(`h${heading[1]}` as "h1");
      this.inline(node, node.from, node.to, made);
      made.normalize();
      if (made.firstChild?.nodeType === Node.TEXT_NODE) made.firstChild.textContent = made.firstChild.textContent!.trimStart();
      if (made.lastChild?.nodeType === Node.TEXT_NODE) made.lastChild.textContent = made.lastChild.textContent!.trimEnd();
      return into.appendChild(made);
    }
    switch (node.name) {
      case "Paragraph": {
        const made = el("p");
        this.inline(node, node.from, node.to, made);
        return into.appendChild(made);
      }
      case "Blockquote":
        return into.appendChild(this.callout(node) ?? this.quote(node));
      case "Directive":
        return into.appendChild(this.directive(this.#of(node)));
      case "BulletList":
      case "OrderedList": {
        const made = el(node.name === "BulletList" ? "ul" : "ol");
        const first = Number.parseInt(this.#of(node.firstChild?.getChild("ListMark") ?? null), 10);
        if (node.name === "OrderedList" && first > 1) made.setAttribute("start", String(first));
        this.blocks(node, made);
        return into.appendChild(made);
      }
      case "ListItem": {
        const made = el("li");
        for (let part = node.firstChild; part; part = part.nextSibling) {
          if (part.name === "Task") {
            const done = /\[[xX]\]/.test(this.#of(part.getChild("TaskMarker")));
            made.classList.add("task");
            const line = el("p");
            line.append(el("input", { type: "checkbox", checked: done, disabled: true }));
            const marker = part.getChild("TaskMarker");
            this.inline(part, marker ? marker.to : part.from, part.to, line);
            made.append(line);
          } else this.block(part, made);
        }
        return into.appendChild(made);
      }
      case "FencedCode":
      case "CodeBlock": {
        const lines = [];
        for (let part = node.firstChild; part; part = part.nextSibling) if (part.name === "CodeText") lines.push(this.#of(part));
        const code = (node.name === "CodeBlock" ? this.#of(node).replace(/^( {4}|\t)/gm, "") : lines.join("")).replace(/\n$/, "");
        const language = this.#of(node.getChild("CodeInfo")).trim().split(/\s/)[0].toLowerCase();
        if (language === "mermaid" && !this.still) return into.appendChild(this.diagram(code));
        if (language === "math" || language === "latex" && /^\s*\\begin/.test(code)) return into.appendChild(this.math(code, true));
        return into.appendChild(this.code(code, language));
      }
      case "FootnoteDefinition":
      case "LinkReference":
      case "CommentBlock":
        return;
      case "DisplayMath":
        return into.appendChild(this.math(formula(node, this.#slice), true));
      case "HorizontalRule":
        return into.appendChild(el("hr"));
      case "Table":
        return into.appendChild(this.table(node));
      case "HTMLBlock":
        return into.appendChild(this.html(this.#of(node)));
      default: {
        // Raw HTML and anything else shows as the text it is.
        const made = el("p", { className: "raw", textContent: this.#of(node) });
        return into.appendChild(made);
      }
    }
  }

  table(node: SyntaxNode) {
    const head = el("thead");
    const body = el("tbody");
    // The line of dashes under the header says how each column aligns.
    const rule = node.getChildren("TableDelimiter").map((part) => this.#of(part)).find((text) => text.includes("-")) ?? "";
    const aligns = rule.replace(/^\s*\||\|\s*$/g, "").split("|").map((cell) => {
      const mark = cell.trim();
      return mark.startsWith(":") && mark.endsWith(":") ? "center" : mark.endsWith(":") ? "right" : mark.startsWith(":") ? "left" : "";
    });
    for (let row = node.firstChild; row; row = row.nextSibling) {
      if (row.name !== "TableHeader" && row.name !== "TableRow") continue;
      const line = el("tr");
      let column = 0;
      const put = (cell: SyntaxNode | null) => {
        const made = el(row.name === "TableHeader" ? "th" : "td");
        if (aligns[column]) made.style.textAlign = aligns[column];
        column += 1;
        if (cell) this.inline(cell, cell.from, cell.to, made);
        line.append(made);
      };
      // An empty cell has no node of its own, only the two bars around it.
      let barred = false;
      for (let cell = row.firstChild; cell; cell = cell.nextSibling) {
        if (cell.name === "TableDelimiter") {
          if (barred) put(null);
          barred = true;
        } else if (cell.name === "TableCell") {
          put(cell);
          barred = false;
        }
      }
      (row.name === "TableHeader" ? head : body).append(line);
    }
    return el("div", { className: "table" }, el("table", {}, head, body));
  }

  /** A quotation. */
  quote(node: SyntaxNode) {
    const made = el("blockquote");
    this.blocks(node, made);
    return made;
  }

  /**
   * A callout, as Obsidian and GitHub write them: a quotation whose first line
   * is `[!kind]`, maybe `+` or `-` to fold it, and a title. Null for a plain one.
   */
  callout(node: SyntaxNode) {
    const first = node.getChild("Paragraph");
    if (!first) return null;
    const text = this.#of(first);
    const found = /^\[!([\w-]+)\]([+-]?)[ \t]*/.exec(text);
    if (!found) return null;
    const kind = found[1].toLowerCase();
    const lineEnd = text.indexOf("\n") < 0 ? text.length : text.indexOf("\n");
    const title = el("span", { className: "title" });
    if (lineEnd > found[0].length) this.inline(first, first.from + found[0].length, first.from + lineEnd, title);
    else title.textContent = kind.charAt(0).toUpperCase() + kind.slice(1);
    const head = el(found[2] ? "summary" : "div", { className: "callout-title" }, el("i", { className: "mark" }), title);
    const content = el("div", { className: "callout-content" });
    for (let part = node.firstChild; part; part = part.nextSibling) {
      if (part.from === first.from && part.to === first.to) {
        if (lineEnd < text.length) {
          const rest = el("p");
          this.inline(first, first.from + lineEnd + 1, first.to, rest);
          content.append(rest);
        }
      } else this.block(part, content);
    }
    const made = el(found[2] ? "details" : "div", { className: "callout" }, head, content) as HTMLElement;
    made.dataset.callout = CALLOUTS[kind] ?? "note";
    if (found[2] === "+") made.setAttribute("open", "");
    return made;
  }

  /** A code block with its language named, a way to copy it, and its colours. */
  code(code: string, language: string) {
    const block = el("code", { textContent: code });
    if (language && !this.still) highlight(block, language);
    const copy = el("button", { type: "button", className: "copy", textContent: "Copy", title: "Copy the code" });
    copy.addEventListener("click", () => {
      navigator.clipboard?.writeText(code).then(() => {
        copy.textContent = "Copied ✓";
        setTimeout(() => (copy.textContent = "Copy"), 1500);
      });
    });
    const run = this.links.run && SHELL.has(language) ? el("button", { type: "button", className: "copy", textContent: "Run", title: "Run in a shell beside" }) : null;
    run?.addEventListener("click", () => this.links.run?.(code));
    return el("div", { className: "code" }, el("div", { className: "code-head" }, el("span", { textContent: language }), run, copy), el("pre", {}, block));
  }

  /** A Mermaid diagram, drawn once its library loads; the code shows meanwhile, and stays if it cannot be drawn. */
  diagram(code: string) {
    const had = this.drawn.findIndex((diagram) => sources.get(diagram) === code);
    if (had >= 0) return this.drawn.splice(had, 1)[0];
    const made = el("div", { className: "diagram" }, this.code(code, "mermaid"));
    sources.set(made, code);
    const styles = getComputedStyle(page());
    import("./diagram")
      .then(({ diagram }) => diagram(made, code, page().dataset.mode === "dark", styles.getPropertyValue("--font-ui").trim()))
      .catch((error: Error) => made.append(el("p", { className: "diagram-error", textContent: `This diagram could not be drawn: ${error.message.split("\n")[0]}` })));
    return made;
  }

  /** TeX, drawn once KaTeX loads; the TeX shows meanwhile. */
  math(tex: string, display: boolean) {
    const made = el(display ? "div" : "span", { className: display ? "math display" : "math", textContent: tex });
    import("./math").then(({ math }) => math(made, tex, display)).catch(() => {});
    return made;
  }

  /** Writes the text of `node` from `from` to `to` into `into`: plain text between its marked parts. */
  inline(node: SyntaxNode, from: number, to: number, into: Node) {
    let at = from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.to <= from || child.from >= to) continue;
      if (child.from > at) into.appendChild(document.createTextNode(this.text.slice(at, child.from)));
      this.span(child, into);
      at = child.to;
    }
    if (to > at) into.appendChild(document.createTextNode(this.text.slice(at, to)));
  }

  span(node: SyntaxNode, into: Node) {
    const marks = (open: string, close: string) => {
      const first = node.firstChild;
      const last = node.lastChild;
      return [first?.name === open ? first.to : node.from, last?.name === close && last !== first ? last.from : node.to];
    };
    switch (node.name) {
      case "Emphasis":
      case "StrongEmphasis":
      case "Strikethrough": {
        const made = el(node.name === "Emphasis" ? "em" : node.name === "StrongEmphasis" ? "strong" : "del");
        const mark = node.name === "Strikethrough" ? "StrikethroughMark" : "EmphasisMark";
        const [from, to] = marks(mark, mark);
        this.inline(node, from, to, made);
        return into.appendChild(made);
      }
      case "InlineCode": {
        const [from, to] = marks("CodeMark", "CodeMark");
        return into.appendChild(el("code", { textContent: this.text.slice(from, to) }));
      }
      case "Link":
      case "Image": {
        const brackets = node.getChildren("LinkMark");
        const [open, close] = [brackets.find((mark) => this.#of(mark).endsWith("[")), brackets.find((mark) => this.#of(mark) === "]")];
        const from = open ? open.to : node.from;
        const to = close ? close.from : node.to;
        const label = node.getChild("LinkLabel");
        const href = this.#of(node.getChild("URL")).replace(/^<|>$/g, "") || this.#defined.get((label ? this.#of(label).slice(1, -1) : this.text.slice(from, to)).toLowerCase()) || "";
        if (node.name === "Image") return into.appendChild(shown(href, this.text.slice(from, to), this.folder, this.links));
        // Brackets that lead nowhere are only brackets, as a shell's `[ -f … ]` in what a command printed.
        if (!href && !node.getChild("URL")) {
          into.appendChild(document.createTextNode(this.text.slice(node.from, from)));
          this.inline(node, from, to, into);
          return into.appendChild(document.createTextNode(this.text.slice(to, node.to)));
        }
        const made = el("a", { title: href });
        this.inline(node, from, to, made);
        this.follow(made, href);
        return into.appendChild(made);
      }
      case "Autolink":
      case "URL": {
        const href = this.#of(node).replace(/^<|>$/g, "");
        const made = el("a", { textContent: href, title: href });
        this.follow(made, /^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(href) ? `mailto:${href}` : /^www\./.test(href) ? `https://${href}` : href);
        return into.appendChild(made);
      }
      case "Highlight": {
        const made = el("mark");
        const [from, to] = marks("HighlightMark", "HighlightMark");
        this.inline(node, from, to, made);
        return into.appendChild(made);
      }
      case "WikiLink":
      case "WikiEmbed": {
        const embed = node.name === "WikiEmbed";
        const [target, words] = this.#of(node).slice(embed ? 3 : 2, -2).split("|");
        return into.appendChild((embed ? embedded : wiki)(target, words, this.links));
      }
      case "Remark":
      case "Comment":
        return;
      case "Tag":
        return into.appendChild(el("span", { className: "tag", textContent: this.#of(node) }));
      case "InlineMath":
      case "DisplayMath":
        return into.appendChild(this.math(formula(node, this.#slice), node.name === "DisplayMath"));
      case "FootnoteRef": {
        const label = this.#of(node).slice(2, -1);
        if (!this.#cited.includes(label)) this.#cited.push(label);
        const number = this.#cited.indexOf(label) + 1;
        const link = el("a", { textContent: String(number), title: this.#notes.has(label) ? "" : "No such footnote" });
        link.addEventListener("click", () => placeIn(link.closest(".markdown"), `md-note-${label}`)?.scrollIntoView({ block: "center" }));
        return into.appendChild(el("sup", { className: "cite", id: `md-cite-${label}` }, link));
      }
      case "Citation": {
        // A file Codex cites stands by its name, with the page it names.
        const { path, page_number: at } = attributes(this.#of(node));
        return into.appendChild(path ? this.file(path, at ? `${nameOf(path)}, p. ${at}` : nameOf(path), Number(at) || null) : document.createTextNode(""));
      }
      case "Escape":
        return into.appendChild(document.createTextNode(this.#of(node).slice(1)));
      case "Entity":
        return into.appendChild(document.createTextNode(entity(this.#of(node))));
      case "HardBreak":
        return into.appendChild(el("br"));
      case "HTMLTag": {
        // A tag inside a paragraph stands alone, its content being the text
        // around it; only a break and a picture mean anything by themselves.
        const tag = this.#of(node);
        if (/^<br\b/i.test(tag)) return into.appendChild(el("br"));
        if (/^<img\b/i.test(tag)) return into.appendChild(this.html(tag));
        return;
      }
      default:
        if (MARKS.has(node.name)) return;
        return into.appendChild(document.createTextNode(this.#of(node)));
    }
  }

  /** A link that opens the file at `path`, at `line` if given. */
  file(path: string, text: string, line: number | null = null) {
    const made = el("a", { className: "file", textContent: text, title: path });
    made.addEventListener("click", (event) => {
      event.preventDefault();
      this.links.open(full(path, this.folder), line);
    });
    return made;
  }

  /**
   * A line that is only a directive of Codex's desktop app: a review's comment
   * on a file, and otherwise a quiet note of what the app did, as browser
   * work it finished.
   */
  directive(line: string) {
    const [, name, body] = DIRECTIVE.exec(line.trim())!;
    const said = attributes(body);
    if (name === "code-comment") {
      const start = Number(said.start) || null;
      const where = said.file ? this.file(said.file, `${nameOf(said.file)}${start ? `:${start}` : ""}`, start) : null;
      return el("div", { className: "directive comment" }, el("strong", { textContent: said.title ?? "Comment" }), where ?? "", said.body ? el("p", { textContent: said.body }) : "");
    }
    const what = DID[name] ?? name.replace(/-/g, " ").replace(/^./, (first) => first.toUpperCase());
    return el("p", { className: "directive" }, el("span", { className: "what", textContent: what }), said.title ? ` ${said.title}` : "");
  }

  /** Plain elements copied from `text`, read as HTML into a document that runs and loads nothing. */
  html(text: string) {
    const parsed = new DOMParser().parseFromString(text, "text/html");
    const out = document.createDocumentFragment();
    const copy = (from: Node, into: Node) => {
      for (const node of from.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          into.appendChild(document.createTextNode(node.textContent ?? ""));
          continue;
        }
        if (!(node instanceof Element)) continue;
        // Elements of SVG and MathML keep their names in lower case.
        const tag = node.tagName.toUpperCase();
        if (HIDDEN.has(tag)) continue;
        if (tag === "PICTURE") {
          // The source for the mode in view, as GitHub picks it, else the picture's own.
          const source = [...node.querySelectorAll("source")].find((choice) => choice.media && matchMedia(choice.media).matches);
          const fallback = node.querySelector("img");
          const picture = this.picture(source?.getAttribute("srcset")?.split(/[\s,]/)[0] ?? fallback?.getAttribute("src") ?? "", fallback?.getAttribute("alt") ?? "");
          into.appendChild(picture);
          continue;
        }
        if (!ELEMENTS.has(tag)) {
          copy(node, into);
          continue;
        }
        const made = tag === "IMG" ? this.picture(node.getAttribute("src") ?? "", node.getAttribute("alt") ?? "") : document.createElement(tag.toLowerCase());
        for (const name of ATTRIBUTES) {
          const value = node.getAttribute(name);
          if (value !== null) made.setAttribute(name, value);
        }
        if (made instanceof HTMLAnchorElement) {
          const href = node.getAttribute("href") ?? "";
          made.title = href;
          this.follow(made, href);
        }
        if (tag !== "IMG") copy(node, made);
        into.appendChild(made);
      }
    };
    copy(parsed.body, out);
    return out;
  }

  /** Makes a link open where it leads: the browser, a place on the page, or a file in ADE. */
  follow(link: HTMLAnchorElement, href: string) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (!href.startsWith("#")) return go(href, this.folder, this.links);
      const heading = decode(href.slice(1));
      if (!jump(link, `md-${heading}`)) openNamed(`#${heading}`, this.links);
    });
  }

  picture(source: string, alt: string) {
    return picture(source, alt, this.folder, this.links);
  }
}

/** Goes to the element with `id` in the note `link` is in. Answers whether it is there. */
function jump(link: Element, id: string) {
  const place = placeIn(link.closest(".markdown"), id);
  if (place) goTo(place);
  return Boolean(place);
}

/** Opens the file at `path` where a link leads after its `#`: at a line as `L12`, a PDF's page as `page=12`, or a heading. */
function openAt(path: string, place: string, links: Links) {
  const at = /^(?:L|page=)(\d+)(?=$|[-&C])/.exec(place)?.[1];
  links.open(path, at ? Number(at) : null, at ? undefined : place || undefined);
}

/** The name and the place an Obsidian link holds, as `note#heading`; of headings one within another, the last. */
const parts = (target: string) => [target.split("#")[0], target.split("#").slice(1).at(-1) ?? ""] as const;

/** Opens what an Obsidian link names, as `note`, `note#heading` or `paper.pdf#page=3`. Answers whether it is there. */
export async function openNamed(target: string, links: Links) {
  const [name, place] = parts(target);
  const path = await links.resolve(name);
  if (path) openAt(path, place, links);
  return Boolean(path);
}

/** An Obsidian link, as `[[note#heading|words]]`. */
function wiki(target: string, words: string | undefined, links: Links) {
  const [name, place] = parts(target);
  const made = el("a", { className: "wiki", textContent: words ?? (place && !name ? place : target), title: target });
  made.addEventListener("click", async (event) => {
    event.preventDefault();
    if (!name && jump(made, anchor(place))) return;
    if (!(await openNamed(target, links))) made.classList.add("missing");
  });
  return made;
}

/** What Obsidian embeds by its name, as `![[picture.png|300]]`, where `words` may be its width, or `![[note#heading]]`. */
export function embedded(target: string, words: string | undefined, links: Links) {
  const [name, place] = parts(target);
  const find = () => links.resolve(name);
  const width = widthOf(words);
  if (!PICTURE.test(name)) {
    const link = wiki(target, width ? undefined : words, links);
    link.classList.add("embed");
    return embedFile({ source: target, words, place, find, link }, links);
  }
  const made = el("img", { alt: name, title: name });
  if (width) made.width = Number(width);
  return load(made, find, el("span", { className: "picture-away", textContent: name }), links);
}

/** Opens where `href`, in a file in `folder`, leads: the browser, or a file in ADE. */
export function go(href: string, folder: string, links: Links) {
  if (/^(https?:|mailto:)/i.test(href)) return links.web(href);
  // A file's name with a line, as agents link `cluster_task.go:1215`, reads as no scheme; a `file:` URL, as Antigravity links, as its path.
  if (/^[a-z][\w+.-]*:/i.test(href) && !/^[^:/]+\.\w+:\d+/.test(href) && !FILE.test(href)) return;
  const [path, place = ""] = href.replace(FILE, "").split("#");
  if (!path) return;
  // The line may stand after the path too, as `src/main.rs:12` or `:12:5`.
  const [, file, line] = /^(.*?)(?::(\d+)(?::\d+)?)?$/.exec(decode(path))!;
  openAt(full(file, folder), line ? `L${line}` : decode(place), links);
}

/** Whether `source` lies outside this machine's files. */
const isAway = (source: string) => !source || (/^[a-z][\w+.-]*:/i.test(source) && !FILE.test(source));
/** The full path of the file `source`, in a file in `folder`, names, whatever follows it. */
const pathOf = (source: string, folder: string) => full(decode(source.replace(FILE, "").split(/[?#]/)[0]), folder);

/** What `![alt](source)`, in a file in `folder`, shows: a picture, or another file as Obsidian embeds it. */
export function shown(source: string, alt: string, folder: string, links: Links) {
  const path = pathOf(source, folder);
  if (isAway(source) || PICTURE.test(path)) return picture(source, alt, folder, links);
  const link = el("a", { className: "file", textContent: alt || nameOf(path), title: source });
  link.addEventListener("click", (event) => (event.preventDefault(), go(source, folder, links)));
  return embedFile({ source, words: alt, place: decode(source.split("#")[1] ?? ""), find: async () => path, link }, links);
}

/** A picture from a file in `folder`, read through the core; one elsewhere shows as its words. */
export function picture(source: string, alt: string, folder: string, links: Links) {
  const away = el("span", { className: "picture-away", textContent: alt || source, title: source });
  return isAway(source) ? away : load(el("img", { alt, title: alt }), async () => pathOf(source, folder), away, links);
}

/** Has `image` show the file `find` leads to, again whenever that changes, and `away` stand for it while there is none. */
function load(image: HTMLImageElement, find: () => Promise<string | null>, away: HTMLElement, links: Links) {
  const draw = async () => {
    const path = await find();
    const file = path && (await links.file(path, draw));
    if (file && file.shows === "picture") (image.src = file.address), away.replaceWith(image);
    else image.replaceWith(away);
  };
  draw();
  return image;
}

/** The start of a `file:` URL, before the path it names on this machine. */
const FILE = /^file:(\/\/(localhost)?(?=\/))?/i;

/** `path`, from `folder` when it is not already full. */
function full(path: string, folder: string) {
  if (path.startsWith("/")) return path;
  const parts = folder.split("/");
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** Colours a code block by its language, once the language has loaded. */
async function highlight(block: HTMLElement, name: string) {
  const found = LanguageDescription.matchLanguageName(languages, name, true);
  const support = await found?.load().catch(() => null);
  if (!support) return;
  const code = block.textContent ?? "";
  const tree = support.language.parser.parse(code);
  const out = document.createDocumentFragment();
  highlightCode(
    code,
    tree,
    classHighlighter,
    (text, classes) => out.append(classes ? el("span", { className: classes, textContent: text }) : document.createTextNode(text)),
    () => out.append("\n"),
  );
  block.replaceChildren(out);
}
