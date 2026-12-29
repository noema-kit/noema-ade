// A session as a chat: what the person and the agent said, with the agent's
// work between two replies folded to one line. The core reads it from the
// agent's own record, and from the agent itself while the chat runs it;
// nothing of it is kept here.

import { address, type Message, makeComposer } from "./compose";
import { button, type Child, el } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { menu, menuItem } from "../shared/menu";
import type { Links } from "../markdown/markdown";
import { counts } from "../side/panel";
import { inside, nameOf, relative, shortPath, slash } from "../shared/path";
import { timing } from "../shared/timing";
import type { ChatAnswer, ChatAsk, ChatEvent, ChatItem, ChatJob, ChatReply, ChatStep, Picture, Plan } from "../shared/types";

/** What a chat needs of the page. */
export interface ChatLent {
  /** The agent's name, as a message to it is asked for. */
  agent: string;
  /** The agent's plan limits, as last known or asked for `fresh`, where ADE reads its plan. */
  limits?(fresh: boolean): Promise<Plan | null>;
  /** Shows every agent's usage, in Settings. */
  usage?(): void;
  /** The agent's mark, as the session's tab shows it. */
  mark(): SVGElement;
  /** Reads the session's record: its end, what lies before a place, or what came since one. */
  read(bounds: { from?: number; before?: number; seen?: number }): Promise<ChatReply>;
  /** Opens a file in the side panel, at a line if one is named, where the session's files are this Mac's. */
  open?(path: string, line: number | null): void;
  /** Shows what the session changed, where its files are this Mac's. */
  changes?(): void;
  /** Opens a web address in the browser. */
  web(address: string): void;
  /** Opens a web address in the system's browser. */
  outside(address: string): void;
  icon(name: string): SVGElement;
  /** Starts the agent, if the session's tab runs nothing, so it is ready by the time something is sent. */
  wake(): void;
  /** Whether the agent starts as its chat shows, or only once something is typed, as General says. */
  wakes(): boolean;
  /** Tells the agent what was typed, with the pictures attached, starting it if it does not run. */
  send(text: string, pictures: Picture[]): void;
  /** Stops the turn the agent is taking. */
  stop(): void;
  answer(ask: string, answer: ChatAnswer): void;
  /** Asks the agent to change one of the settings it told of. */
  set(name: string, value: string): void;
  /** Ends the session's program in its terminal, so the chat can run it. */
  take(): void;
  /** Tries again to run a session another app ran: another ADE, or the Codex app. */
  retry(): void;
  /** Turns the tab to the session's terminal. */
  terminal(): void;
  /** Ends the session and gives its tab back to the shell it was typed in, for one typed there. */
  quit?(): void;
  /** Every file's name under the session's folder, from there, where its files are this Mac's. */
  names?(): Promise<string[]>;
  /** A picture file as a `data:` address, or null. */
  file(path: string): Promise<string | null>;
  /** The `nth` picture of what was said in the row `row`, which the record holds from `from` on, as a `data:` address. */
  picture(row: string, nth: number, from: number): Promise<string | null>;
  /** Says that what is typed and not yet sent has changed. */
  drafted(): void;
  tell(message: string): void;
  /** Everything a sub-agent the session ran keeps in its own record. */
  subagent(id: string): Promise<ChatReply>;
  /** Stops work the agent runs in the background. */
  halt(job: string): void;
  /**
   * What the record holds of the rows the agent tells as it runs: the same
   * rows under the same IDs, read while it runs too; its own, read only while
   * it does not; or nothing ADE reads, as the agent replays its session each
   * time it starts, which showing the chat does.
   */
  record: "same" | "own" | "none";
  /** Starts a new chat that holds what came before the row `row`, with `text` typed in it, running with `settings`, where the agent can. */
  fork?(row: string, text: string, settings: Record<string, string>): void;
  /** Puts the files the agent changed back as they were before the row `row`, where the agent can. */
  restore?(row: string): void;
  /** Runs a shell block's commands in a shell beside the chat. */
  run(code: string): void;
}

export interface Chat {
  node: HTMLElement;
  /** Shows it and follows the record as it grows, or hides it and stops looking. */
  show(on: boolean): void;
  focus(): void;
  /** Takes what the agent the chat runs has told. */
  tell(events: ChatEvent[]): void;
  /** Says whether the chat runs the agent, or the session's terminal does, and what an agent that ended said of it. */
  set(now: { live: boolean; held: boolean; said?: string; elsewhere?: boolean }): void;
  /** What is typed and not yet sent. */
  draft(): string;
  /** Takes files dropped on it: pictures are attached, and the others mentioned. */
  drop(paths: string[]): void;
  /** Notes the row at the top of the view, for the returned call to bring it back there once the pane moved or changed size. */
  hold(): () => void;
  /** Sends `text` to the agent, once it is free. Answers whether it went now. */
  say(text: string): boolean;
  /** What the person and the agent said in it, in order. */
  spoken(): { by: "you" | "agent"; text: string }[];
  /** Starts its agent again once in sight, with what the person chose in it, as the agent ended at rest for a newer build of itself. */
  renew(): void;
}

type Step = ChatItem & { row: "step" };
type Work = ChatItem & { row: "step" | "thought" };
/** A page the agent served and opened in its browser: the server and tab that hold it, and its last screenshot as a step's picture. */
type Preview = { address: string; title?: string; serverId?: string; tabId?: string; open: boolean; shot?: [string, number] };
type Kind = ChatStep["does"] | "thought";

const EDGE = 240; // How near an end of the transcript counts as at it, in pixels.
const AHEAD = 2; // How many screens from the top the turns before are read, so they come before the reader does.
const NEAR = 1.5; // How many screens around the view rows are filled in, so they take their height before they show.
const MOST = 8; // How many more rows are filled in around the view in one frame.
const GROUP = 16; // How many rows a group holds: what is drawn or let go at once.
const DRAWN = 2; // How many screens around the view have their groups drawn.
/** About how much of the column a row never drawn takes with the gap after it, by its kind, in pixels. */
const GUESSED: Record<string, number> = { turn: 36, work: 40, you: 94, reply: 192 };
const KEPT = 3; // How many rows the reader's place is noted by, as a draw may take one away.
const REST = 150; // How long after the last scroll the view counts as at rest, in milliseconds.
const PINNED = 16; // How far below the top of the view what was sent stands, in pixels.
const FILLED = 12; // How many rows at the end are filled in at once, more than a screen holds.
const NOTES = { compacted: "Earlier turns were summarised", stopped: "Stopped", failed: "The agent could not go on", elsewhere: "Open in another app", restored: "Files put back" };
/** A tool of the browser in Claude's desktop app, and its own name. */
const BROWSER = /^mcp__(?:remote-devices__)?Claude_Browser__(\w+)$/;
const SIGNS: Record<Kind, string> = { thought: "thought", read: "file", edit: "edit", run: "shell", search: "search", fetch: "outside", agent: "diff", other: "more" };
/** What a run of steps of one kind did, for the line that folds them. */
const DID: Record<Kind, (steps: Step[]) => string> = {
  thought: () => "thought",
  read: (steps) => (steps.length === 1 ? `read ${nameOf(steps[0].path ?? steps[0].title)}` : `read ${steps.length} files`),
  edit: (steps) => {
    const files = new Set(steps.map((step) => step.path ?? step.title));
    return files.size === 1 ? `edited ${nameOf([...files][0])}` : `edited ${files.size} files`;
  },
  run: (steps) => (steps.length === 1 ? "ran 1 command" : `ran ${steps.length} commands`),
  search: (steps) => (steps.length === 1 ? "searched once" : `searched ${steps.length} times`),
  fetch: (steps) => (steps.length === 1 ? "fetched 1 page" : `fetched ${steps.length} pages`),
  agent: (steps) => (steps.length === 1 ? "ran 1 agent" : `ran ${steps.length} agents`),
  other: (steps) => (steps.length === 1 ? `used ${steps[0].tool.replace(/^mcp__/, "").replaceAll("__", " · ")}` : `used ${steps.length} tools`),
};

/**
 * What was said, with its code set as code: a block between ``` fences on a
 * well of its own, and `code` within a line as code. The rest is as typed.
 */
