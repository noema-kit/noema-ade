// The browser as a tab of a panel, as Claude's desktop app has it. The core
// finds the ports that the pane's process, and what it started, listen on; a
// page on this Mac shows in a frame, and any other address opens in the
// system's browser. With no page shown it shows its start page: the pages
// shown lately and the servers to run. Its bar goes back and forward through
// the pages shown in the tab, reloads, goes to the start page, and takes an address;
// its Servers menu runs and stops the servers the folder's
// `.claude/launch.json` names, each in a shell in the background, and its
// other menu copies the address, opens it outside, sizes the page as a phone
// or a tablet would, and shows a server's output.

import { button, el, keep, kept } from "../shared/dom";
import { closeMenu, menu, menuHeading, menuItem } from "../shared/menu";
import { makeView, type Panel, type View } from "./panel";

/** What the side panel lends this part. */
interface WebLent {
  /** The ports a panel's pane serves, lowest first. */
  served(pane: number | null): Promise<number[]>;
  /** Opens an address in the browser. */
  outside(address: string): unknown;
  /** The folder a panel follows, if any, as the system names it. */
  root(panel: Panel): Promise<string | null>;
  /** A file's text, or null where there is none. */
  read(path: string): Promise<string | null>;
  /** Runs `command` in `folder` in a shell in the background, unless the one named `name` runs still, and answers that shell's pane. */
  start(name: string, folder: string, command: string): Promise<number | null>;
  /** The ports a pane serves. */
  servedBy(pane: number): Promise<number[]>;
  /** Whether the server `name` of `folder` runs, as started from here. */
  running(name: string, folder: string): Promise<boolean>;
  /** Stops the server `name` of `folder`, closing its shell. */
  stop(name: string, folder: string): unknown;
  /** Shows the shell the server `name` of `folder` runs in, with what it printed. */
  logs(name: string, folder: string): unknown;
  /** Opens a file in a tab of a panel. */
  edit(panel: Panel, path: string): unknown;
  /** Says something briefly. */
  tell(text: string): unknown;
  icon(name: string): SVGElement;
}

/** A server the launch file names: where and how it runs, and the page it serves. */
export interface Preset {
  name: string;
  folder: string;
  command: string;
  port: number;
  url: string;
}

let lent: WebLent;
const starting = new Set<string>();
const drawn = new Set<() => void>(); // What draws each page's tab again, as a server starts or has started.
const draw = () => drawn.forEach((one) => one());
/** The sizes a page can be drawn at, as a phone or a tablet holds it; Responsive fills the panel. */
const VIEWPORTS = { Responsive: null, Phone: [390, 844], Tablet: [820, 1180], Desktop: [1280, 800] } as const;

/** A page's tab, which goes where it is sent. */
export interface PageView extends View {
  /** Shows the page at `address`, after the one shown. */
  go(address: string): void;
  /** Whether it has no page yet. */
  blank(): boolean;
}

/** The launch file is JSON with comments, and a list in it may end with a comma. */
const jsonc = (text: string) => JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, kept) => kept ?? "").replace(/,(\s*[}\]])/g, "$1"));

/** A word as the shell reads it whole. */
const quote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

const words = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

/** A configuration of the launch file as a server to run, as Claude's desktop app runs it, or null. */
function presetOf(config: Record<string, unknown>, root: string): Preset | null {
  const run = typeof config.program === "string" ? ["node", config.program, ...words(config.args)] : typeof config.runtimeExecutable === "string" ? [config.runtimeExecutable, ...words(config.runtimeArgs)] : [];
  if (typeof config.name !== "string" || !run.length) return null;
  const env = Object.entries((config.env as Record<string, unknown>) ?? {}).map(([name, value]) => `${name}=${value}`);
  const cwd = typeof config.cwd === "string" ? config.cwd.replaceAll("${workspaceFolder}", root) : "";
  const port = Number(config.port) || 3000;
  return {
    name: config.name,
    folder: cwd.startsWith("/") ? cwd : cwd ? `${root}/${cwd}` : root,
    command: [...(env.length ? ["env", ...env] : []), ...run].map(quote).join(" "),
    port,
    url: typeof config.url === "string" ? config.url : `localhost:${port}`,
  };
}

