// A chat's composer: what the person types, and what goes along with it.
// Pictures are attached by pasting, dropping or choosing them; a `/` at the
// start lists the agent's commands and an `@` finds a file by its name, as
// Files' filter does. The box holds only that, `+` and the button that
// sends; under it, as in Claude's desktop app, what the agent may be told to
// run with shows as quiet menus, and a ring how much of the plan limit that
// binds its model is used.
// What an agent last started with, and its commands, are kept, so they show
// before it starts and tells them again. ↑ and ↓ step back and forth
// through what the person said in the session, as a shell's history, and
// ⇧⇥ turns to the agent's next mode.

import { button, el, keep, kept, targetOf } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { closeMenu, menu, menuItem, menuRule } from "../shared/menu";
import { nameOf, parentOf, score } from "../shared/path";
import type { ChatCommand, ChatFacts, ChatSetting, Limit, Picture, Plan } from "../shared/types";
import { contextRow } from "./context";

/** What is typed, with the pictures attached to it. */
export interface Message {
  text: string;
  pictures: Picture[];
}

/** What a composer needs of its chat. */
export interface ComposerLent {
  /** The agent's name, under which what it last told is kept for the next chat. */
  agent: string;
  icon(name: string): SVGElement;
  /** Every file's name under the session's folder, from there. */
  names(): Promise<string[]>;
  /** A picture file as a `data:` address, or null for a file that is none. */
  read(path: string): Promise<string | null>;
  /** Asks the agent to change one of its settings, or to start with it; `later` when the running agent does not tell that setting, so its next start takes it. */
  set(name: string, value: string, later?: boolean): void;
  /** Sends what is typed: when the agent is free, or at once if `now`. */
  submit(now: boolean): void;
  stop(): void;
  /** Says that what is typed or attached is no longer what it was. */
  changed(): void;
  /** What the person said in the session's transcript, the earliest first. */
  said?(): string[];
  tell(message: string): void;
  /** The agent's plan limits, as last known, or asked of the agent `fresh`; none for an agent that has no plan ADE reads. */
  limits?(fresh: boolean): Promise<Plan | null>;
  /** Shows every agent's usage, in Settings. */
  usage?(): void;
  /** Shows a file the agent loaded, beside the chat, where the session's files are this Mac's. */
  open?(path: string): void;
}

export interface Composer {
  node: HTMLElement;
  focus(): void;
  /** What is typed, as it stands. */
  text(): string;
  /** What is typed and attached, which the composer then lets go, or null when there is nothing. */
  take(): Message | null;
  /** Puts `messages` back in front of what is typed and attached. Nothing is told of the change. */
  restore(messages: Message[]): void;
  /** Attaches the pictures among `files`. */
  attach(files: File[]): void;
  /** Attaches the pictures among the files at `paths`, and mentions the others. */
  drop(paths: string[]): void;
  /** Takes what the agent says it offers; nothing, once no agent runs. */
  offer(facts: ChatFacts | null): void;
  /** What the agent runs with, by setting, as far as it said. */
  values(): Record<string, string>;
  /** What the agent runs with that differs from what it started with, as the person chose it. */
  chosen(): Record<string, string>;
  /** Shows how things stand: whether the session's terminal has it, whether the agent works, and what to type. */
  set(now: { held: boolean; working: boolean; hint: string }): void;
}

const TAKEN = ["image/png", "image/jpeg", "image/gif", "image/webp"]; // The pictures an agent takes.
const LARGEST = 5 << 20; // And the most bytes of one.
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
const LISTED = 50; // The most files a list offers. An agent's commands are all listed.
const NAMES_FOR = 10_000; // How long the names of every file are trusted, in milliseconds.
const ROUND = 2 * Math.PI * 6; // The usage ring's length.

/** What each agent last told, by `commands-` or `settings-` and its name. */
const known = new Map<string, unknown[]>();

function recall<T>(what: string): T[] {
  if (!known.has(what)) {
    try {
      known.set(what, JSON.parse(kept(what) ?? "[]"));
    } catch {
      known.set(what, []);
    }
  }
  return known.get(what) as T[];
}

