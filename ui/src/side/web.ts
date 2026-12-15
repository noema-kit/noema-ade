// Web: the pages the active pane serves, in the side panel. The core finds
// the ports that the pane's process, and what it started, listen on; a page
// on this Mac shows in a frame, and any other address opens in the browser.
// The servers the folder's `.claude/launch.json` names, as Claude's desktop
// app reads it, start from here, each in a shell in the background.

import { $, button, el } from "../shared/dom";

/** What the side panel lends this part. */
interface WebLent {
  /** The ports the active pane serves, lowest first. */
  served(): Promise<number[]>;
  /** Opens an address in the browser. */
  outside(address: string): unknown;
  /** The folder the active pane works in, if any. */
  root(): Promise<string | null>;
  /** A file's text, or null where there is none. */
  read(path: string): Promise<string | null>;
  /** Runs `command` in `folder` in a shell in the background, unless the one named `name` runs still, and answers that shell's pane. */
  start(name: string, folder: string, command: string): Promise<number | null>;
  /** The ports a pane serves. */
  servedBy(pane: number): Promise<number[]>;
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
let ports: number[] = [];
let presets: Preset[] = [];
const starting = new Set<string>();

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

/** The servers named in the launch file of the folder the active pane works in. */
async function readPresets() {
  presets = await presetsIn(await lent.root().catch(() => null));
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

/** Shows a server's page, starting it first unless it runs. */
async function run(preset: Preset) {
  if (ports.includes(preset.port)) return showPage(preset.url);
  if (starting.has(preset.name)) return;
  if ((await startServer(preset)).pane !== null) showPage(preset.url);
}

const frame = () => $("web-frame");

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

/** Shows the page at `address`. */
export function showPage(address: string) {
  const url = whole(address);
  if (!url) return;
  if (!isLocal(url.href)) return void lent.outside(url.href);
  frame().classList.remove("loaded");
  frame().src = url.href;
  $("web-address").value = url.href.replace(/^http:\/\//, "").replace(/\/$/, "");
  draw();
}

/** Asks which ports the active pane serves, and shows the first while no page shows. */
export async function refreshWeb() {
  [ports] = await Promise.all([lent.served().catch(() => []), readPresets()]);
  if (!frame().getAttribute("src") && ports.length) return showPage(String(ports[0]));
  draw();
}

function draw() {
  const shown = frame().getAttribute("src");
  const port = shown ? new URL(shown).port : null;
  // A port a server of the launch file serves goes by the server's name.
  const named = new Set(presets.map((preset) => preset.port));
  const chip = (label: string, served: number, act: () => unknown) => {
    const made = button("port", label, label, act);
    made.removeAttribute("title");
    made.classList.toggle("on", String(served) === port);
    made.classList.toggle("starting", starting.has(label));
    return made;
  };
  const chips = [
    ...presets.map((preset) => chip(preset.name, preset.port, () => run(preset))),
    ...ports.filter((served) => !named.has(served)).map((served) => chip(`localhost:${served}`, served, () => showPage(String(served)))),
  ];
  $("web-served").replaceChildren(...chips);
  $("web-served").hidden = !chips.length || !shown;
  // With no page shown, the servers to run, as Claude's desktop app lists them.
  const rows = presets.map((preset) => {
    const go = button("tool", lent.icon("play"), `Run ${preset.name}`, () => run(preset));
    const row = el("li", { className: `preset${starting.has(preset.name) ? " starting" : ""}` }, el("span", { className: "name", textContent: preset.name }), el("span", { className: "port", textContent: `:${preset.port}` }), go);
    row.addEventListener("click", () => run(preset));
    return row;
  });
  $("web-presets").replaceChildren(...rows);
  $("web-presets").hidden = !rows.length;
  frame().hidden = !shown;
  $("web-empty").hidden = Boolean(shown);
}

export function setupWeb(lend: WebLent) {
  lent = lend;
  frame().addEventListener("load", () => frame().classList.add("loaded"));
  $("web-form").addEventListener("submit", (event) => {
    event.preventDefault();
    showPage($("web-address").value);
  });
  $("web-again").addEventListener("click", () => {
    const shown = frame().getAttribute("src");
    if (shown) frame().src = shown;
  });
  $("web-outside").addEventListener("click", () => {
    const shown = frame().getAttribute("src");
    if (shown) lent.outside(shown);
  });
  draw();
}