/** The servers named in `.claude/launch.json` at the root of `root`. */
export async function presetsIn(root: string | null): Promise<Preset[]> {
  const text = root && (await lent.read(`${root}/.claude/launch.json`));
  try {
    const configs: Record<string, unknown>[] = text ? jsonc(text).configurations ?? [] : [];
    return configs.flatMap((config) => presetOf(config, root!) ?? []);
  } catch {
    return [];
  }
}

/**
 * Starts a server unless it runs, its shell in the background, and waits up
 * to a minute for its port to be served. Answers the shell's pane, or null
 * where none started, and whether the port is served.
 */
export async function startServer(preset: Preset) {
  starting.add(preset.name);
  draw();
  try {
    const pane = await lent.start(preset.name, preset.folder, preset.command).catch(() => null);
    for (let tries = 0; pane !== null && tries < 120; tries++) {
      if ((await lent.servedBy(pane).catch((): number[] => [])).includes(preset.port)) return { pane, served: true };
      await new Promise((done) => setTimeout(done, 500));
    }
    return { pane, served: false };
  } finally {
    starting.delete(preset.name);
    draw();
  }
}

/** An address as typed, written out whole: a port alone is one on this Mac. */
export function whole(typed: string): URL | null {
  const text = typed.trim();
  if (!text) return null;
  // A scheme is one before `//`, so `localhost:5173` is an address on this Mac.
  const written = /^\d+$/.test(text) ? `http://localhost:${text}` : /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  try {
    return new URL(written);
  } catch {
    return null;
  }
}

/** Whether `address` is a page served on this Mac, which the Web section shows. */
export function isLocal(address: string) {
  const url = whole(address);
  return Boolean(url && /^https?:$/.test(url.protocol) && ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(url.hostname));
}

/** The pages shown lately, newest first, which the start page lists. */
const RECENT_MOST = 8;
let recent: string[] = (() => {
  try {
    return JSON.parse(kept("browser-recent") ?? "[]");
  } catch {
    return [];
  }
})();
function remember(href: string) {
  recent = [href, ...recent.filter((one) => one !== href)].slice(0, RECENT_MOST);
  keep("browser-recent", JSON.stringify(recent));
}