function remember(what: string, told: unknown[]) {
  known.set(what, told);
  keep(what, JSON.stringify(told));
}

/** A picture as an address a page can draw. */
export const address = (picture: Picture) => `data:${picture.kind};base64,${picture.data}`;

/** When a limit resets, as Claude's desktop app says it: a time today, else the day and time. */
function resetsAt(seconds: number) {
  const at = new Date(seconds * 1000);
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
}

/**
 * The limit that binds a model, as Claude's desktop app rings it: of the
 * limits that hold for every model and those named for this one, as
 * `Weekly · Fable` for Fable 5.2, the most used. Before the model is known,
 * or when none is named for it, the most used of all.
 */
export function binding(limits: Limit[], model: string) {
  const words = model.toLowerCase();
  const holds = (limit: Limit) => {
    const scope = limit.name.split(" · ")[1]?.toLowerCase();
    return !scope || scope === "all models" || words.includes(scope);
  };
  const fitting = words.trim() ? limits.filter(holds) : [];
  return (fitting.length ? fitting : limits).reduce((most, limit) => (limit.used > most.used ? limit : most));
}

/** Each composer on the page, by its node, with how it takes a picture carried from another. */
const takers = new WeakMap<Element, (picture: Picture) => boolean>();

/** A file's path as a message mentions it. */
const mention =(path: string) => (/\s/.test(path) ? `@"${path}" ` : `@${path} `);