function withCode(text: string): (HTMLElement | string)[] {
  const parts = text.split(/```[^\n]*\n([\s\S]*?)\n?```/);
  return parts
    .flatMap((part, at) => {
      if (at % 2) return [el("pre", { textContent: part })];
      // The line breaks beside a block are its own.
      let prose = part;
      if (at > 0) prose = prose.replace(/^\n/, "");
      if (at < parts.length - 1) prose = prose.replace(/\n$/, "");
      return prose.split(/`([^`\n]+)`/).map((bit, inner) => (inner % 2 ? el("code", { textContent: bit }) : bit));
    })
    .filter((bit) => bit !== "");
}

/** A length of time as a person reads it: 0.4s, 12s, 1m 5s, 2h 3m. */
function lasted(ms: number) {
  if (ms < 950) return `${(Math.max(ms, 100) / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** The lines the edits among `steps` added and took away, a file written whole counted from what it was given. */
function changed(steps: Step[]) {
  const lines = steps.filter((step) => step.does === "edit" && step.state !== "failed").flatMap(proposed);
  return { added: lines.filter((line) => line.startsWith("+")).length, removed: lines.filter((line) => line.startsWith("-")).length };
}

const isStep = (item: ChatItem): item is Step => item.row === "step";

/** Lines led by a space, `-` or `+`, drawn as a hunk with what was added and taken away marked. */
const hunkOf = (lines: string[]) => el("div", { className: "hunk" }, ...lines.map((line) => el("div", { className: line.startsWith("+") ? "plus" : line.startsWith("-") ? "minus" : "", textContent: line || " " })));

/** What an edit would change, as lines led by a space, `-` or `+`: its hunks where the agent told them, else what its input replaces or writes. */
function proposed(step: Step) {
  const told = (step.hunks ?? []).flatMap((hunk) => hunk.lines);
  if (told.length) return told;
  try {
    const input = JSON.parse(step.input) as Record<string, unknown>;
    const lines = (text: unknown) => (typeof text === "string" && text ? text.replace(/\n$/, "").split("\n") : []);
    const edits = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input];
    return edits.flatMap((edit) => between(lines(edit.old_string), lines(edit.new_string ?? edit.content)));
  } catch {
    return [];
  }
}

/** The lines `old` became as `now`: those both start and end with kept as they are, the rest taken away and added. */
function between(old: string[], now: string[]) {
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const kept = (lines: string[]) => lines.map((line) => ` ${line}`);
  return [...kept(old.slice(0, head)), ...old.slice(head, old.length - tail).map((line) => `-${line}`), ...now.slice(head, now.length - tail).map((line) => `+${line}`), ...kept(old.slice(old.length - tail))];
}
/** What a visual starts from: the chat's type and colours, and the names Claude's desktop app gives its own. */
const VISUAL = `:host { display: block; color: var(--ink); font: 13.5px/1.5 var(--font, system-ui); --border-strong: var(--line); --border: var(--line); --color-text-primary: var(--ink); --color-text-secondary: var(--muted); --color-background-primary: var(--surface); --color-background-secondary: var(--raised); }
* { box-sizing: border-box; }
svg { max-width: 100%; height: auto; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }`;
/** A paragraph that is only bold text, as Codex heads each part of a thought's summary. */
const HEADING = /^\*\*(.+)\*\*$/;

/** A thought's title, its heading or else its first line, and its paragraphs under that. */
function musing(text: string) {
  const paragraphs = text.trim().split(/\n{2,}/);
  const heading = HEADING.exec(paragraphs[0])?.[1];
  return heading ? { title: heading, rest: paragraphs.slice(1) } : { title: paragraphs[0].split("\n")[0], rest: paragraphs };
}

/** A step that asked the person questions, which stands in the transcript on its own rather than among the work. */
const isQuestion = (item: ChatItem) => item.row === "step" && !!item.asked?.length;
/** What the buttons of the desktop app's own actions say, sent as a reply here, where the app does not run them. */
const ACTIONS: Record<string, string> = { commit: "Commit", create_pr: "Create a pull request", merge: "Merge", fix_ci: "Fix CI", address_comments: "Address the comments", resolve_conflicts: "Resolve the conflicts", verify: "Verify", archive: "Archive", new_session: "New session" };
/** A call of one of ADE's tools that the chat draws, by the tool's name, with what it was given. */
type Called = { tool: string; given: Record<string, unknown> };
const called = new WeakMap<ChatItem, Called | null>();
/**
 * The call a step makes of ADE's own `recap` or `visual`, which the core names
 * `mcp__ade__…` whichever agent made it. Claude's desktop app has its own of
 * each, read the same way.
 */
function callOf(item: ChatItem): Called | null {
  if (item.row !== "step") return null;
  if (called.has(item)) return called.get(item)!;
  let found: Called | null = null;
  try {
    const input = JSON.parse(item.input || "null") as Record<string, unknown> | null;
    const own = /^mcp__ade__(\w+)$/.exec(item.tool)?.[1];
    if (input && own) found = { tool: own, given: input };
    else if (input && item.tool === "mcp__ccd_turn__wrap_up") {
      const actions = Array.isArray(input.actions) ? (input.actions as { label?: string; action?: string }[]) : [];
      found = { tool: "recap", given: { ...input, replies: actions.flatMap((act) => act.label || ACTIONS[act.action ?? ""] || []) } };
    } else if (input && item.tool === "mcp__visualize__show_widget") found = { tool: "visual", given: { title: input.title, code: input.widget_code } };
  } catch {
    // An input still being written is not a call yet.
  }
  // A call is read again only once the step changes, which replaces the item.
  called.set(item, found);
  return found;
}
/** The box a turn ends with: what is now true, what it asks, and buttons that answer. */
const isNext = (item: ChatItem) => callOf(item)?.tool === "recap";
/** A visual the agent drew, which stands in the transcript on its own. */
const isVisual = (item: ChatItem): item is Step => callOf(item)?.tool === "visual";
const isWork = (item: ChatItem): item is Work => (item.row === "step" && !isQuestion(item) && !isNext(item) && !isVisual(item)) || item.row === "thought";

/** A reply being written, as far as it shows: its node, the block still growing, how much of its text is out, and where the blocks drawn for good end. */
interface Stream {
  id: string;
  node: HTMLElement;
  tail: HTMLElement;
  shown: number;
  settled: number;
  at: number; // When text last came out, or 0 while none waits.
}

/**
 * Where the blocks of `text` that have ended end, looking on from `from`: after
 * its last blank line outside a fenced block whose next line starts a block of
 * its own, not one that goes on indented.
 */
function blocksEnd(text: string, from: number) {
  let [end, fence, at] = [from, "", from];
  const lines = text.slice(from).split("\n");
  lines.forEach((line, index) => {
    // A fence ends at one of its own kind, as long or longer, with nothing after it.
    const [, mark = "", rest = ""] = /^ {0,3}(`{3,}|~{3,})(.*)/.exec(line) ?? [];
    if (!fence) fence = mark;
    else if (mark.startsWith(fence) && !rest.trim()) fence = "";
    const next = lines[index + 1];
    if (!fence && !line.trim() && next && !/^\s/.test(next)) end = at + line.length + 1;
    at += line.length + 1;
  });
  return end;
}

/** Puts `nodes` in `parent` in their order, moving only what is out of place: a row made again takes its old one's place, and those after it stay. */
function fill(parent: HTMLElement, nodes: HTMLElement[]) {
  const kept = new Set(nodes);
  for (const child of [...parent.children]) if (!kept.has(child as HTMLElement)) child.remove();
  nodes.forEach((node, at) => parent.children[at] !== node && parent.insertBefore(node, parent.children[at] ?? null));
}

/**
 * A chat of the session whose record `lent.read` reads, which worked in
 * `folder`, with `typed` in its composer. Its agent is asked to run with the
 * `wanted` settings once it offers them: a fork's, those of the chat it came
 * from, and any chosen before the agent ran.
 */
export function makeChat(folder: string | null | undefined, lent: ChatLent, typed = "", wanted: Record<string, string> = {}): Chat {
  const column = el("div", { className: "column" });
  const scroll = el("div", { className: "scroll", tabIndex: 0 }, column);
  const asking = el("div");
  const waiting = el("div", { className: "queue" });
  const listed = el("div"); // The agent's task list, and the work it runs in the background.
  const composer = makeComposer({
    // What the person said, as the transcript holds it, for ↑ and ↓ to step through.
    said: () => order.flatMap((id) => { const item = items.get(id); return item?.row === "said" && item.by === "you" && !item.within ? [item.text] : []; }),
    agent: lent.agent,
    icon: lent.icon,
    names: lent.names ?? (async () => []),
    read: lent.file,
    // Before the agent runs, or where it does not tell the setting, a setting is one for its next start.
    set: (name, value, later) => {
      if (live && !later) return lent.set(name, value);
      wanted[name] = value;
      wake();
    },
    submit: (now) => submit(now),
    stop: () => stop(),
    changed: () => {
      lent.drafted();
      // Typing starts an agent that ended, so it is ready by the time something is sent.
      wake();
    },
    tell: lent.tell,
    limits: lent.limits,
    usage: lent.usage,
    open: lent.open && ((path) => lent.open!(path, null)),
  });
  const foot = el("div", { className: "foot" }, el("div", { className: "dock" }, listed, asking, waiting), composer.node);
  // Away from the end, a button goes back to it, marked once something new has come.
  const jump = button("jump", lent.icon("fold"), "Go to the end", () => {
    atEnd = true;
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: "smooth" });
  });
  jump.hidden = true;
  foot.prepend(jump);
  const node = el("div", { className: "chat", hidden: true }, scroll, foot);
  // Whether it shows: it, its pane and the terminal view are hidden only so, and asking costs no layout.
  const inSight = () => node.isConnected && !node.closest("[hidden]");
  const items = new Map<string, ChatItem>(); // Every row told, by its ID.
  let order: string[] = []; // Their IDs, as the record has them.
  const unfolded = new Set<string>(); // The work lines and steps that are open, by ID, so a row drawn again stays as it was.
  const made = new Map<string, { shows: string; node: HTMLElement }>(); // What is drawn, by key, with what it was drawn from.
  // A reply far from the end is filled in as the reader nears it. A long chat
  // holds tens of thousands of elements otherwise, which WebKit styles again
  // whenever its pane shows; until then a row stands at its guessed height.
  const unfilled = new WeakMap<Element, () => void>();
  /** Fills `node` in now, or as the reader nears it when it is `far` from the end. */
  const whenNear = (node: HTMLElement, fillIn: () => void, far: boolean) => (far ? void unfilled.set(node, fillIn) : fillIn());

  // What is read stays where it is while rows above it change height: one
  // takes its real height, a reply is filled in, the turns before are put
  // above. No engine's own scroll anchor serves: a view set by `scrollTop`
  // while a trackpad glides goes to where the page last knew it, behind the
  // glide, which WebKit then lets go of. So the chat keeps the place itself
  // (`overflow-anchor: none`), and moves no view that is moving:
  // - Groups within DRAWN screens of the view are drawn and rows within NEAR
  //   are filled in, so a row changes height out of sight.
  // - The rows the view starts at are noted, with where each stands in the
  //   column. Once one has moved, the column is lifted by as much, which
  //   leaves what shows and the view's scroll as they were.
  // - The view takes the lift once it rests, or at the top, where the lift
  //   would end the way up.
  let noted: { rows: [row: Element, at: number][]; width: number } | null = null;
  let rows: HTMLElement[] = []; // The rows drawn, in their order.
  const extent = new WeakMap<Element, number>(); // How much of its group each row took when last drawn, in pixels.
  let lifted = 0; // How far the column stands above its place, which the view has yet to take, in pixels.
  let resting = 0; // The timer that ends once the view has rested.
  let reaching = 0; // The frame in which more rows around the view are filled in.
  /** Where `row` stands in the column, whatever the view's scroll. */
  const standing = (row: Element) => row.getBoundingClientRect().top - column.getBoundingClientRect().top;
  /** Whether the group of `row` is let go, as that of no row is. */
  const letGo = (row: HTMLElement | undefined) => !row || row.parentElement!.classList.contains("far");
  /** Whether `row` is in the page's layout: it shows something, in a group that is drawn. */
  const inPage = (row: HTMLElement) => !row.hidden && !letGo(row);
  /** The last of `nodes` that starts at or above `top`, or else the first: one that shows nothing stands nowhere, and the next that shows answers for it. */
  function startOf(nodes: HTMLCollection, top: number) {
    let [low, high, start] = [0, nodes.length, -1];
    while (low < high) {
      const middle = (low + high) >> 1;
      let at = middle;
      while (at < high && (nodes[at] as HTMLElement).hidden) at++;
      if (at < high && nodes[at].getBoundingClientRect().top <= top) [start, low] = [at, at + 1];
      else high = middle;
    }
    return (nodes[start] ?? [...nodes].find((node) => !(node as HTMLElement).hidden)) as HTMLElement | undefined;
  }
  /** The row the view starts in, by its index, or -1 while its group is not drawn. */
  function startRow() {
    const top = scroll.getBoundingClientRect().top;
    const held = startOf(column.children, top);
    const row = held && !held.classList.contains("far") ? startOf(held.children, top) : undefined;
    return row ? rows.indexOf(row) : -1;
  }
  /** Notes the rows the view starts at, unless it follows the end. A view that starts in a group not drawn notes the group: its rows come to stand under its top. */
  function note() {
    noted = null;
    if (atEnd) return;
    const first: [Element, number][] = [];
    const start = startRow();
    for (let at = start; at >= 0 && !letGo(rows[at]) && first.length < KEPT; at++) if (!rows[at].hidden) first.push([rows[at], standing(rows[at])]);
    const held = start < 0 && startOf(column.children, scroll.getBoundingClientRect().top);
    if (held) first.push([held, standing(held)]);
    if (first.length) noted = { rows: first, width: column.clientWidth };
  }
  /** Stands the column `by` pixels above its place: what shows moves, and the view's scroll stays. */
  function raise(by: number) {
    lifted = by;
    column.style.marginTop = by ? `${-by}px` : "";
    scroll.classList.toggle("lifted", by >= 1);
  }
  /**
   * Has the view take the lift: it scrolls by as much, and the part of a pixel
   * it cannot scroll by stays lifted. A view at either end cannot take the
   * rest, which is let go of, so nothing of the chat stays out of reach.
   */
  function settle() {
    clearTimeout(resting);
    resting = 0;
    if (Math.abs(lifted) < 1 || !scroll.clientHeight) return;
    const before = column.getBoundingClientRect().top;
    const by = lifted;
    raise(0);
    scroll.scrollTo({ top: scroll.scrollTop + by });
    const left = column.getBoundingClientRect().top - before;
    const ended = scroll.scrollTop <= 0 || scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 1;
    raise(ended && Math.abs(left) >= 1 ? 0 : left);
  }
  /**
   * Has the view take the lift once it has been still for REST, counted again
   * when it has just `moved`; or at once at a top: the view's own, where a
   * column lifted would end the way up, or the column's, above which one
   * lowered would show nothing.
   */
  function settleSoon(moved = false) {
    if (Math.min(scroll.scrollTop, scroll.scrollTop + lifted) <= 0) return settle();
    if (moved) {
      clearTimeout(resting);
      resting = 0;
    }
    if (Math.abs(lifted) >= 1) resting ||= window.setTimeout(settle, REST);
  }
  /**
   * Lifts the column by as much as the rows noted have moved in it, which
   * keeps them where they show. A row taken away leaves the next to keep the
   * place, and a chat made narrower or wider wraps again, which `hold` keeps
   * the place through.
   */
  function stay() {
    const kept = noted?.width === column.clientWidth ? noted.rows.filter(([row]) => row.isConnected && inPage(row as HTMLElement)) : [];
    if (!kept.length) return void (noted = null);
    const now = kept.map(([row]) => standing(row));
    const by = now[0] - kept[0][1];
    noted!.rows = kept.map(([row], at) => [row, now[at]]);
    if (Math.abs(by) < 0.01) return;
    raise(lifted + by);
    settleSoon();
  }
  /**
   * Draws the groups within DRAWN screens of the view and lets go of those a
   * screen further: one let go stands at the height it had, its rows out of
   * the page's layout, which WebKit else pays for at every row of a long
   * chat whenever one changes. Tells how many it drew.
   */
  function spread(view: DOMRect) {
    const [top, bottom] = [view.top - DRAWN * view.height, view.bottom + DRAWN * view.height];
    // Every group is measured before one changes: a group drawn moves those after it.
    const near: HTMLElement[] = [];
    const far: [held: HTMLElement, height: number][] = [];
    for (const held of column.children as HTMLCollectionOf<HTMLElement>) {
      if (held.hidden) continue;
      const at = held.getBoundingClientRect();
      if (held.classList.contains("far")) {
        if (at.bottom > top && at.top < bottom) near.push(held);
      } else if (at.bottom < top - view.height || at.top > bottom + view.height) {
        // Each row's share of the height is kept, for a group whose rows change while it is let go.
        const its = [...held.children].filter((row) => !(row as HTMLElement).hidden);
        let from = at.top;
        its.forEach((row, nth) => {
          const to = its[nth + 1]?.getBoundingClientRect().top ?? at.bottom;
          extent.set(row, to - from);
          from = to;
        });
        far.push([held, at.height]);
      }
    }
    for (const [held, height] of far) {
      held.style.height = `${height}px`;
      held.classList.add("far");
    }
    near.forEach(bring);
    return near.length;
  }
  /** Brings the rows of the group `held` into the page's layout. */
  function bring(held: HTMLElement) {
    held.classList.remove("far");
    held.style.height = "";
  }
  /**
   * Fills in the rows within NEAR screens of `view`: those in it, then the
   * nearest above and below, MOST at a time, the rest in the frames after.
   * Tells how many it filled in.
   */
  function reach(view: DOMRect) {
    const [from, to] = [view.top - NEAR * view.height, view.bottom + NEAR * view.height];
    const start = startRow();
    if (start < 0) return 0;
    const more: (() => void)[] = [];
    let left = false; // Whether rows near the view wait for the next frame.
    const lay = (row: Element, must = false) => {
      const fillIn = unfilled.get(row);
      if (!fillIn) return;
      if (!must && more.length >= MOST) return void (left = true);
      unfilled.delete(row);
      more.push(fillIn);
    };
    // A row that shows nothing stands nowhere, and is passed over.
    const top = (at: number) => (rows[at].hidden ? -Infinity : rows[at].getBoundingClientRect().top);
    const bottom = (at: number) => (rows[at].hidden ? Infinity : rows[at].getBoundingClientRect().bottom);
    let below = start;
    for (; !letGo(rows[below]) && top(below) < view.bottom; below++) lay(rows[below], true);
    for (let at = start - 1; !letGo(rows[at]) && bottom(at) > from; at--) lay(rows[at]);
    for (let at = below; !letGo(rows[at]) && top(at) < to; at++) lay(rows[at]);
    for (const fillIn of more) fillIn();
    if (left) keepSoon();
    return more.length;
  }
  /**
   * Keeps what is read where it is, after anything that may have moved rows
   * or once the view has `moved`: lifts the column by as much as the rows
   * noted moved, draws the groups and fills in the rows around the view, and
   * notes the rows the view now starts at. Rows that come into view from
   * above grow against those noted before, already read, so they grow upward.
   */
  function keep(moved = false) {
    if (!inSight() || !scroll.clientHeight) return;
    stay();
    const view = scroll.getBoundingClientRect();
    // What was read may have left the view, by a key or the scroll bar: then what the view starts at stays.
    const first = noted?.rows[0][0].getBoundingClientRect();
    if (!first || first.bottom <= view.top || first.top >= view.bottom) note();
    let more = spread(view);
    stay();
    more += reach(view);
    stay();
    note();
    // A chat at its end stays there as the rows above it take their height.
    if (atEnd && more) scroll.scrollTop = scroll.scrollHeight;
    settleSoon(moved);
  }
  /** Keeps it at the next frame: a size watcher may change no row's size itself. */
  const keepSoon = () => (reaching ||= requestAnimationFrame(() => ((reaching = 0), keep())));
  let place: { from: number; turn: number; to: number } | null = null; // Where what was read lies in the record.
  let busy = false;
  let timer = 0;
  let atEnd = true; // Whether the reader is at the end, where what comes next is followed.
  let live = false; // Whether the chat runs the agent, which then tells the rows itself.
  let held = false; // Whether the session's terminal runs it, so the chat only reads.
  let elsewhere = false; // Whether another app runs the session, so the chat only reads until it lets go.
  let working = false; // Whether the agent is taking a turn.
  let began = Date.now(); // When the turn it takes began.
  let planned: string | null = null; // The task list told last in that turn, which a message sent into the turn leaves in hand.
  let counting = 0; // The clock the time a turn has taken counts up on while the chat shows.
  let said = ""; // What an agent that could not go on said of it.
  const asks: ChatAsk[] = []; // What the agent waits to be answered, the oldest first.
  let asked: { id: string; node: HTMLElement } | null = null; // The ask on the composer, which keeps what was picked on it.
  const queue: Message[] = []; // What was typed while the agent worked, to send when its turn ends.
  const mine: string[] = []; // The rows shown for what was sent, until the agent's own rows for it come.
  const faint = new Set<string>(); // Those of them the agent has not taken yet.
  const heard = new Set<string>(); // The rows the running agent has told, which have their places.
  const pics = new Map<string, string[]>(); // The pictures of the rows that have some, as addresses, once known.
  let sends = 0;
  let woke = false; // Whether the chat has asked for the agent since one last ended.
  let renewing = false; // Whether the agent ended for a newer build of itself, which starts in sight however General says to wait.
  /** Starts the agent, once until it ends, unless it runs or the session's terminal has it. */
  const wake = () => {
    if (live || held || woke || elsewhere) return;
    woke = true;
    lent.wake();
  };
  /** Starts it as a chat in sight does, so tabs behind others start nothing until they come forward. */
  const wakeInSight = () => inSight() && wake();
  let jobs: ChatJob[] = []; // What the agent runs in the background.
  const since = new Map<string, number>(); // When each piece of background work was first told, by its ID.
  let finished: (ChatJob & { took: number })[] = []; // Background work that ended while other work still ran.
  let ticking = 0; // The timer that keeps the times of background work current.
  let lifting = 0; // The timer that takes word of a limit away as it resets.
  let restoring: string | null = null; // The row whose files are to be put back, once the person says so.
  const fetched = new Set<string>(); // The sub-agents whose own records were asked for.
  const versions = new Map<string, number>(); // How often each row was told, so a row is drawn again only once it changed.
  let byAgent = new Map<string, Work[]>(); // Each sub-agent's rows, by the step that handed it the work, found once a draw.
  const closed = new Set<string>(); // The next-step boxes closed, by their step.
  let served = new Map<string, Preview>(); // The pages the agent served in its browser, by the step that started each, found once a draw.
  // While the agent tells rows faster than they can be drawn, a draw waits for
  // `later`, then for the next `frame`, and after each the page rests a few
  // times as long as the draw took, and at least a twentieth of a second, so
  // that it stays free to use.
  let later = 0;
  let frame = 0;
  let drawn = 0; // When the last draw ended.
  let rest = 0;
  let footShows = ""; // What the composer's surroundings last showed, so they are made again only when that changed.
  let flowing: Stream | null = null; // The reply being written, as far as it shows.
  let pinned: HTMLElement | null = null; // What was sent last, held at the top of the view with room beneath it.
  let flowFrame = 0;
  let render: typeof import("../markdown/markdown").render | null = null;
  const links: Links = { open: (path, line) => lent.open?.(path, line), web: lent.web, picture: async () => null, resolve: async () => null, run: lent.run };

  /** A path as the transcript shows it: from the session's folder when it lies in it. The folder may be told from `~`. */
  const home = folder ? slash(shortPath(folder)) : null;
  const shown = (path: string) => {
    const short = shortPath(path);
    return relative(short, home) ?? short;
  };

  const version = (id: string) => versions.get(id) ?? 0;
  const touch = (id: string) => versions.set(id, version(id) + 1);

  /** Draws once its rest is over, at a frame, however much is told meanwhile. */
  function soon() {
    if (later || frame) return;
    later = window.setTimeout(() => {
      later = 0;
      frame = requestAnimationFrame(() => draw());
    }, drawn + rest - performance.now());
  }

  /**
   * Puts `nodes` in the column as its rows, GROUP to a group. A group is
   * what is drawn near the view or let go far from it (`spread`); a new one
   * waits at a guessed height until it is drawn. A row stays in its group, so
   * a draw moves few: one new goes into the group of the row before it while
   * that has room, and else into a group of its own.
   */
  function group(nodes: HTMLElement[]) {
    const groups = new Map<HTMLElement, HTMLElement[]>();
    let last: HTMLElement | null = null;
    for (const node of nodes) {
      const own = node.parentElement?.parentElement === column ? node.parentElement : null;
      // A group left behind takes no more rows: its rows after one put between them go on with that one.
      if (own && own !== last && !groups.has(own)) last = own;
      else if (!last || (own !== last && groups.get(last)!.length >= GROUP)) sized.observe((last = el("div", { className: "rows far" })));
      if (!groups.has(last!)) groups.set(last!, []);
      groups.get(last!)!.push(node);
    }
    for (const [held, its] of groups) {
      // A group whose rows are as they were is left alone: each draw passes every group of a long chat.
      if (its.length === held.childElementCount && its.every((row, nth) => held.children[nth] === row)) continue;
      fill(held, its);
      // One whose rows show nothing takes no room between the groups.
      held.hidden = its.every((row) => row.hidden);
      // One let go, or not yet drawn, stands as high as its rows did or may.
      if (held.classList.contains("far")) held.style.height = `${its.reduce((sum, row) => sum + (row.hidden ? 0 : (extent.get(row) ?? GUESSED[row.classList[0]] ?? 60)), 0)}px`;
    }
    for (const held of column.children) if (!groups.has(held as HTMLElement)) sized.unobserve(held);
    fill(column, [...groups.keys()]);
    rows = nodes;
  }

  /** The node drawn under `key` from `shows`, made again only when that has changed. */
  function piece(key: string, shows: string, make: () => HTMLElement) {
    const kept = made.get(key);
    if (kept?.shows === shows) return kept.node;
    const fresh = make();
    if (kept) {
      // A row made again in a group let go takes as much of it as its old one did.
      if (extent.has(kept.node)) extent.set(fresh, extent.get(kept.node)!);
      // It keeps the reader's place where its old one did.
      for (const row of noted?.rows ?? []) if (row[0] === kept.node) row[0] = fresh;
    }
    made.set(key, { shows, node: fresh });
    return fresh;
  }

  /** The text of the row `id`, as far as it has come. */
  const textOf = (id: string) => (items.get(id) as { text?: string } | undefined)?.text ?? "";

  /**
   * A reply as it is written: one node, kept while the text comes, which lets
   * the text out a little each frame, smoothly however it arrives, and draws
   * each block once it has ended, so only the block still growing is drawn
   * again and what the reader looks at above it stays still.
   */
  function writer(id: string) {
    const tail = el("div", { className: "part" });
    const node = el("div", { className: "reply writing" }, tail);
    flowing = { id, node, tail, shown: textOf(id).length, settled: 0, at: 0 };
    paint(flowing);
    return node;
  }

  /** Lets out more of the reply being written, at the next frame and each after it until it has caught up. */
  function flow() {
    const stream = flowing;
    if (!stream || flowFrame) return;
    flowFrame = requestAnimationFrame(() => {
      flowFrame = 0;
      if (flowing !== stream) return;
      const text = textOf(stream.id);
      const behind = text.length - stream.shown;
      if (behind <= 0) {
        // Its turn over and all of it out, the reply is drawn whole.
        stream.at = 0;
        if (!working) (flowing = null), soon();
        return;
      }
      // What waits comes out at a pace set by the time gone, not the frames
      // drawn: a tenth of it each 15 ms, and at least 300 characters a second,
      // faster once the turn is over; never half a character.
      const now = performance.now();
      const gone = Math.min(250, now - (stream.at || now - 16));
      stream.at = now;
      const share = 1 - Math.exp(-gone / (working ? 150 : 50));
      let shown = stream.shown + Math.max(Math.ceil(behind * share), Math.ceil(gone * 0.3));
      if (/[\uD800-\uDBFF]/.test(text[shown - 1] ?? "")) shown += 1;
      stream.shown = Math.min(text.length, shown);
      paint(stream);
      flow();
    });
  }

  /** Draws what shows of the reply being written: blocks that have ended once each, and the one still growing anew. */
  function paint(stream: Stream) {
    const shows = textOf(stream.id).slice(0, stream.shown);
    const cut = blocksEnd(shows, stream.settled);
    if (cut > stream.settled) {
      const part = el("div", { className: "part" });
      render?.(part, shows.slice(stream.settled, cut), folder ?? "/", links);
      stream.node.insertBefore(part, stream.tail);
      stream.settled = cut;
    }
    const growing = shows.slice(stream.settled);
    stream.tail.hidden = !growing.trim();
    if (render) render(stream.tail, growing, folder ?? "/", links, true);
    else stream.tail.textContent = growing;
  }

  /** A file's name that opens the file, where it can. */
  function pathLink(step: Step) {
    const { open } = lent;
    const path = step.path ?? step.title;
    if (!open) return el("span", { className: "path", textContent: shown(path), title: path });
    const link = el("a", { className: "path", textContent: shown(path), title: path });
    link.addEventListener("click", (event) => {
      event.stopPropagation();
      open(path, step.line);
    });
    return link;
  }

  /** What a step did, in a line. */
  function told(item: Work): Child[] {
    if (item.row === "thought") return ["Thought", el("span", { className: "dim", textContent: musing(item.text).title })];
    if (item.does === "read") return ["Read ", pathLink(item)];
    if (item.does === "edit") {
      const { added, removed } = changed([item]);
      const lines = counts(added, removed);
      const { changes } = lent;
      if (changes) {
        lines.title = "Show in Changes";
        lines.addEventListener("click", (event) => {
          event.stopPropagation();
          changes();
        });
      }
      return ["Edited ", pathLink(item), lines];
    }
    return [el("span", { className: item.title === item.input ? "given" : "", textContent: item.title })];
  }

  /** The steps and thoughts a sub-agent took for the step `id`, as told while it ran or read from its own record. */
  const kids = (id: string) => byAgent.get(id) ?? [];

  /** Reads what the sub-agent of `step` kept, once, to show under it. */
  function fetchKids(step: Step) {
    if (!step.agent || fetched.has(step.agent)) return;
    fetched.add(step.agent);
    lent.subagent(step.agent).then((reply) => {
      for (const event of reply.events) {
        if (event.event !== "item" || items.has(event.id) || !isWork(event)) continue;
        items.set(event.id, { ...event, within: step.id });
        touch(event.id);
        order.push(event.id);
      }
      touch(step.id);
      soon();
    }, () => {});
  }

  /** One line of work: its sign, what it did and how long it took, with what it was given and answered under it when unfolded. */
  function line(item: Work) {
    const kind: Kind = item.row === "thought" ? "thought" : item.does;
    const took = item.took ? el("span", { className: "took", textContent: lasted(item.took) }) : null;
    const head = opener(item.id, "line", el("span", { className: "sign" }, lent.icon(SIGNS[kind])), el("span", { className: "what" }, ...told(item)), took);
    // A thought that is only its heading, as Codex often keeps, has nothing to unfold.
    head.disabled = item.row === "thought" && !musing(item.text).rest.length;
    const state = item.row === "step" ? item.state : "done";
    return el("div", { className: `step ${state}` }, head, unfolded.has(item.id) ? detail(item) : null);
  }

  /** What a step was given and answered, shown when it is unfolded. */
  function detail(item: Work) {
    const box = el("div", { className: "detail" });
    if (item.row === "thought") {
      const paragraphs = musing(item.text).rest.map((part) => {
        const heading = HEADING.exec(part)?.[1];
        return heading ? el("strong", { textContent: heading }) : el("div", { textContent: part });
      });
      box.append(el("div", { className: "thinking" }, ...paragraphs));
      return box;
    }
    // A sub-agent's own work shows under the step that handed it over.
    if (item.does === "agent") {
      const under = kids(item.id);
      if (!under.length) fetchKids(item);
      if (under.length) box.append(el("div", { className: "steps" }, ...under.map(line)));
    }
    for (const hunk of item.hunks ?? []) box.append(hunkOf(hunk.lines));
    const given = item.does === "read" || item.does === "edit" || item.input === item.title ? "" : item.input;
    const answer = item.hunks?.length ? "" : item.output.replace(/\s+$/, "");
    const answered = answer ? el("pre", { className: item.state === "failed" ? "answer failed" : "answer", textContent: answer }) : null;
    // A command and what it printed read as one console.
    if (item.does === "run") box.append(el("div", { className: "console" }, el("pre", { className: "given", textContent: item.input }), answered));
    else box.append(...(given ? [el("pre", { className: "given", textContent: given })] : []), ...(answered ? [answered] : []));
    if (item.cut) box.append(el("div", { className: "dim", textContent: "Cut at 4,000 characters" }));
    const pictures = shots([item]);
    if (pictures) box.append(pictures);
    return box;
  }

  /** A line that unfolds what lies under it, and remembers that it did. */
  function opener(id: string, className: string, ...children: Child[]) {
    const line = el("button", { className, type: "button" }, lent.icon("fold"), ...children);
    line.setAttribute("aria-expanded", String(unfolded.has(id)));
    line.addEventListener("click", () => {
      if (!unfolded.delete(id)) unfolded.add(id);
      draw();
    });
    return line;
  }

  /** The work between two replies: one line that says what was done, its steps under it, and each step's own under that. */
  function work(key: string, work: Work[]) {
    const steps = work.filter(isStep);
    const kinds = [...new Set(work.map((item): Kind => (item.row === "thought" ? "thought" : item.does)))];
    const thought = work.reduce((sum, item) => sum + (item.row === "thought" ? (item.took ?? 0) : 0), 0);
    const parts = kinds.map((kind) => (kind === "thought" && thought ? `thought ${lasted(thought)}` : DID[kind](steps.filter((step) => step.does === kind))));
    const failed = steps.filter((step) => step.state === "failed").length;
    const running = steps.some((step) => step.state === "running");
    const said = parts.join(" · ");
    const { added, removed } = changed(steps);
    const sum = opener(
      key,
      "sum",
      el("span", { className: "did", textContent: said[0].toUpperCase() + said.slice(1) + (running ? "…" : "") }),
      added || removed ? counts(added, removed) : null,
      failed ? el("span", { className: "failed", textContent: `${failed} failed` }) : null,
      // What the agent saw, as Claude's desktop app shows it, at the line's end.
      unfolded.has(key) ? null : shots(steps, 3),
    );
    const box = el("div", { className: `work${running ? " running" : ""}` }, sum, ...pages(steps));
    if (!unfolded.has(key)) return box;
    // A thought the agent kept no words of has nothing to unfold, and only its time is told, above.
    const rows = work.filter((item) => item.row === "step" || item.text.trim()).map(line);
    box.append(el("div", { className: "steps" }, ...rows));
    return box;
  }

  /**
   * Something that happened to the conversation. A compaction holds the
   * summary it left, folded under it as in Claude's desktop app; another
   * note says itself in the agent's words, where it gave some.
   */
  function notice(item: ChatItem & { row: "note" }) {
    if (item.note !== "compacted" || !item.text) return el("div", { className: `notice ${item.note}` }, el("span", { textContent: item.text || NOTES[item.note] }));
    const line = el("div", { className: `notice ${item.note}` }, opener(item.id, "summary", el("span", { textContent: NOTES.compacted })));
    return el("div", { className: "compaction" }, line, unfolded.has(item.id) ? el("div", { className: "detail" }, el("div", { className: "thinking", textContent: item.text.trim() })) : null);
  }

  /** Questions the agent asked, each with what the person answered, as Claude's desktop app draws them once answered. */
  function questioned(step: Step) {
    const unanswered = step.state === "running" ? "Waiting for an answer" : "Not answered";
    const pairs = step.asked!.map((asked) =>
      el(
        "div",
        { className: "pair" },
        el("p", { className: "question", textContent: asked.question }),
        el("p", { className: asked.answer.length ? "answer" : "answer none", textContent: asked.answer.join(", ") || unanswered }),
      ),
    );
    return el("div", { className: "asked" }, ...pairs);
  }

  /**
   * The agent's task list, as Claude's desktop app draws it: each task with a
   * mark for how it stands. The one in hand turns while the list is the turn's
   * under way, and is `still` in a list that was left.
   */
  function todo(tasks: (ChatItem & { row: "tasks" })["tasks"], still: boolean, agents = 0) {
    const rows = tasks.map((task) => el("div", { className: `task ${task.state}` }, el("span", { className: "mark" }), el("span", { className: "text" }, ...withCode(task.text))));
    // The sub-agents at work show under the task in hand, as in Claude's desktop app.
    if (agents) {
      const under = rows.findLastIndex((_, at) => tasks[at].state === "running");
      rows.splice(under < 0 ? rows.length : under + 1, 0, el("div", { className: "agents", textContent: `${agents} sub-agent${agents === 1 ? "" : "s"} working` }));
    }
    return el("div", { className: still ? "todo still" : "todo" }, ...rows);
  }

  /** How many sub-agents work now: those handed work in the turn under way, and those in the background. */
  function agentsAtWork() {
    const handed = order.filter((id) => { const item = items.get(id)!; return isStep(item) && !item.within && item.does === "agent" && item.state === "running"; });
    return (working ? handed.length : 0) + jobs.filter((job) => job.does === "agent").length;
  }

  /** What the agent is doing now, in a few words: the step it runs, or thinking, or writing. */
  function doing() {
    const turn = order.slice(order.findLastIndex((id) => { const item = items.get(id)!; return item.row === "said" && item.by === "you"; }) + 1).map((id) => items.get(id)!);
    const step = turn.findLast((item): item is Step => isStep(item) && item.state === "running");
    if (step) {
      const what = step.title.length > 60 ? `${step.title.slice(0, 59)}…` : step.title;
      const verbs: Record<ChatStep["does"], string> = { run: "Running", read: "Reading", edit: "Editing", search: "Searching", fetch: "Fetching", agent: "Handing over", other: "Using" };
      return `${verbs[step.does]} ${step.does === "read" || step.does === "edit" ? nameOf(what) : what}…`;
    }
    const last = turn.at(-1);
    return last?.row === "thought" ? "Thinking" : last?.row === "said" && last.by === "agent" ? "Writing" : "Working";
  }

  /** The turn under way, as Claude's desktop app shows it: a stirring mark, what the agent does, and how long the turn has taken. */
  function activity() {
    return el("div", { className: "activity" }, el("span", { className: "stir" }, el("i"), el("i"), el("i")), el("span", { className: "doing" }), el("span", { className: "since", textContent: lasted(Date.now() - began) }));
  }

  /**
   * The pages the agent opened in the browser of Claude's desktop app, by the
   * step that opened each: the address and title its tab last told, the last
   * screenshot of it, and whether it is still open, until the agent stops its
   * server or closes its tab. A start that reuses a server still open moves its
   * card to that start.
   */
  function previews() {
    const found = new Map<string, Preview>();
    const named = (text: string, key: string) => new RegExp(`"${key}":\\s*"?([^",}\\s]+)`).exec(text)?.[1];
    let last: Preview | undefined;
    for (const id of order) {
      const step = items.get(id)!;
      if (step.row !== "step" || step.within) continue;
      const tool = BROWSER.exec(step.tool)?.[1];
      if (!tool) continue;
      if (tool === "preview_start") {
        const port = named(step.output, "port");
        const url = named(step.input, "url");
        if ((!port && !url) || step.state === "failed") continue;
        const serverId = named(step.output, "serverId");
        const reused = serverId ? [...found].find(([, preview]) => preview.open && preview.serverId === serverId) : undefined;
        if (reused) found.delete(reused[0]);
        last = { ...reused?.[1], address: url ?? `http://localhost:${port}/`, serverId, tabId: named(step.output, "tabId"), open: true };
        found.set(id, last);
      } else if (tool === "preview_stop" || tool === "tabs_close") {
        const key = tool === "preview_stop" ? "serverId" : "tabId";
        const gone = named(step.input, key);
        for (const preview of found.values()) if (gone && preview[key] === gone) preview.open = false;
        continue;
      } else if (step.pictures && last?.open) {
        last.shot = [id, step.pictures - 1];
      }
      // Each browser tool tells its tabs, as `tabId seed: "Title" ("http://…")`.
      for (const [, tab, title, address] of step.output.matchAll(/tabId (\S+): "((?:[^"\\]|\\.)*)" \("([^"]+)"\)/g))
        for (const preview of found.values()) if (preview.open && preview.tabId === tab) Object.assign(preview, { title: title.replace(/\\(.)/g, "$1"), address });
    }
    return found;
  }

  /**
   * The pages a stretch of work opened, as Claude's desktop app shows them: one
   * still open is its last screenshot over its title and address, with Open,
   * which shows it in Web, and a menu; one closed is a line that says so.
   */
  function pages(steps: Step[]) {
    return steps.flatMap((step) => {
      const preview = served.get(step.id);
      if (!preview) return [];
      const host = new URL(preview.address).host;
      const sign = el("span", { className: "sign" }, lent.icon("web"));
      if (!preview.open) return [el("div", { className: "page closed" }, sign, el("div", { className: "said" }, el("b", { textContent: host }), el("span", { textContent: "Closed" })))];
      const title = preview.title?.trim();
      const said = el("div", { className: "said" }, el("b", { textContent: title || host }), el("span", { textContent: title ? `${host}, opened in browser pane` : "Opened in browser pane" }));
      const open = button("open", "Open", `Open ${host}`, () => lent.web(preview.address));
      const more: HTMLButtonElement = button("more", lent.icon("more"), "More", () =>
        menu(more, [menuItem("Open in browser", () => lent.outside(preview.address)), menuItem("Copy address", () => navigator.clipboard.writeText(preview.address).then(() => lent.tell("Copied"), () => lent.tell("Could not copy")))]),
      );
      const look = preview.shot ? el("div", { className: "look" }, pictureOf(...preview.shot)) : null;
      return [el("div", { className: "page" }, look, el("div", { className: "caption" }, look ? null : sign, said, open, more))];
    });
  }

  /** A button that copies `text` and, as in Claude's desktop app, turns to a check for a moment to say so. */
  function copier(className: string, label: string, text: string) {
    const copy: HTMLButtonElement = button(className, lent.icon("copy"), label, () =>
      navigator.clipboard.writeText(text).then(
        () => {
          copy.replaceChildren(lent.icon("check"));
          copy.classList.add("copied");
          setTimeout(() => (copy.replaceChildren(lent.icon("copy")), copy.classList.remove("copied")), 1500);
        },
        () => lent.tell("Could not copy"),
      ),
    );
    return copy;
  }

  /**
   * The box Claude's desktop app ends a turn with: what is now true, and, while
   * it is the latest and the chat can send, what it asks, with buttons that
   * answer it as a reply. Closed, it shows no more.
   */
  function nextStep(step: Step, answers: boolean) {
    const given = (callOf(step)?.given ?? {}) as { recap?: string; ask?: string; replies?: string[] };
    if (!given.recap || closed.has(step.id)) return null;
    const close = button("close", lent.icon("close"), "Close", () => (closed.add(step.id), draw()));
    const labels = answers && given.ask && Array.isArray(given.replies) ? given.replies.filter((label) => typeof label === "string" && label) : [];
    const replies = labels.map((label, at) => button(at ? "reply" : "reply primary", label, label, () => send({ text: label, pictures: [] })));
    return el(
      "div",
      { className: "next" },
      el("div", { className: "body" }, el("p", { className: "recap" }, ...withCode(given.recap)), labels.length ? el("p", { className: "asking" }, ...withCode(given.ask!)) : null),
      close,
      replies.length ? el("div", { className: "replies" }, ...replies) : null,
    );
  }

  /**
   * What a turn that has ended took and what it changed, with a way to copy
   * its answer, whose buttons wait until the reader nears it when it is `far`.
   */
  function ending(turn: ChatItem[], far: boolean) {
    const times = turn.flatMap((item) => (item.at === undefined ? [] : [item.at + ((isWork(item) && item.took) || 0)]));
    const took = times.length > 1 ? Math.max(...times) - times[0] : 0;
    const reply = turn.findLast((item) => item.row === "said" && item.by === "agent");
    if (!took && !reply) return null;
    const line = el("div", { className: "turn" }, took ? el("span", { textContent: lasted(took) }) : null);
    if (!reply) return line;
    // A fork holds the conversation through this answer: up to what the person
    // said next, as the record holds it when asked, or else the whole of it.
    const forkHere = () => {
      const next = order.slice(order.indexOf(turn.at(-1)!.id) + 1).map((id) => items.get(id)!).find((item) => item.row === "said" && item.by === "you");
      lent.fork?.(next && !faint.has(next.id) && !next.id.startsWith("typed:") ? next.id : "", "", composer.values());
    };
    line.classList.add("answered");
    whenNear(line, () => {
      if (reply.row === "said") line.append(copier("copy", "Copy the answer", reply.text));
      if (lent.fork) line.append(button("copy", lent.icon("fork"), "Fork from here", forkHere));
    }, far);
    return line;
  }

  /**
   * Whether `path` is one of the session's own files: in its folder, or given
   * from there. A scratch file elsewhere is not. macOS's `/tmp`, `/var` and
   * `/etc` are its `/private` ones, and a path may be told either way.
   */
  const plain = (path: string) => shortPath(path).replace(/^\/private(?=\/(?:tmp|var|etc)\/)/, "");
  const ours = (path: string) => !home || !/^[/~]/.test(path) || inside(plain(path), plain(home));

  /** The edits a turn made that took to the session's own files, by the file each changed, in the order they were first made. */
  function editsOf(turn: ChatItem[]) {
    const files = new Map<string, Step[]>();
    for (const step of turn.filter(isStep)) {
      if (step.does !== "edit" || step.state !== "done" || !step.path || !ours(step.path)) continue;
      files.set(step.path, [...(files.get(step.path) ?? []), step]);
    }
    return files;
  }

  /**
   * The files a turn changed, as Claude's desktop app lists them as a turn
   * ends: each with the lines added and taken away, opened by a click, and,
   * on the last turn, Undo, which asks before putting them back as they were
   * before the message that began it. Several files go under a line that
   * counts them, which shows them in Changes.
   */
  function changedFiles(files: Map<string, Step[]>, undo: string | null) {
    const { open, changes } = lent;
    const undoing = undo && lent.restore ? button("undo", "Undo", "Put these files back as they were", () => ((restoring = undo), drawFoot())) : null;
    const rows = [...files].map(([path, steps]) => {
      const { added, removed } = changed(steps);
      const name = el(open ? "a" : "span", { className: "name", textContent: nameOf(path), title: path });
      if (open) name.addEventListener("click", () => open(path, null));
      return el("div", { className: "file" }, fileIcon(path), name, counts(added, removed));
    });
    if (rows.length === 1) {
      rows[0].append(undoing ?? "");
      return el("div", { className: "changed" }, ...rows);
    }
    const all = changed([...files.values()].flat());
    const head = el(changes ? "a" : "span", { className: "count", textContent: `${rows.length} files changed`, title: changes ? "Show in Changes" : "" });
    if (changes) head.addEventListener("click", changes);
    return el("div", { className: "changed" }, el("div", { className: "file head" }, head, counts(all.added, all.removed), undoing ?? ""), ...rows);
  }

  /**
   * The `nth` picture of a row, what the person said or what a step answered,
   * fetched from the record once and kept. A click shows it whole.
   */
  function pictureOf(id: string, nth: number) {
    const picture = el("img", { alt: "Picture" });
    const known = pics.get(id)?.[nth];
    if (known) picture.src = known;
    else
      lent.picture(id, nth, place?.from ?? 0).then((found) => {
        if (!found) return picture.replaceWith(el("span", { className: "dim", textContent: "Picture" }));
        picture.src = found;
        pics.set(id, Object.assign(pics.get(id) ?? [], { [nth]: found }));
      });
    picture.addEventListener("click", (event) => {
      event.stopPropagation();
      if (picture.src) enlarge(picture.src);
    });
    return picture;
  }

  /**
   * A visual the agent drew, as HTML or SVG in a shadow root of its own, so
   * its styles stay in it while the chat's colours reach it. Nothing in it
   * runs or reaches out: scripts, frames, handlers and outside addresses are
   * taken out first.
   */
  function visual(step: Step) {
    const { title, code } = callOf(step)!.given;
    if (typeof code !== "string" || !code.trim()) return null;
    const drawn = el("div", { className: "visual" });
    if (typeof title === "string") drawn.setAttribute("aria-label", title.replaceAll("_", " "));
    const made = document.createElement("template");
    made.innerHTML = code;
    // An SVG `set` or `animate` could turn a link into script, so they go with the rest.
    for (const node of made.content.querySelectorAll("script, iframe, frame, object, embed, link, meta, base, form, set, animate")) node.remove();
    for (const node of made.content.querySelectorAll("*"))
      for (const { name, value } of [...node.attributes])
        if (name.startsWith("on") || (/^(?:src|href|xlink:href|action|formaction|srcset)$/.test(name) && !/^(?:#|data:image\/)/i.test(value.trim()))) node.removeAttribute(name);
    const root = drawn.attachShadow({ mode: "open" });
    root.append(el("style", { textContent: VISUAL }), made.content);
    return drawn;
  }

  /** A picture over the whole window, sidebar too, until a click or Escape puts it away. */
  function enlarge(src: string) {
    const shown = el("div", { className: "enlarged", tabIndex: -1 }, el("img", { src, alt: "Picture" }));
    const away = () => shown.remove();
    shown.addEventListener("click", away);
    shown.addEventListener("keydown", (event) => event.key === "Escape" && (event.stopPropagation(), away()));
    document.body.append(shown);
    shown.focus();
  }

  /** The pictures steps answered with: the first few of a stretch of work's, as small as its line, or a step's own, larger. */
  function shots(steps: Step[], most?: number) {
    const all = steps.flatMap((step) => Array.from({ length: step.pictures ?? 0 }, (_, nth) => [step.id, nth] as const));
    if (!all.length) return null;
    const shown = all.slice(0, most).map(([id, nth]) => pictureOf(id, nth));
    const more = all.length - shown.length;
    return el("span", { className: most ? "shots" : "shots whole" }, ...shown, more > 0 ? el("span", { className: "more", textContent: `+${more}` }) : null);
  }

  /**
   * What the person said, on its own side: its pictures, fetched from the
   * record unless they are known, over its words, with what can be done from
   * it under them, made as the reader nears it when it is `far` from the end.
   */
  function you(id: string, text: string, pictures: number, far: boolean) {
    const shown = Array.from({ length: pictures }, (_, nth) => pictureOf(id, nth));
    // What the agent has taken can be forked from, and its files put back as they were before it.
    const taken = !faint.has(id) && !id.startsWith("typed:");
    const acts = el("div", { className: "acts" });
    // A command of the agent's own shows as one, before what it was given.
    const command = /^\/[\w:.-]+/.exec(text)?.[0];
    const words = command ? [el("span", { className: "command", textContent: command }), ...withCode(text.slice(command.length))] : withCode(text);
    const bubble = el("div", { className: "bubble" }, shown.length ? el("div", { className: "pictures" }, ...shown) : null, ...words);
    const row = el("div", { className: `you${faint.has(id) ? " sent" : ""}` }, bubble, acts);
    whenNear(row, () => acts.append(
      copier("", "Copy", text),
      ...(taken && lent.fork ? [button("", lent.icon("fork"), "Fork from here", () => lent.fork?.(id, text, composer.values()))] : []),
      ...(taken && lent.restore ? [button("", lent.icon("again"), "Put back files changed since", () => ((restoring = id), drawFoot()))] : []),
    ), far);
    return row;
  }

  /** Draws every row told, in the record's order, making again only what has changed. */
  function draw() {
    clearTimeout(later);
    cancelAnimationFrame(frame);
    later = frame = 0;
    const start = performance.now();
    const nodes: HTMLElement[] = [];
    const used = new Set<string>();
    byAgent = new Map();
    served = previews();
    for (const id of order) {
      const item = items.get(id)!;
      if (!item.within || !isWork(item)) continue;
      const under = byAgent.get(item.within);
      if (under) under.push(item);
      else byAgent.set(item.within, [item]);
    }
    const put = (key: string, shows: string, make: () => HTMLElement | null) => {
      const drawn = piece(key, shows, () => make() ?? el("div", { hidden: true }));
      used.add(key);
      nodes.push(drawn);
    };
    // Word of a limit stands on the composer, not in the transcript; the task list shows where it was last told,
    // or, told in the turn under way, at its foot while the turn lasts, as Claude's desktop app keeps it under the
    // latest message. A list with every task done goes once the turn ends, as the agents clear their own; so does any
    // once the agent has answered, for an agent often gives its answer rather than check off the last steps, unless
    // sub-agents still work on it. One whose turn was stopped or failed stays as it stood.
    const listed = order.findLast((id) => { const item = items.get(id)!; return item.row === "tasks" && item.tasks.length > 0; });
    const lastSaid = order.findLastIndex((id) => { const item = items.get(id)!; return item.row === "said" && item.by === "you"; });
    const pinned = working && listed && (listed === planned || order.indexOf(listed) > lastSaid) ? (items.get(listed) as ChatItem & { row: "tasks" }) : undefined;
    const finished = (id: string) => {
      if ((items.get(id) as ChatItem & { row: "tasks" }).tasks.every((task) => task.state === "done")) return true;
      const since = order.slice(order.indexOf(id) + 1).map((id) => items.get(id)!).filter((item) => !item.within && item.row !== "tasks" && item.row !== "limit");
      // The agent has answered where its words, or its next-step box, are the last before the person's next message, or of all.
      const answered = since.some((item, at) => {
        const next = since[at + 1];
        return ((item.row === "said" && item.by === "agent") || isNext(item)) && (next ? next.row === "said" && next.by === "you" : !working);
      });
      return answered && !jobs.some((job) => job.does === "agent");
    };
    const lastTasks = listed && (pinned || !finished(listed)) ? listed : undefined;
    const all = order.map((id) => items.get(id)!).filter((item): item is Exclude<ChatItem, { row: "limit" }> => !item.within && (item.row !== "tasks" || (item.id === lastTasks && !pinned)) && item.row !== "limit");
    // The reply still being written is drawn a block at a time until it ends: the last row while the agent works,
    // so an earlier reply, as the one before what was just sent, stays drawn.
    const last = all.at(-1);
    const writing = (working && last?.row === "said" && last.by !== "you" ? last.id : undefined) ?? (flowing && flowing.shown < textOf(flowing.id).length ? flowing.id : undefined);
    let turn: ChatItem[] = [];
    let run: Work[] = [];
    let latest: Step | undefined; // The next-step box of the last turn, once it has ended.
    const endRun = () => {
      const steps = run;
      run = [];
      if (!steps.length) return;
      const key = `work:${steps[0].id}`;
      // A sub-agent's work is drawn with its step, so a line told under it draws the run again.
      const under = steps.flatMap((step) => kids(step.id));
      const ids = [key, ...steps.map((step) => step.id), ...under.map((step) => step.id)];
      // A page it served shows the screenshots and the closing that come later.
      const previewed = steps.flatMap((step) => served.get(step.id) ?? []).map((preview) => `${preview.open}:${preview.shot}:${preview.title}:${preview.address}`);
      const shows = `${ids.map((id) => `${id}:${version(id)}`).join()}|${ids.filter((id) => unfolded.has(id)).join()}|${previewed}`;
      put(key, shows, () => work(key, steps));
    };
    const endTurn = (last: boolean) => {
      endRun();
      // The last turn has ended once the agent answered and nothing still runs; an earlier one has, whatever it ended on.
      const open = last && (working || turn.at(-1)?.row !== "said" || turn.some((item) => isStep(item) && item.state === "running" && !isNext(item)));
      const of = turn;
      turn = [];
      // A transcript that opens with the person's message ends an empty turn first.
      if (open || !of.length) return;
      // The latest box asks and answers; an earlier one keeps only what it said was true.
      const next = of.findLast(isNext) as Step | undefined;
      const versions = of.map((item) => `${item.id}:${version(item.id)}`).join();
      // The files it changed stand above the line that ends it; the last turn's can be put back.
      const files = editsOf(of);
      const first = of[0];
      const begun = first.row === "said" && first.by === "you" && !faint.has(first.id) && !first.id.startsWith("typed:") ? first.id : null;
      const undo = last && !working ? begun : null;
      if (files.size) put(`files:${first.id}`, `${versions}:${undo}`, () => changedFiles(files, undo));
      if (of.length > 1) put(`turn:${first.id}`, versions, () => ending(of, far && !made.has(`turn:${first.id}`)));
      // The latest stands last, under the task list, as in Claude's desktop app.
      if (next && last) latest = next;
      else if (next) put(`next:${next.id}`, `${version(next.id)}:false:${closed.has(next.id)}`, () => nextStep(next, false));
    };
    const near = all.length - FILLED;
    let far = false; // Whether the row drawn is far from the end, where what is not in sight waits to be made.
    for (const [at, item] of all.entries()) {
      far = at < near;
      if (item.row === "said" && item.by === "you") endTurn(false);
      turn.push(item);
      // Questions still asked stand on the composer; once answered, or left, they stand here with their answers.
      if (isQuestion(item)) {
        endRun();
        const open = asks.some((ask) => ask.step === item.id);
        put(item.id, `${version(item.id)}:${open}`, () => (open ? null : questioned(item as Step)));
        continue;
      }
      if (isVisual(item)) {
        endRun();
        put(item.id, `${version(item.id)}`, () => visual(item));
        continue;
      }
      if (isWork(item)) {
        run.push(item);
        continue;
      }
      endRun();
      // The next-step box stands at the end of its turn.
      if (isNext(item)) continue;
      if (item.row === "tasks") {
        put(item.id, `${version(item.id)}:left`, () => todo(item.tasks, true));
        continue;
      }
      const shows = `${version(item.id)}`;
      if (item.row === "note") put(item.id, `${shows}:${unfolded.has(item.id)}`, () => notice(item));
      else if (item.by === "you") put(item.id, `${shows}:${faint.has(item.id)}`, () => you(item.id, item.text, item.pictures ?? 0, far && !made.has(item.id)));
      else
        put(item.id, item.id === writing ? "writing" : shows, () => {
          if (item.id === writing) return writer(item.id);
          const said = el("div", { className: "reply" });
          const before = made.get(item.id)?.node;
          const fillIn = () => render?.(said, item.text, folder ?? "/", links, false, before);
          // One drawn before may be in sight, and is filled in at once.
          whenNear(said, fillIn, far && !made.has(item.id));
          return said;
        });
    }
    endTurn(true);
    if (pinned) {
      const agents = agentsAtWork();
      put(pinned.id, `${version(pinned.id)}:${agents}`, () => todo(pinned.tasks, false, agents));
    }
    if (latest) {
      const next = latest;
      const answers = !held && !elsewhere;
      put(`next:${next.id}`, `${version(next.id)}:${answers}:${closed.has(next.id)}`, () => nextStep(next, answers));
    }
    // One mark stands for the whole turn, and only its words change, so its animation never starts over.
    const stirring = (now: string) => {
      put("activity", "", activity);
      const words = made.get("activity")!.node.querySelector(".doing")!;
      if (words.textContent !== now) words.textContent = now;
    };
    if (working && !asks.length) stirring(doing());
    else if (!working && jobs.length) {
      // A turn may end while work it started goes on; the agent takes up its results when it ends.
      const agents = jobs.every((job) => job.does === "agent");
      stirring(`Waiting for ${jobs.length} ${agents ? "sub-agent" : "background task"}${jobs.length === 1 ? "" : "s"}`);
    }
    if (said) put("said", said, () => el("div", { className: "notice failed" }, el("span", { textContent: said })));
    // A chat with nothing said yet says whom it speaks to, where, and how to begin.
    if (!nodes.length && (place || live)) {
      put("empty", "", () => el("div", { className: "empty" }, lent.mark(), el("p", { className: "who", textContent: lent.agent }), folder ? el("p", { className: "where", textContent: shown(folder) }) : null, el("p", { className: "hint", textContent: "Type / for a command, or @ for a file" })));
    }
    for (const key of made.keys()) if (!used.has(key)) made.delete(key);
    group(nodes);
    // The end is followed before its groups are drawn, so no frame shows it without them.
    if (atEnd && inSight()) scroll.scrollTop = scroll.scrollHeight;
    keep();
    drawn = performance.now();
    rest = Math.min(600, Math.max(50, (drawn - start) * 4));
  }

  /** Takes what a reading told: rows told before keep their place, and new ones go after them, or before for an earlier stretch. */
  function take(reply: ChatReply, earlier: boolean) {
    const read: string[] = [];
    for (const event of reply.events) {
      if (event.event !== "item") continue;
      const before = items.get(event.id);
      // A row read again as it was keeps its node, and what is selected in it.
      if (!before || JSON.stringify(before) !== JSON.stringify(event)) touch(event.id);
      items.set(event.id, event);
      read.push(event.id);
    }
    const told = read.length > 0;
    const shown = new Set(order);
    if (earlier) order = [...read.filter((id) => !shown.has(id)), ...order];
    else among(read);
    const first = !place;
    place = earlier ? { ...place!, from: reply.from } : { from: first ? reply.from : place!.from, turn: reply.turn, to: reply.to };
    // A follow that found nothing new has nothing to draw.
    if (!told && !first && !earlier) return;
    draw();
    drawList();
  }

  /** Reads the record's end, then what comes since; `before` reads the stretch that ends where what is shown starts. */
  async function look(before = false) {
    if (busy) return;
    busy = true;
    const was = place?.from;
    try {
      // What was drawn before Markdown could be is drawn again.
      if (!render) {
        render = (await import("../markdown/markdown")).render;
        made.clear();
      }
      // An agent whose record ADE cannot read tells every row itself.
      if (lent.record === "none") return draw();
      if (before) {
        const reply = await lent.read({ before: place!.from });
        // A chat that let go of its rows meanwhile reads its end again, and not this stretch.
        return place ? take(reply, true) : undefined;
      }
      const reply = await lent.read(place ? { from: place.turn, seen: place.to } : {});
      // A record that is no longer what was followed starts over.
      if (place && reply.from !== place.turn) forget();
      take(reply, false);
    } catch (error) {
      // What already shows stays; an empty chat says what went wrong.
      if (!rows.length) group([el("div", { className: "notice failed" }, el("span", { textContent: (error as Error).message }))]);
    } finally {
      busy = false;
    }
    // What was read starts elsewhere now: at the record's end, or a stretch nearer its start.
    if (place && place.from !== was) fillUp(!before);
  }

  /**
   * Brings the turns before those read: after a reading of the record's
   * `end`, which is short so that a chat opens at once, and while the turns
   * do not fill the view, as no scroll could bring them then.
   */
  function fillUp(end = false) {
    if (!busy && place && place.from > 0 && (end || (inSight() && scroll.scrollHeight - scroll.clientHeight < EDGE))) look(true);
  }

  /** Lets go of every row, to read the record from its end again. */
  function forget() {
    items.clear();
    order = [];
    place = null;
    mine.length = 0;
    faint.clear();
    heard.clear();
    // A sub-agent's rows are asked for again with its step's.
    fetched.clear();
    flowing = null;
    pinned = null;
    room();
  }

  /**
   * Puts the rows `ids` names, in its order, among those shown: each one not
   * shown yet before the next that is, and the rest at the end. An agent found
   * running after ADE quit tells again what it printed since it started,
   * whose earlier turns go above the last one, which the record may have
   * shown already.
   */
  function among(ids: string[]) {
    const shown = new Set(order);
    const waiting = new Set<string>();
    for (const id of ids) {
      if (!shown.has(id)) waiting.add(id);
      else if (waiting.size) {
        order.splice(order.indexOf(id), 0, ...waiting);
        for (const placed of waiting) shown.add(placed);
        waiting.clear();
      }
    }
    order.push(...waiting);
  }

  /** Takes what the agent told as it works: rows, text added to one, something it asks, the end of its turn, and what it says of itself. */
  function tell(events: ChatEvent[]) {
    const told: string[] = []; // The rows told for the first time, in order.
    for (const event of events) {
      if (event.event === "facts") {
        composer.offer(event);
        if (event.jobs) keepJobs(event.jobs);
        for (const setting of event.settings ?? []) {
          const value = wanted[setting.name];
          if (!value || !setting.choices.length) continue;
          delete wanted[setting.name];
          if (value !== setting.now && setting.choices.some((choice) => choice.value === value)) lent.set(setting.name, value);
        }
        continue;
      }
      if (event.event === "turn") {
        working = false;
        planned = null;
        asks.length = 0;
        faint.clear();
        continue;
      }
      // Word that another app runs the session stands in the composer's place, not in the transcript.
      if ("row" in event && event.row === "note" && event.note === "elsewhere") {
        elsewhere = true;
        continue;
      }
      // A note tells what was done, as files put back with no turn under way, and sets nothing to work.
      const noted = "row" in event && event.row === "note";
      if (!working && !noted) began = Date.now();
      working ||= !noted;
      if (event.event === "ask") {
        asks.push(event);
      } else if (event.event === "settled") {
        // The agent settled it itself, so the person no longer answers it.
        const settled = asks.findIndex((ask) => ask.id === event.id);
        if (settled >= 0) asks.splice(settled, 1);
      } else if (event.event === "more") {
        const item = items.get(event.id);
        if (item && (item.row === "said" || item.row === "thought")) {
          item.text += event.text;
          touch(event.id);
          if (flowing?.id === event.id) flow();
        }
      } else {
        // The agent repeats what it was told, and its row takes the place of the one shown meanwhile:
        // the one with the same words, or the oldest it has not taken, if it words it otherwise.
        const typed = event.row === "said" && event.by === "you";
        const shown = typed ? (mine.find((id) => (items.get(id) as { text?: string }).text === event.text) ?? mine.find((id) => faint.has(id))) : undefined;
        if (shown) {
          // Its place goes to the agent's row, unless that row has one already.
          order.splice(order.indexOf(shown), 1, ...(items.has(event.id) ? [] : [event.id]));
          mine.splice(mine.indexOf(shown), 1);
          items.delete(shown);
          faint.delete(shown);
          if (pics.has(shown)) pics.set(event.id, pics.get(shown)!);
        }
        // A row told again, as a step that ends, says nothing of where those told with it go.
        if (!heard.has(event.id)) told.push(event.id);
        heard.add(event.id);
        if (event.row === "tasks") planned = event.id;
        items.set(event.id, event);
        touch(event.id);
      }
    }
    among(told);
    // What waited for the turn's end goes to the agent now.
    if (!working && queue.length) return send(queue.shift()!);
    if (!atEnd) jump.classList.add("fresh");
    // An ask or a turn's end shows with the rows it follows; text as it streams waits for the frame.
    if (events.some((event) => event.event === "ask" || event.event === "settled" || event.event === "turn")) draw();
    else soon();
    drawFoot();
  }

  /** What is typed, taken as words alone: pictures attached stay where they are. */
  function words() {
    const message = composer.take();
    if (message?.pictures.length) composer.restore([{ text: "", pictures: message.pictures }]);
    return message?.text ?? "";
  }

  /** Takes what is typed: as the answer to what the agent asks, to send once the agent is free, or to send at once if `now`. */
  function submit(now: boolean) {
    const ask = asks[0];
    if (ask?.ask === "question") {
      const text = words();
      return text ? answer(ask, { answer: "choices", choices: ask.questions.map(() => [text]) }) : undefined;
    }
    // What is typed while the agent asks leave goes with a refusal.
    const message = ask ? null : composer.take();
    if (!message) return;
    if (working && !now) queue.push(message);
    else return send(message);
    drawFoot();
  }

  /** Tells the agent `message`, and shows it until the agent's own row for it comes. */
  function send(message: Message) {
    const id = `typed:${++sends}`;
    items.set(id, { id, row: "said", by: "you", text: message.text, pictures: message.pictures.length });
    order.push(id);
    mine.push(id);
    faint.add(id);
    if (message.pictures.length) pics.set(id, message.pictures.map(address));
    if (!working) began = Date.now();
    working = true;
    said = "";
    lent.send(message.text, message.pictures);
    draw();
    drawFoot();
    pin(id);
  }

  /**
   * Brings the row `id` to the top of the view, as Claude's desktop app brings
   * what you send, with room beneath it for the reply. The reply then grows
   * into that room, and nothing it brings moves the view: the reader scrolls.
   */
  function pin(id: string) {
    const row = made.get(id)?.node;
    if (!row?.isConnected) return;
    atEnd = false;
    pinned = row;
    bring(row.parentElement!);
    room();
    settle();
    scroll.scrollTo({ top: pinned.offsetTop - PINNED, behavior: "smooth" });
  }

  /** Keeps room beneath what was pinned for the view to hold it at its top, as the view changes size. */
  function room() {
    // What was pinned stands nowhere while its group is let go: the room stays as it was.
    if (pinned?.isConnected && !inPage(pinned)) return;
    const height = pinned?.isConnected ? `${pinned.offsetTop - PINNED + scroll.clientHeight}px` : "";
    if (column.style.minHeight !== height) column.style.minHeight = height;
  }

  /** Stops the agent's turn. What waited for the turn's end is given back, to send or not. */
  function stop() {
    composer.restore(queue.splice(0));
    lent.stop();
    drawFoot();
  }

  function answer(ask: ChatAsk, given: ChatAnswer) {
    asks.splice(asks.indexOf(ask), 1);
    lent.answer(ask.id, given);
    draw();
    drawFoot();
  }

  /**
   * The agent's questions as a card over the composer, one to a page as in Claude's desktop app: its choices, each
   * with what it means, a field for words of the person's own where the agent takes them, and Skip and Next or Submit.
   */
  function questionCard(ask: ChatAsk & { ask: "question" }) {
    const { questions } = ask;
    const picked = questions.map(() => new Set<string>());
    const written = questions.map(() => "");
    let page = 0;
    const body = el("div", { className: "page" });
    const send = () => answer(ask, { answer: "choices", choices: questions.map((_, at) => [...picked[at], ...(written[at].trim() ? [written[at].trim()] : [])]) });
    const go = (to: number) => {
      if (to >= questions.length) return send();
      page = to;
      show();
    };
    function show() {
      const question = questions[page];
      const chosen = picked[page];
      const mark = () => el("span", { className: question.many ? "mark many" : "mark" });
      const options = question.choices.map((choice) => {
        const option = el("button", { className: `option${chosen.has(choice.label) ? " on" : ""}`, type: "button" }, mark(), el("span", { className: "words" }, el("span", { className: "label", textContent: choice.label }), choice.detail ? el("span", { className: "detail", textContent: choice.detail }) : null));
        option.addEventListener("click", () => {
          const was = chosen.has(choice.label);
          if (!question.many) {
            chosen.clear();
            written[page] = "";
          }
          if (was) chosen.delete(choice.label);
          else chosen.add(choice.label);
          show();
        });
        return option;
      });
      const other = question.other ? el("input", { className: "own", type: "text", placeholder: "Other", value: written[page] }) : null;
      other?.addEventListener("input", () => {
        written[page] = other.value;
        if (!question.many && other.value.trim()) chosen.clear();
        for (const option of options) option.classList.toggle("on", chosen.has(option.querySelector(".label")!.textContent!));
        row?.classList.toggle("on", !!other.value.trim());
      });
      other?.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        go(page + 1);
      });
      const row = other ? el("label", { className: `option other${written[page].trim() ? " on" : ""}` }, mark(), other) : null;
      const last = page === questions.length - 1;
      const pager =
        questions.length > 1
          ? el(
              "span",
              { className: "pager" },
              button("", lent.icon("back"), "The question before", () => go(page - 1)),
              el("span", { textContent: `${page + 1} of ${questions.length}` }),
              button("", lent.icon("next"), "The next question", () => go(page + 1)),
            )
          : null;
      if (pager) (pager.firstElementChild as HTMLButtonElement).disabled = page === 0;
      if (pager) (pager.lastElementChild as HTMLButtonElement).disabled = last;
      const skip = button("", "Skip", last ? "Send the answers, leaving this one unanswered" : "Leave this one unanswered", () => {
        chosen.clear();
        written[page] = "";
        go(page + 1);
      });
      const next = button("primary", last ? "Submit" : "Next", last ? "Send the answers" : "The next question", () => go(page + 1));
      body.replaceChildren(
        el("div", { className: "head" }, el("p", { className: "what", textContent: question.text }), pager),
        ...(question.many ? [el("p", { className: "hint", textContent: "Choose any" })] : []),
        el("div", { className: "options" }, ...options, row),
        el("div", { className: "choices end" }, skip, next),
      );
    }
    show();
    return el("div", { className: "ask questions" }, body);
  }

  /** What the agent asks, as a card over the composer: leave, a plan, or questions with their choices. */
  function card(ask: ChatAsk) {
    // What is typed goes with a refusal, as what to do instead.
    const deny = () => answer(ask, { answer: "deny", note: words() });
    if (ask.ask === "question") return questionCard(ask);
    if (ask.ask === "plan") {
      const plan = el("div", { className: "plan" });
      render?.(plan, ask.plan, folder ?? "/", links);
      const act = el("div", { className: "choices" }, button("primary", "Approve", "Go on with this plan", () => answer(ask, { answer: "allow" })), button("", "Keep planning", "Refuse it, with what you typed as what to change", deny));
      return el("div", { className: "ask" }, el("p", { textContent: "Approve this plan?" }), plan, act);
    }
    const step = ask.step ? items.get(ask.step) : undefined;
    // A command is shown whole unless the line above already says it all.
    const given = step?.row === "step" && step.does === "run" && step.input !== ask.what ? el("pre", { className: "given", textContent: step.input }) : null;
    // An edit shows the change it asks leave for.
    const change = step?.row === "step" && step.does === "edit" ? proposed(step) : [];
    const shown = change.length ? hunkOf(change) : null;
    const act = el(
      "div",
      { className: "choices" },
      button("primary", "Allow", "Allow it this once", () => answer(ask, { answer: "allow" })),
      ask.always ? button("", ask.always, "Allow it, and this from now on", () => answer(ask, { answer: "always" })) : null,
      button("", "Deny", "Refuse it, with what you typed as what to do instead", deny),
    );
    return el("div", { className: "ask" }, el("p", { textContent: `Allow ${[ask.tool, ask.what].filter(Boolean).join(" · ")}?` }), given, shown, act);
  }

  /** A message that waits for the agent's turn to end, with ways to send it now, change it or drop it. */
  function queued(message: Message) {
    const out = () => queue.splice(queue.indexOf(message), 1);
    const pictures = message.pictures.length;
    const count = pictures ? el("span", { className: "dim", textContent: pictures === 1 ? "1 picture" : `${pictures} pictures` }) : null;
    const edit = () => {
      composer.restore(out());
      lent.drafted();
      composer.focus();
      drawFoot();
    };
    const drop = () => {
      out();
      drawFoot();
    };
    return el("div", { className: "queued" }, el("span", { className: "text", textContent: message.text }), count, button("", lent.icon("send"), "Send now", () => send(out()[0])), button("", lent.icon("edit"), "Edit", edit), button("", lent.icon("trash"), "Drop", drop));
  }

  /** The latest word of a limit of the person's plan, until it resets. */
  function lastLimit() {
    const id = order.findLast((id) => items.get(id)!.row === "limit");
    const limit = id === undefined ? undefined : (items.get(id) as ChatItem & { row: "limit" });
    return limit && !(limit.resets && limit.resets <= Date.now()) ? limit : undefined;
  }

  /** The work the agent runs in the background, as Claude's desktop app lists it: each with how long it has run and a way to stop it, and what has finished. */
  function background() {
    const job = (job: ChatJob, time: HTMLElement, act: HTMLElement | null) => el("div", { className: "job" }, el("span", { className: "sign" }, lent.icon(SIGNS[job.does])), el("span", { className: "text", textContent: job.title }), time, act);
    const running = jobs.map((one) => {
      const begun = since.get(one.id) ?? Date.now();
      const time = el("span", { className: "since", textContent: lasted(Date.now() - begun) });
      time.dataset.since = `${begun}`;
      return job(one, time, button("", lent.icon("stop"), "Stop", () => lent.halt(one.id)));
    });
    const all = jobs.length > 1 ? button("all", "Stop all", "Stop all the background work", () => jobs.forEach((one) => lent.halt(one.id))) : null;
    const head = el("div", { className: "head" }, el("span", { textContent: `Running ${jobs.length}` }), all);
    const done = finished.length
      ? el("details", { className: "finished" }, el("summary", { textContent: `Finished ${finished.length}` }), ...finished.map((one) => job(one, el("span", { className: "since", textContent: lasted(one.took) }), null)))
      : null;
    return el("div", { className: "background" }, head, ...running, ...(done ? [done] : []));
  }

  /**
   * The latest word of a limit of the person's plan, and the work the agent
   * runs in the background, each with a way to stop it.
   */
  function drawList() {
    const limit = lastLimit();
    const reached = limit ? el("div", { className: "reached", textContent: limit.text }) : null;
    listed.replaceChildren(...(reached ? [reached] : []), ...(jobs.length ? [background()] : []));
  }

  /** Takes the background work the agent tells, noting when each began and what ended while other work still runs. */
  function keepJobs(now: ChatJob[]) {
    const at = Date.now();
    for (const job of jobs) {
      if (now.some((still) => still.id === job.id)) continue;
      finished.push({ ...job, took: at - (since.get(job.id) ?? at) });
      since.delete(job.id);
    }
    for (const job of now) if (!since.has(job.id)) since.set(job.id, at);
    jobs = now;
    if (!jobs.length) finished = [];
    clearInterval(ticking);
    // The times of the work still running keep current.
    ticking = jobs.length ? window.setInterval(() => {
      for (const node of listed.querySelectorAll<HTMLElement>("[data-since]")) node.textContent = lasted(Date.now() - Number(node.dataset.since));
    }, 1000) : 0;
  }

  /** Asks whether to put back the files changed since a message of the person's. */
  function restoreCard(row: string) {
    const act = el(
      "div",
      { className: "choices" },
      button("primary", "Put back", "Put the files back as they were before this message", () => {
        restoring = null;
        lent.restore?.(row);
        drawFoot();
      }),
      button("", "Cancel", "Leave the files as they are", () => ((restoring = null), drawFoot())),
    );
    return el("div", { className: "ask" }, el("p", { textContent: "Put back the files the agent changed since this message?" }), act);
  }

  /** Draws what stands under the transcript: what the agent asks, what waits to be sent, and the composer, or word that the terminal has the session. */
  function drawFoot() {
    const ask = asks[0];
    if (restoring && !ask) {
      asked = null;
      asking.replaceChildren(restoreCard(restoring));
    } else if (ask?.id !== asked?.id || !ask) {
      asked = ask ? { id: ask.id, node: card(ask) } : null;
      asking.replaceChildren(...(asked ? [asked.node] : []));
    }
    // The task list, background work, word of a limit and what waits are made
    // again only when one of them changed, not as each row streams in.
    const limit = lastLimit();
    // Word of a limit goes as it resets.
    clearTimeout(lifting);
    if (limit?.resets) lifting = window.setTimeout(drawFoot, limit.resets - Date.now());
    const shows = JSON.stringify([limit && version(limit.id), jobs, queue.map((message) => [message.text, message.pictures.length])]);
    if (shows !== footShows) {
      footShows = shows;
      drawList();
      waiting.replaceChildren(...queue.map(queued));
    }
    foot.classList.toggle("held", held);
    foot.classList.toggle("elsewhere", elsewhere && !held);
    const hint = held ? "Its terminal runs this session" : ask?.ask === "question" ? "Or type your answer" : ask?.ask === "plan" ? "What to change, if you keep planning" : ask ? "What to do instead, if you deny" : `Message ${lent.agent}`;
    composer.set({ held: held || elsewhere, working, hint });
  }
  // While the session's terminal runs it, a bar says so in the composer's place, with the ways on.
  foot.append(
    el(
      "div",
      { className: "handed" },
      lent.icon("shell"),
      el("span", { className: "what", textContent: "Running in its terminal" }),
      button("show", "Show terminal", "Turn to the terminal", () => lent.terminal()),
      button("take", "Continue here", "End it in the terminal, and go on in the chat", () => lent.take()),
    ),
    // While another app runs the session, as Codex's own app says: close it there, try again, or branch off.
    el(
      "div",
      { className: "handed elsewhere" },
      lent.icon("lock"),
      el("span", { className: "what" }, el("strong", { textContent: "Open in another app" }), el("span", { textContent: "Close it there to continue here." })),
      button("retry", "Retry", "Try again to continue here", () => {
        elsewhere = false;
        drawFoot();
        lent.retry();
      }),
      lent.fork ? button("branch", "Branch chat", "Start a new chat from this conversation", () => lent.fork?.("", "", composer.values())) : null,
    ),
  );
  if (typed) composer.restore([{ text: typed, pictures: [] }]);
  drawFoot();
  // Control-C stops the agent's turn, as in a terminal, and with none under
  // way ends a session typed in a shell, which gives the tab back to the shell.
  node.addEventListener("keydown", (event) => {
    if (event.key !== "c" || !event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (working) stop();
    else if (lent.quit) lent.quit();
    else return;
    event.preventDefault();
  });
  // A browser hands dropped files to the page itself; the window says where its own were dropped.
  node.addEventListener("dragover", (event) => event.dataTransfer?.types.includes("Files") && event.preventDefault());
  node.addEventListener("drop", (event) => {
    event.preventDefault();
    if (!held) composer.attach([...(event.dataTransfer?.files ?? [])]);
  });

  // A chat opens at its end, and stays there as its rows first take their
  // room, or once the reader asks for the end. Only the reader leaves it, by
  // the wheel, a key, the scroll bar or sending, and nothing the agent writes
  // moves what is read. Scrolling towards the top brings the turns before.
  scroll.addEventListener("wheel", (event) => event.deltaY < 0 && (atEnd = false), { passive: true });
  scroll.addEventListener("keydown", (event) => ["ArrowUp", "PageUp", "Home"].includes(event.key) && (atEnd = false));
  scroll.addEventListener("pointerdown", (event) => event.offsetX > scroll.clientWidth && (atEnd = false));
  /** Shows the way to the end while there is much below, marked once something new has come. */
  const marks = () => {
    const below = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
    jump.hidden = atEnd || below < EDGE;
    if (jump.hidden) jump.classList.remove("fresh");
  };
  scroll.addEventListener("scroll", () => {
    // WebKit scrolls a view to its top as its pane hides, and back as it shows: no reader asked for the turns before.
    if (!scroll.clientHeight) return;
    keep(true);
    marks();
    // A reader on the way up is read ahead of, so the turns before come before the top does.
    if (place && place.from > 0 && scroll.scrollTop + lifted < (atEnd ? EDGE : Math.max(EDGE, AHEAD * scroll.clientHeight))) look(true);
  });
  // A view with nothing to scroll fires no scroll, so turning the wheel up at the top asks for the turns before too.
  scroll.addEventListener("wheel", (event) => event.deltaY < 0 && place && place.from > 0 && scroll.scrollTop + lifted < EDGE && look(true), { passive: true });
  // At the end, it stays there as the transcript grows or the foot takes more
  // room; otherwise what is read stays where it is as a row changes size, and
  // the room beneath what was sent changes.
  const sized = new ResizeObserver(() => {
    // The room changes the column's own size, so it waits for the frame after. A chat read in a tab out of sight
    // is first laid out here, as its tab comes forward, and may then be too short to scroll.
    requestAnimationFrame(() => (room(), fillUp()));
    if (atEnd) scroll.scrollTop = scroll.scrollHeight;
    stay();
    keepSoon();
    marks();
  });
  for (const watched of [column, scroll]) sized.observe(watched);

  return {
    node,
    hold() {
      if (node.hidden || atEnd || !scroll.clientHeight) return () => {};
      const view = scroll.getBoundingClientRect();
      const middle = view.top + view.height / 2;
      const crossing = (nodes: HTMLCollection) => [...nodes].find((child) => child.getBoundingClientRect().bottom > middle);
      // What is in the middle of the view keeps its place: within a long reply, the block there, as a narrower
      // pane wraps the text above it again; a diagram, a code block or a table as a whole.
      let anchor = crossing(column.children);
      for (let inner = anchor && crossing(anchor.children); inner && !anchor!.matches(".diagram, pre, table, svg"); inner = crossing(inner.children)) anchor = inner;
      if (!anchor) return () => {};
      const held = anchor;
      const offset = held.getBoundingClientRect().top - view.top;
      return () => {
        if (held.isConnected) scroll.scrollTop += held.getBoundingClientRect().top - scroll.getBoundingClientRect().top - offset;
      };
    },
    show(on) {
      node.hidden = !on;
      clearInterval(timer);
      clearInterval(counting);
      // A chat closed or turned away holds no clock, which would keep it all.
      if (!on) return;
      // The time a turn has taken counts up, without drawing the chat again.
      counting = window.setInterval(() => {
        const since = working && inSight() && node.querySelector(".activity .since");
        if (since) since.textContent = lasted(Date.now() - began);
      }, 1000);
      // The composer is measured now that it shows.
      drawFoot();
      // The agent starts as its chat shows, unless General says to wait for
      // typing, so what it runs with, its commands and its context are there
      // before anything is typed; one whose record ADE cannot read starts
      // anyway, as it tells the session itself.
      if (lent.wakes() || renewing || lent.record === "none") wakeInSight();
      look();
      // The groups around the view are drawn before it shows, wherever the view was left.
      keepSoon();
      // Out of sight it reads nothing, and catches up when it shows again. An
      // agent the chat runs tells its rows itself, once the record it writes
      // is there: a new session's or a fork's comes a moment after it starts.
      timer = window.setInterval(() => {
        if (!inSight()) return;
        // A tab that comes forward starts its agent as one opened in sight does.
        if (lent.wakes() || renewing || lent.record === "none") wake();
        if (!live || (lent.record === "same" && !place?.to)) look();
      }, timing.chat);
    },
    focus: () => (held ? scroll.focus({ preventScroll: true }) : composer.focus()),
    tell,
    set(now) {
      // An agent that is not running leaves its turn and what it asked behind,
      // and gives back what waited for it. The record then tells it all, with
      // what the agent only said while it ran: what a command printed.
      const ended = live && !now.live;
      // The session's terminal let it go, as for Continue here: the chat's agent may start.
      const freed = held && !now.live && !now.held;
      // An agent whose record ADE cannot read tells it all again as it starts.
      if (!live && now.live && lent.record === "none") forget();
      if (!now.live) {
        working = false;
        planned = null;
        keepJobs([]);
        asks.length = 0;
        composer.restore(queue.splice(0));
        composer.offer(null);
      }
      ({ live, held } = now);
      if (live) renewing = false;
      elsewhere = !now.live && (now.elsewhere ?? elsewhere);
      said = now.said ?? said;
      if (ended) {
        woke = false;
        if (lent.record !== "none") forget();
        look();
      }
      draw();
      drawFoot();
      if (freed && lent.wakes()) wakeInSight();
    },
    draft: () => composer.text(),
    drop: (paths) => void (held || composer.drop(paths)),
    say(text) {
      const now = !working;
      if (now) send({ text, pictures: [] });
      else {
        queue.push({ text, pictures: [] });
        drawFoot();
      }
      return now;
    },
    spoken: () => order.flatMap((id) => { const item = items.get(id)!; return item.row === "said" && !item.within ? [{ by: item.by, text: item.text }] : []; }),
    renew() {
      Object.assign(wanted, composer.chosen());
      renewing = true;
    },
  };
}