/** An address as the bar shows it: without `http://` and a lone `/`. */
const bare = (address: string) => address.replace(/^http:\/\//, "").replace(/\/$/, "");

export function setupWeb(lend: WebLent) {
  lent = lend;
}

const tool = (sign: string, label: string) => button("tool", lent.icon(sign), label, () => {});

/** A tab of `home` for a page: the one at `address`, loaded when first looked at, if one is given. */
export function makePage(home: Panel, address?: string | null): PageView {
  const view = makeView(home, "page", "Browser") as PageView;
  let ports: number[] = [];
  let presets: Preset[] = [];
  let root: string | null = null;
  /** The pages shown here, in order, and which of them shows, for Back and Forward. */
  let trail: string[] = [];
  let at = -1;
  let viewport: keyof typeof VIEWPORTS = "Responsive";
  let waiting = address && isLocal(address) ? address : null; // The page to show once the tab is looked at.
  if (waiting) view.title.textContent = whole(waiting)!.host;

  const [back, forward, again, start, servers, more] = [tool("back", "Back"), tool("next", "Forward"), tool("again", "Reload"), tool("home", "Start page"), tool("servers", "Servers"), tool("more", "More")];
  const input = el("input", { placeholder: "Address", autocomplete: "off", spellcheck: false });
  input.setAttribute("aria-label", "Address");
  const form = el("form", { className: "web-form" }, input);
  const loading = el("div", { className: "web-loading", hidden: true });
  const frame = el("iframe", { title: "Browser" });
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads");
  const stage = el("div", { className: "web-stage", hidden: true }, frame);
  const lately = el("ul", { className: "presets" });
  const listed = el("ul", { className: "presets" });
  const [latelyHead, listedHead] = [el("h3", { textContent: "Recent" }), el("h3", { textContent: "Servers" })];
  const hint = el("p");
  // The start page, as a new tab of a browser.
  const none = el("div", { className: "side-empty web-empty" }, lent.icon("web"), el("p", { className: "lead", textContent: "Browser" }), hint, latelyHead, lately, listedHead, listed);
  view.node.append(el("header", { className: "section-head" }, back, forward, again, start, form, servers, more), loading, stage, none);
  const shown = () => frame.getAttribute("src");

  /** Shows a server's page, starting it first unless it runs. */
  async function run(preset: Preset) {
    if (ports.includes(preset.port) || (await lent.running(preset.name, preset.folder))) return go(preset.url);
    if (starting.has(preset.name)) return;
    if ((await startServer(preset)).pane !== null) go(preset.url);
  }

  /** Stops a server, and asks again what the pane serves. */
  async function stop(preset: Preset) {
    await lent.stop(preset.name, preset.folder);
    refresh();
  }

  /** Shows the page at `address`, after the page shown in the trail Back and Forward walk. */
  function go(address: string) {
    waiting = null;
    const url = whole(address);
    if (!url) return;
    if (!isLocal(url.href)) return void lent.outside(url.href);
    remember(url.href);
    walk(url.href);
  }

  /** Shows the start page, after the page shown. */
  function goStart() {
    waiting = null;
    if (shown()) walk("");
  }

  /** Shows `href`, the start page where it is empty, after the page shown in the trail. */
  function walk(href: string) {
    if (trail[at] !== href) trail = [...trail.slice(0, at + 1), href];
    at = trail.length - 1;
    load(href);
  }

  /** Draws the page at `href`, a bar running under the address until it has come, or the start page where it is empty. */
  function load(href: string) {
    if (!href) {
      frame.src = "about:blank";
      frame.removeAttribute("src");
      loading.hidden = true;
      input.value = "";
      view.title.textContent = "Browser";
      view.tab.title = "Browser";
      return paint();
    }
    frame.classList.remove("loaded");
    loading.hidden = false;
    frame.src = href;
    input.value = bare(href);
    view.title.textContent = new URL(href).host;
    view.tab.title = href;
    paint();
  }

  /** Asks which ports the pane serves, and shows the first in a tab that has shown nothing yet. */
  async function refresh() {
    if (waiting) go(waiting);
    [ports, root] = await Promise.all([lent.served(home.owner).catch(() => []), lent.root(home).catch(() => null)]);
    presets = await presetsIn(root);
    if (at < 0 && ports.length) return go(String(ports[0]));
    paint();
  }

  /** The port of the page shown, if one shows. */
  const shownPort = () => (shown() ? Number(new URL(shown()!).port) : null);

  /**
   * The Servers menu: those the launch file names, the one shown checked, each
   * with a button that runs or stops it; then the other ports the pane serves;
   * then a way to stop every server and to edit the launch file.
   */
  async function serversMenu() {
    const runs = await Promise.all(presets.map((preset) => lent.running(preset.name, preset.folder).catch(() => false)));
    const row = (label: string, port: number, open: () => unknown, toggle?: { on: boolean; act: () => unknown }) => {
      const item = menuItem(label, open, { hint: `:${port}`, on: shownPort() === port });
      if (toggle) {
        const verb = toggle.on ? "Stop" : "Run";
        item.append(
          button(`state${toggle.on ? " on" : ""}`, lent.icon(toggle.on ? "stop" : "play"), `${verb} ${label}`, (event) => {
            event.stopPropagation();
            closeMenu();
            toggle.act();
          }),
        );
      }
      return item;
    };
    const named = new Set(presets.map((preset) => preset.port));
    const others = ports.filter((port) => !named.has(port));
    const running = presets.filter((_, nth) => runs[nth]);
    menu(servers, [
      menuHeading(presets.length ? "Servers" : "No servers in .claude/launch.json"),
      ...presets.map((preset, nth) => row(preset.name, preset.port, () => run(preset), { on: runs[nth], act: () => (runs[nth] ? stop(preset) : run(preset)) })),
      others.length ? menuHeading("Served here") : null,
      ...others.map((port) => row(`localhost:${port}`, port, () => go(String(port)))),
      running.length ? el("hr") : null,
      running.length ? Object.assign(menuItem("Stop all servers", () => running.forEach(stop)), { className: "item danger" }) : null,
      root ? el("hr") : null,
      root ? menuItem("Edit launch.json", () => lent.edit(home, `${root}/.claude/launch.json`)) : null,
    ]);
  }

  /** The other menu: the address, the page outside, the size it is drawn at, and its server's output. */
  function moreMenu() {
    const href = shown();
    const server = presets.find((preset) => preset.port === shownPort());
    menu(more, [
      href ? menuItem("Copy link", () => navigator.clipboard.writeText(href).then(() => lent.tell("Copied"), () => lent.tell("Could not copy"))) : null,
      href ? menuItem("Open in browser", () => lent.outside(href)) : null,
      href ? el("hr") : null,
      menuHeading("Viewport"),
      ...Object.keys(VIEWPORTS).map((size) => menuItem(size, () => ((viewport = size as keyof typeof VIEWPORTS), fit()), { on: viewport === size })),
      server ? el("hr") : null,
      server ? menuItem("Server logs", () => lent.logs(server.name, server.folder), { hint: server.name }) : null,
    ]);
  }

  /** Draws the page at the viewport chosen, scaled down to fit the panel when it is larger. */
  function fit() {
    const size = VIEWPORTS[viewport];
    stage.classList.toggle("sized", Boolean(size));
    if (!size) return void frame.removeAttribute("style");
    const [width, height] = size;
    const scale = Math.min(1, (stage.clientWidth - 24) / width, (stage.clientHeight - 24) / height);
    Object.assign(frame.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` });
  }

  function paint() {
    // With no page shown, the pages shown lately and the servers to run, as Claude's desktop app lists them.
    const pages = recent.filter(isLocal).map((href) => {
      const row = el("li", { className: "preset" }, el("span", { className: "name", textContent: bare(href) }));
      row.title = href;
      row.addEventListener("click", () => go(href));
      return row;
    });
    lately.replaceChildren(...pages);
    lately.hidden = latelyHead.hidden = !pages.length;
    const rows = presets.map((preset) => {
      const start = button("tool", lent.icon("play"), `Run ${preset.name}`, () => run(preset));
      const row = el("li", { className: `preset${starting.has(preset.name) ? " starting" : ""}` }, el("span", { className: "name", textContent: preset.name }), el("span", { className: "port", textContent: `:${preset.port}` }), start);
      row.addEventListener("click", () => run(preset));
      return row;
    });
    listed.replaceChildren(...rows);
    listed.hidden = listedHead.hidden = !rows.length;
    hint.textContent = pages.length || rows.length ? "Type an address, or open a page below." : "Type an address.";
    stage.hidden = !shown();
    none.hidden = Boolean(shown());
    start.disabled = !shown();
    back.disabled = at <= 0;
    forward.disabled = at >= trail.length - 1;
    servers.classList.toggle("starting", starting.size > 0);
  }

  frame.addEventListener("load", () => {
    frame.classList.add("loaded");
    loading.hidden = true;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    go(input.value);
    input.blur();
  });
  // Left without going, the bar shows the page shown again.
  input.addEventListener("blur", () => (input.value = shown() ? bare(shown()!) : ""));
  back.addEventListener("click", () => at > 0 && load(trail[--at]));
  forward.addEventListener("click", () => at < trail.length - 1 && load(trail[++at]));
  again.addEventListener("click", () => shown() && load(shown()!));
  start.addEventListener("click", goStart);
  servers.addEventListener("click", serversMenu);
  more.addEventListener("click", moreMenu);
  const watch = new ResizeObserver(fit);
  watch.observe(stage);
  drawn.add(paint);
  view.face = {
    focus: () => input.focus(),
    fit,
    clear() {},
    find() {},
    drop() {},
    restyle() {},
    foreign: () => false,
    close() {
      watch.disconnect();
      drawn.delete(paint);
    },
  };
  view.go = go;
  view.blank = () => !shown() && !waiting;
  view.refresh = refresh;
  // A page of the same server is the same tab's to show.
  view.shows = (place) => Boolean(shown() ?? waiting) && whole(place)?.host === whole(shown() ?? waiting!)?.host;
  view.kept = () => ({ kind: "page", url: shown() ?? waiting });
  paint();
  return view;
}