export function makeComposer(lent: ComposerLent): Composer {
  const box = el("textarea", { rows: 1, spellcheck: false });
  box.setAttribute("aria-label", "Message");
  const attached = el("div", { className: "attached", hidden: true });
  const list = el("div", { className: "offers", hidden: true });
  list.setAttribute("role", "listbox");
  const settings = el("div", { className: "options" });
  const modes = el("div", { className: "modes" }); // The mode, after the model and effort.
  const chooser = el("input", { type: "file", accept: TAKEN.join(","), multiple: true, hidden: true });
  const add = button("add", lent.icon("add"), "Attach pictures", () => chooser.click());
  const go = button("go", lent.icon("send"), "Send", () => (stops() ? lent.stop() : lent.submit(false)));
  const ring = button("ring", "", "Usage", () => (shows(ring) ? closeMenu() : openRing()));
  ring.hidden = true;
  ring.innerHTML = `<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="6" stroke-dasharray="0 ${ROUND.toFixed(2)}"/></svg>`;
  const bar = el("div", { className: "bar" }, add, chooser, go);
  const frame = el("div", { className: "frame" }, list, attached, box, bar);
  const node = el("div", { className: "composer" }, frame, el("div", { className: "under" }, settings, modes, ring));
  // A click in the box beside what is typed is a click in it.
  frame.addEventListener("click", (event) => (event.target === frame || event.target === bar) && box.focus());
  let pictures: Picture[] = [];
  takers.set(node, (picture) => {
    if (box.disabled) return false;
    pictures.push(picture);
    changed();
    box.focus();
    return true;
  });
  let commands = recall<ChatCommand>(`commands-${lent.agent}`);
  let told: ChatSetting[] = []; // The settings the running agent told.
  let picked: Record<string, string> = {}; // Values chosen before it told them.
  let context: ChatFacts["context"] | null = null;
  const unfolded = new Set<string>(); // What is unfolded of the usage menu's Context row, kept while the chat is.
  let startedWith = new Map<string, string>(); // The first value of each setting the running agent told.
  let working = false;
  let plan: Plan | null | undefined; // The plan's limits, as last read; undefined until then.
  let asking = false; // Whether the agent is being asked for them.
  let quotas: HTMLElement | null = null; // The usage menu's rows, while it shows.
  let shownAs = ""; // How things stood when last told.
  let offered: { rows: { node: HTMLElement; text: string; from: number }[]; at: number } | null = null; // The list that is open, and the row chosen in it.
  let listing = 0; // Counts the lists drawn, so a slow one never replaces a newer.
  let names: { at: number; all: Promise<string[]> } | null = null;
  const sent: string[] = []; // What was sent from here, the last last; the latest may not be in the transcript yet.
  let back = 0; // Where ↑ and ↓ stand in what was said, counted back from the latest; 0 is the box as typed.
  let stepping: string[] = []; // What was said as ↑ first found it, which stays put while the transcript grows.
  /** What was said, the latest last, each once in a row. */
  const history = () => {
    // The transcript holds what was said in order; only what was just sent may not be in it yet.
    const told = lent.said?.() ?? sent;
    const last = sent.at(-1);
    const said = told.map((text) => text.trim());
    return [...said, ...(last && said.at(-1) !== last ? [last] : [])].filter((text, at, all) => text && text !== all[at + 1]);
  };

  /** Whether the button stops the agent: while it works and there is nothing to send. */
  const stops = () => working && !box.value.trim() && !pictures.length;

  /** Fits the box to what is typed, and the button to what it would do. */
  function fit() {
    go.replaceChildren(lent.icon(stops() ? "stop" : "send"));
    go.title = stops() ? "Stop" : "Send";
    go.classList.toggle("ready", stops() || Boolean(box.value.trim()) || pictures.length > 0);
    go.setAttribute("aria-label", go.title);
    grow();
  }

  /** Fits the box's height to what is typed at its width. Out of sight it has
      no height to measure, and keeps the one it had. The frame holds its own
      height while the box is measured at one line: otherwise the transcript
      above is laid out taller and shorter again at every key, and WebKit,
      which moves a view at its end to fit, shakes what is read. */
  function grow() {
    frame.style.height = `${frame.offsetHeight}px`;
    box.style.height = "auto";
    if (box.scrollHeight) box.style.height = `${box.scrollHeight}px`;
    frame.style.height = "";
  }
  let wide = 0;
  new ResizeObserver(([seen]) => wide !== seen.contentRect.width && ((wide = seen.contentRect.width), grow())).observe(box);

  /** Draws the pictures attached, each with a way to take it off again. */
  function drawAttached() {
    attached.hidden = !pictures.length;
    attached.replaceChildren(
      ...pictures.map((picture) => {
        const off = button("", "×", "Remove", () => {
          pictures = pictures.filter((kept) => kept !== picture);
          changed();
        });
        const thumb = el("div", { className: "thumb" }, el("img", { src: address(picture), alt: "Attached picture", draggable: false }), off);
        carriable(thumb, picture);
        return thumb;
      }),
    );
  }

  /**
   * Lets a picture attached here be carried to another chat's composer, which
   * then holds it in place of this one. ADE carries it itself: the window
   * takes every drag WebKit starts as one of files.
   */
  function carriable(thumb: HTMLElement, picture: Picture) {
    thumb.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || targetOf(event).closest("button")) return;
      event.preventDefault();
      const [x, y] = [event.clientX, event.clientY];
      let ghost: HTMLElement | null = null;
      let over: Element | null = null;
      const move = (event: PointerEvent) => {
        if (!ghost && Math.hypot(event.clientX - x, event.clientY - y) < 5) return;
        ghost ??= document.body.appendChild(el("img", { className: "carried-picture", src: address(picture) }));
        ghost.style.transform = `translate(${event.clientX - 20}px, ${event.clientY - 20}px)`;
        const to = document.elementFromPoint(event.clientX, event.clientY)?.closest(".chat")?.querySelector<HTMLElement>(".composer");
        over?.classList.remove("taking");
        over = to && to !== node && to.offsetParent ? to : null;
        over?.classList.add("taking");
      };
      const end = () => {
        document.removeEventListener("pointermove", move);
        ghost?.remove();
        over?.classList.remove("taking");
        if (!over || !takers.get(over)?.(picture)) return;
        pictures = pictures.filter((kept) => kept !== picture);
        changed();
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", end, { once: true });
    });
  }

  function changed() {
    drawAttached();
    fit();
    lent.changed();
  }

  /** Attaches a picture given as a `data:` address, if it is one an agent takes. */
  function attachAddress(url: string, name: string) {
    const [, kind, data] = /^data:([^;,]+);base64,(.*)$/s.exec(url) ?? [];
    if (!TAKEN.includes(kind)) return lent.tell(`${name} is not a PNG, JPEG, GIF or WebP picture`);
    // Four letters of base64 hold three bytes.
    if (data.length * 0.75 > LARGEST) return lent.tell(`${name} is larger than 5 MB`);
    pictures.push({ kind, data });
    changed();
  }

  const asAddress = (file: File) =>
    new Promise<string>((done, failed) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result as string);
      reader.onerror = () => failed(reader.error);
      reader.readAsDataURL(file);
    });

  async function attach(files: File[]) {
    for (const file of files.filter((file) => file.type.startsWith("image/"))) attachAddress(await asAddress(file), file.name);
  }

  /** Puts `text` where the caret is, in place of what is typed from `from` to there. */
  function insert(text: string, from = box.selectionStart) {
    box.setRangeText(text, from, box.selectionStart, "end");
    changed();
  }

  /** What the caret stands in: a command being typed at the start, or a file's name after an `@`. */
  function typing() {
    const before = box.value.slice(0, box.selectionStart);
    const command = /^\/(\S*)$/.exec(before);
    if (command) return { kind: "command" as const, query: command[1].toLowerCase(), from: 0 };
    const file = /(?:^|\s)@(\S*)$/.exec(before);
    return file ? { kind: "file" as const, query: file[1].toLowerCase(), from: before.length - file[1].length - 1 } : null;
  }

  /** The names of every file under the session's folder, asked for again once they are a few seconds old. */
  function allNames() {
    if (!names || Date.now() - names.at > NAMES_FOR) names = { at: Date.now(), all: lent.names().catch(() => []) };
    return names.all;
  }

  /** Lists what the caret's word may become: the agent's commands, or the files whose names it fits. */
  async function offer() {
    const turn = ++listing;
    const now = typing();
    let found: { name: string; hint: string; detail: string; text: string; sign?: SVGElement }[] = [];
    if (now?.kind === "command") {
      // Those the word starts first, in the agent's own order.
      // Until its own agent tells them, what an agent of its kind last told.
      const known = commands.length ? commands : recall<ChatCommand>(`commands-${lent.agent}`);
      const fits = known.filter((command) => command.name.toLowerCase().includes(now.query));
      const starts = (command: ChatCommand) => Number(!command.name.toLowerCase().startsWith(now.query));
      found = fits.sort((a, b) => starts(a) - starts(b)).map((command) => ({ name: `/${command.name}`, hint: command.hint, detail: command.detail, text: `/${command.name} ` }));
    } else if (now) {
      const all = await allNames();
      if (turn !== listing) return;
      const ranked = all.map((name) => [name, score(name, now.query)] as const).filter(([, points]) => points >= 0).sort((a, b) => b[1] - a[1]);
      found = ranked.slice(0, LISTED).map(([name]) => ({ name: nameOf(name), hint: parentOf(`/${name}`).slice(1), detail: "", text: mention(name), sign: fileIcon(name) }));
    }
    if (!now || !found.length) return close();
    const rows = found.map((row, at) => {
      const node = el("div", { className: "offer", title: row.detail }, row.sign, el("span", { className: "name", textContent: row.name }), el("span", { className: "hint", textContent: row.hint }), el("span", { className: "detail", textContent: row.detail }));
      node.setAttribute("role", "option");
      // The box keeps the keys while a row is clicked.
      node.addEventListener("pointerdown", (event) => event.preventDefault());
      node.addEventListener("click", () => choose(at));
      return { node, text: row.text, from: now.from };
    });
    offered = { rows, at: 0 };
    list.replaceChildren(...rows.map((row) => row.node));
    list.hidden = false;
    mark(0);
  }

  function close() {
    listing++;
    offered = null;
    list.hidden = true;
  }

  /** Marks the row `by` rows on as the one the keys would take. */
  function mark(by: number) {
    if (!offered) return;
    offered.at = (offered.at + by + offered.rows.length) % offered.rows.length;
    offered.rows.forEach((row, at) => row.node.setAttribute("aria-selected", String(at === offered!.at)));
    offered.rows[offered.at].node.scrollIntoView({ block: "nearest" });
  }

  /** Types the row at `at` in place of the word it fits. */
  function choose(at: number) {
    const row = offered?.rows[at];
    close();
    if (row) insert(row.text, row.from);
  }

  /** Puts `box`, a menu opened from `anchor`, above the composer, which lies at the window's foot, ending where its button does. */
  function above(anchor: HTMLElement, box: HTMLElement) {
    const at = anchor.getBoundingClientRect();
    // Above the box, clear of what is typed, and held by its foot, so a menu
    // that fills in later, as the usage menu does, grows upward.
    const top = Math.min(at.top, frame.getBoundingClientRect().top);
    box.style.top = "auto";
    box.style.bottom = `${innerHeight - top + 8}px`;
    box.style.maxHeight = `${top - 16}px`;
    box.style.overflowY = "auto";
    // Held by its right edge too, ending where its button does, so it widens leftward.
    box.style.left = "auto";
    box.style.right = `${Math.max(8, innerWidth - at.right)}px`;
    box.style.maxWidth = `${at.right - 16}px`;
  }

  /** The model in use, by its name and value, as far as it is known. */
  const modelInUse = () => {
    const setting = shownSettings().find((known) => known.name === "model");
    return setting ? `${labelOf(setting)} ${setting.now ?? ""}` : "";
  };

  /** Draws the ring: how much is used of the plan limit that binds the agent's model, or of the context where ADE reads no plan of the agent's. */
  function drawRing() {
    // What it loaded may be known before how full the context is, which the ring waits for.
    ring.hidden = !lent.limits && !context?.window;
    const filled: Limit | null = !lent.limits && context?.window ? { name: "Context", used: (context.used / context.window) * 100, resets: null } : null;
    const limit = plan?.limits.length ? binding(plan.limits, modelInUse()) : filled;
    const used = limit ? Math.min(100, Math.max(0, limit.used)) : 0;
    ring.querySelector("circle:last-child")!.setAttribute("stroke-dasharray", `${((used / 100) * ROUND).toFixed(2)} ${ROUND.toFixed(2)}`);
    ring.title = limit ? `${limit.name}: ${Math.round(limit.used)}%${limit.resets ? `\nResets ${resetsAt(limit.resets)}` : ""}` : "Usage";
    ring.classList.toggle("high", used >= 90);
  }

  const quiet = (text: string) => el("div", { className: "item part dim" }, el("span", { className: "label", textContent: text }));

  /** Shows the plan's limits, and under them what fills the context, in the usage menu while it is open. */
  function drawQuotas() {
    if (!quotas?.isConnected) return void (quotas = null);
    const rows: HTMLElement[] = plan?.limits.map((limit) => quotaRow(limit.name, limit.resets ? `Resets ${resetsAt(limit.resets)}` : "Starts with your first message", limit.used)) ?? [];
    // A file the agent loaded shows beside the chat, in the menu's place.
    if (context?.window || context?.loaded?.length) rows.push(contextRow(context, unfolded, lent.open && ((path) => (closeMenu(), lent.open!(path)))));
    quotas.replaceChildren(...(rows.length ? rows : [quiet(asking || plan === undefined ? "Checking…" : "No limits reported yet")]));
  }

  /**
   * Reads the plan's limits as last known, and asks the agent again when
   * what is known is older than `stale` seconds, one ask at a time.
   */
  function readLimits(stale: number) {
    const took = (known: Plan | null) => {
      plan = known ?? plan ?? null;
      drawRing();
      drawQuotas();
    };
    lent.limits?.(false).then((known) => {
      took(known);
      if (asking || (known?.checked && Date.now() / 1000 - known.checked <= stale)) return;
      asking = true;
      lent.limits?.(true).then(took, () => {}).finally(() => ((asking = false), drawQuotas()));
    }, () => took(null));
  }

  /** The plan's limits, as Claude's desktop app shows them, and what fills the context. */
  function openRing() {
    const all = el("button", { type: "button", className: "all", textContent: "See all →" });
    all.addEventListener("click", () => (closeMenu(), lent.usage?.()));
    quotas = el("div", { className: "quotas" });
    const head = el("div", { className: "item part head quotas-head" }, el("span", { className: "label", textContent: "Your usage limits" }), lent.usage ? all : null);
    opened(ring, lent.limits ? [head, quotas] : [quotas]).classList.add("usage-menu");
    drawQuotas();
    readLimits(120);
  }

  /** A limit as a bar, with what it says beside it and how much of it is used. */
  function quotaRow(name: string, hint: string, used: number) {
    const bar = el("span");
    bar.style.width = `${Math.min(100, Math.max(0, used))}%`;
    return el(
      "div",
      { className: "quota" },
      el("div", { className: "said" }, el("span", { className: "label", textContent: name }), el("span", { className: "hint", textContent: hint }), el("span", { className: "used", textContent: `${Math.round(used)}%` })),
      el("div", { className: `meter${used >= 90 ? " high" : ""}` }, bar),
    );
  }

  /**
   * The settings to show: those the agent told, then those it last started
   * with that it does not tell now, as an Antigravity that could not load
   * its models tells none, which its next start takes.
   */
  const shownSettings = () => {
    const missing = recall<ChatSetting>(`settings-${lent.agent}`).filter((setting) => !told.some((known) => known.name === setting.name));
    return [...told, ...missing.map((setting) => ({ ...setting, now: picked[setting.name] ?? setting.now }))];
  };

  /** Asks for `value`, and shows it at once where the running agent does not tell that setting. */
  function pick(name: string, value: string) {
    const later = !told.some((setting) => setting.name === name);
    if (later) (picked[name] = value), drawSettings();
    lent.set(name, value, later);
  }

  /**
   * The agent's settings: its model with how hard it thinks, as one chip as
   * in Claude's desktop app, then its mode.
   */
  function drawSettings() {
    const shown = shownSettings().filter((setting) => setting.choices.length);
    const model = shown.find((setting) => setting.name === "model");
    const rest = shown.filter((setting) => setting !== model && setting.name !== "mode");
    modes.replaceChildren(...shown.filter((setting) => setting.name === "mode").map(drawSetting));
    settings.replaceChildren(...(model ? [drawModel(model, rest)] : rest.map(drawSetting)));
    // Another model may be bound by another limit.
    drawRing();
  }

  /** The label of a setting's value in use. */
  const labelOf = (setting: ChatSetting) => setting.choices.find((choice) => choice.value === setting.now)?.label ?? setting.now ?? setting.label;

  /** A setting's choices, each to pick. */
  const choicesOf = (setting: ChatSetting, choices = setting.choices) =>
    choices.map((choice) => menuItem(choice.label, () => pick(setting.name, choice.value), { on: choice.value === setting.now, title: choice.detail }));

  const showing = new WeakMap<HTMLElement, HTMLElement>(); // The menu each button last opened.
  /** Whether a button's menu shows; a second click puts it away. */
  const shows = (open: HTMLElement) => Boolean(showing.get(open)?.isConnected);

  /** Opens `items` as the menu of `open`: above the composer, or beside the row `at` of another menu, in its place. */
  function opened(open: HTMLElement, items: HTMLElement[], at?: DOMRect) {
    const box = menu(open, items, at && { x: at.right + 4, y: at.top - 5 });
    showing.set(open, box);
    open.setAttribute("aria-expanded", "true");
    new MutationObserver((_, watch) => !box.isConnected && (open.setAttribute("aria-expanded", "false"), watch.disconnect())).observe(document.body, { childList: true });
    if (!at) above(open, box);
    return box;
  }

  /**
   * The model, with what else it runs with beside it, effort first. Its menu
   * offers the first few models, the rest under More models, and each other
   * setting as a row that opens its choices.
   */
  function drawModel(model: ChatSetting, rest: ChatSetting[]) {
    const first = rest.find((setting) => /effort|thought|reason/i.test(`${setting.name} ${setting.label}`)) ?? rest[0];
    const others = [...(first ? [first] : []), ...rest.filter((setting) => setting !== first)];
    const open: HTMLButtonElement = button("setting model", el("span", { className: "value", textContent: labelOf(model) }), "Model", () => {
      if (shows(open)) return closeMenu();
      // A short list shows whole; a long one keeps the model in use among the first.
      const few = model.choices.length <= 5 ? model.choices : model.choices.slice(0, 4);
      const now = model.choices.find((choice) => choice.value === model.now);
      const head = now && !few.includes(now) ? [...few.slice(0, 3), now] : few;
      const more = model.choices.filter((choice) => !head.includes(choice));
      // A row whose choices open beside it, once the menu it is in has gone.
      const row = (label: string, hint: string, items: () => HTMLElement[]) => {
        const item: HTMLButtonElement = menuItem(label, () => setTimeout(opened, 0, open, items(), item.getBoundingClientRect()), { hint: `${hint} ›` });
        return item;
      };
      const items: HTMLElement[] = choicesOf(model, head);
      if (more.length) items.push(menuRule(), row("More models", "", () => choicesOf(model, more)));
      for (const setting of others) items.push(menuRule(), row(setting.label, labelOf(setting), () => choicesOf(setting)));
      opened(open, items);
    });
    if (first) open.append(el("span", { className: "effort", textContent: labelOf(first) }));
    open.dataset.setting = "model";
    return open;
  }

  /** A setting as the value in use, which opens its choices. */
  function drawSetting(setting: ChatSetting) {
    const open = button("setting", el("span", { className: "value", textContent: labelOf(setting) }), setting.label, () => (shows(open) ? closeMenu() : opened(open, choicesOf(setting))));
    open.dataset.setting = setting.name;
    return open;
  }

  // A key typed changes only the text: the pictures stay as they are drawn.
  box.addEventListener("input", () => {
    back = 0;
    fit();
    lent.changed();
    offer();
  });
  // The caret may leave the word a list was open for.
  box.addEventListener("click", () => offered && offer());
  box.addEventListener("blur", close);
  box.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const row = offered?.rows[offered.at];
    if (row && ["ArrowDown", "ArrowUp", "Tab", "Escape"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "Escape") close();
      else if (event.key === "Tab") choose(offered!.at);
      else mark(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      // A word a list has not yet finished is finished first; one typed in full is sent.
      if (row && row.text.trim() !== box.value.trim()) return choose(offered!.at);
      close();
      lent.submit(event.metaKey || event.ctrlKey);
    } else if (event.key === "Escape" && working) {
      lent.stop();
    } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.shiftKey && !event.altKey && !event.metaKey) {
      // Within a message of several lines the keys move the caret, until it is on the first line going up or the last going down.
      const { selectionStart: from, selectionEnd: to, value } = box;
      const up = event.key === "ArrowUp";
      if (from !== to || (up ? value.lastIndexOf("\n", from - 1) >= 0 : value.indexOf("\n", from) >= 0)) return;
      // Going back starts only from an empty box, or from one ↑ already filled.
      if (!back && (!up || value.trim())) return;
      if (!back) stepping = history();
      const said = stepping;
      const next = Math.min(Math.max(back + (up ? 1 : -1), 0), said.length);
      if (next === back) return;
      event.preventDefault();
      back = next;
      box.value = back ? said[said.length - back] : "";
      box.setSelectionRange(box.value.length, box.value.length);
      changed();
    } else if (event.key === "Tab" && event.shiftKey) {
      // The agent's next mode, as Claude Code's own ⇧⇥ turns to it.
      const mode = shownSettings().find((setting) => setting.name === "mode" && setting.choices.length > 1);
      if (!mode) return;
      event.preventDefault();
      const at = mode.choices.findIndex((choice) => choice.value === mode.now);
      const next = mode.choices[(at + 1) % mode.choices.length];
      pick(mode.name, next.value);
      lent.tell(`Mode: ${next.label}`);
    }
  });
  box.addEventListener("paste", (event) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
    if (!files.length) return;
    event.preventDefault();
    attach(files);
  });
  chooser.addEventListener("change", () => {
    attach([...(chooser.files ?? [])]);
    chooser.value = "";
  });
  drawSettings();

  // An agent with a plan has its usage at hand before it says anything.
  if (lent.limits) readLimits(600);
  return {
    node,
    focus: () => box.focus({ preventScroll: true }),
    text: () => box.value,
    take() {
      const message = { text: box.value.trim(), pictures };
      if (!message.text && !pictures.length) return null;
      if (message.text) sent.push(message.text);
      back = 0;
      box.value = "";
      pictures = [];
      close();
      changed();
      return message;
    },
    restore(messages) {
      const texts = [...messages.map((message) => message.text), box.value];
      box.value = texts.filter((text) => text.trim()).join("\n\n");
      pictures = [...messages.flatMap((message) => message.pictures), ...pictures];
      drawAttached();
      fit();
    },
    attach,
    async drop(paths) {
      const others: string[] = [];
      for (const path of paths) {
        const url = PICTURE.test(path) ? await lent.read(path) : null;
        if (url) attachAddress(url, nameOf(path));
        else others.push(path);
      }
      if (others.length) insert(others.map(mention).join(""));
      box.focus();
    },
    offer(facts) {
      // An agent that ended leaves its commands, what it starts with and the
      // session's context known, for the next to start.
      if (!facts) [told, picked, startedWith] = [[], {}, new Map()];
      if (facts?.commands) remember(`commands-${lent.agent}`, (commands = facts.commands));
      // A `/` typed before they came lists them now.
      if (facts?.commands && document.activeElement === box && typing()?.kind === "command") offer();
      if (facts?.context) (context = facts.context), drawRing(), drawQuotas();
      // A setting told again takes the place of what was known of it. The
      // first value told of each is what the agent started with.
      const starts = recall<ChatSetting>(`settings-${lent.agent}`).slice();
      let learned = false;
      for (const setting of facts?.settings ?? []) {
        const at = told.findIndex((known) => known.name === setting.name);
        told[at < 0 ? told.length : at] = setting;
        if (setting.now === null || startedWith.has(setting.name)) continue;
        startedWith.set(setting.name, setting.now);
        learned = true;
        const was = starts.findIndex((known) => known.name === setting.name);
        starts[was < 0 ? starts.length : was] = setting;
      }
      // What was picked shows until the agent tells that setting itself.
      if (facts?.settings) picked = Object.fromEntries(Object.entries(picked).filter(([name]) => !told.some((setting) => setting.name === name)));
      // In the agent's order, with any it no longer tells last.
      const place = (setting: ChatSetting) => told.findIndex((known) => known.name === setting.name) >>> 0;
      if (learned) remember(`settings-${lent.agent}`, starts.sort((a, b) => place(a) - place(b)));
      drawSettings();
    },
    values: () => Object.fromEntries(told.flatMap((setting) => (setting.now ? [[setting.name, setting.now]] : []))),
    chosen: () => Object.fromEntries(told.flatMap((setting) => (setting.now && setting.now !== startedWith.get(setting.name) ? [[setting.name, setting.now]] : []))),
    set(now) {
      // Told again with nothing new, as each row streams in, it leaves the page alone.
      if (shownAs === JSON.stringify(now)) return;
      shownAs = JSON.stringify(now);
      // A turn that ended used some of the plan.
      if (working && !now.working && lent.limits) readLimits(300);
      working = now.working;
      box.placeholder = now.hint;
      box.disabled = go.disabled = add.disabled = now.held;
      fit();
    },
  };
}
