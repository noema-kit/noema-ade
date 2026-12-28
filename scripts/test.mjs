#!/usr/bin/env node
// Runs ADE's tests, which drive the interface from inside the page. Each
// suite gets a made-up world of its own, served by `noema-ade-cli serve` to a
// page of its own, so suites run side by side and nothing of yours is read or
// changed. On a Mac the page is WebKit's, which ADE's window draws with, in a
// window off every screen; elsewhere a headless Chrome's. Nothing shows and
// nothing takes the keys. Each case is told of as it ends, and a suite stops
// at the first that fails.
//
//   scripts/test.mjs [SUITE…]       the suites of `ui/src/test/suites` named, or every one
//   scripts/test.mjs perf [SUITE…]  the measures of `ui/src/test/perf`, one suite at a time
//     --chrome   in a headless Chrome on a Mac too
//     --window   in the desktop window, one suite after another: keep it in front, hands off
//     --built    with the programs and the interface as last built
//     --jobs N   how many suites run at once
//     --waits    under each case, what it waited for longest, as under one that failed
//
// `CHROME` names another Chromium browser. `SCALE` multiplies how many
// sessions the measures run on, and `BUDGET` what each is allowed to take, for
// a slower machine.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { large, small } from "./test/worlds.mjs";

/** How long a page may take to start its suite, and then to say nothing, in milliseconds, before the suite is given up. */
const [START, QUIET] = [30000, 90000];

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
const { values: flags, positionals } = parseArgs({ allowPositionals: true, options: { chrome: { type: "boolean" }, window: { type: "boolean" }, built: { type: "boolean" }, jobs: { type: "string" }, waits: { type: "boolean" } } });
const perf = positionals[0] === "perf";
const kind = perf ? "perf" : "suites";
const every = readdirSync(`ui/src/test/${kind}`).map((file) => file.replace(/\.ts$/, ""));
const asked = positionals.slice(perf ? 1 : 0);
const names = asked.length ? asked : every;
const strange = names.filter((name) => !every.includes(name));
if (strange.length) stop(`No suite is called ${strange.join(" or ")}: there are ${every.join(", ")}`);

function stop(why) {
  console.error(why);
  process.exit(1);
}

const target = process.env.CARGO_TARGET_DIR ?? "target";
const program = join(target, "debug", flags.window ? "noema-ade" : "noema-ade-cli");
const webkit = process.platform === "darwin" && !flags.chrome && !flags.window && join(target, "test-webkit");
const onPath = (name) => process.env.PATH.split(delimiter).map((folder) => join(folder, name));
const chrome = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", ...["google-chrome", "chromium", "chromium-browser"].flatMap(onPath)].find((path) => path && existsSync(path));
if (!flags.window && !webkit && !chrome) stop("No Chrome to run the tests in: set CHROME, or pass --window");

// The window holds the interface inside itself, so the interface is built first. A build that fails has said why.
const builds = flags.built ? [] : [["scripts/ui.sh"], ["cargo", "build", "--quiet", "-p", flags.window ? "noema-ade" : "noema-ade-cli"]];
const page = "scripts/test/webkit.swift";
if (webkit && !(existsSync(webkit) && statSync(webkit).mtimeMs > statSync(page).mtimeMs)) builds.push(["swiftc", "-O", page, "-o", webkit]);
for (const [command, ...args] of builds) if (spawnSync(command, args, { stdio: "inherit" }).status !== 0) process.exit(1);

/** The shell of a world's panes: `sh`, which on a Mac is Bash, whose editing of a line the suites type into. Elsewhere Bash is started under that name. */
function shell(work) {
  if (process.platform === "darwin") return "/bin/sh";
  symlinkSync("/bin/bash", join(work, "sh"));
  return join(work, "sh");
}

/** Shows the page at `url` where nobody sees it, and answers the program that does. */
function show(url, work) {
  const [width, height] = perf ? [1440, 900] : [1280, 820];
  if (webkit) return spawn(webkit, [width, height, url], { stdio: "ignore" });
  const measuring = perf ? ["--enable-precise-memory-info", "--js-flags=--expose-gc"] : [];
  return spawn(chrome, ["--headless=new", `--user-data-dir=${work}/chrome`, "--no-first-run", "--no-default-browser-check", `--window-size=${width},${height}`, ...measuring, url], { stdio: "ignore" });
}

// What each running suite holds: its world's folder and its programs, which are put away however the run ends.
const running = new Set();
function putAway(held) {
  for (const child of held.children) child.kill();
  // Panes' keepers outlive ADE while their programs have work, and stand-in agents that report nothing count as having some for a minute.
  spawnSync("pkill", ["-f", "--", `--keep ${held.work}/`]);
  rmSync(held.work, { recursive: true, force: true, maxRetries: 3 });
  running.delete(held);
}
process.on("exit", () => running.forEach(putAway));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130));

const tell = (mark, suite, name, rest) => console.log(`${mark.padEnd(5)} ${suite} › ${name}${rest}`);

/** Runs one suite in a world of its own, tells of each case as it ends, and answers its cases. */
async function run(suite) {
  // Its path is kept short: a pane's keeper listens on a socket under it, whose path the system holds to about a hundred characters.
  const work = realpathSync(mkdtempSync(join(tmpdir(), "ade-")));
  const held = { work, children: [] };
  running.add(held);
  // The shell's proxy would catch the page's requests to this machine.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(all|https?)_proxy$/i.test(name)));
  Object.assign(env, perf ? large(work, Number(process.env.SCALE ?? 1)) : small(work), { SHELL: shell(work), NOEMA_ADE_TEST: `${kind}/${suite}` });
  const shown = spawn(program, flags.window ? [] : ["serve", "--port", "0"], { env, stdio: ["ignore", "pipe", "pipe"] });
  held.children.push(shown);
  // A page that goes away breaks the reads it was waiting on, which the server notes; those notes are shown only when the suite fails.
  let notes = "";
  shown.stderr.on("data", (data) => (notes += data));

  const cases = [];
  let [count, ended, last, quiet] = [0, false, "", null];
  const fail = (error) => (cases.push({ suite, name: "the page", error }), tell("FAIL", suite, "the page", `: ${error}`));
  const heard = (wait, what) => {
    clearTimeout(quiet);
    quiet = setTimeout(() => (fail(`${what()} for ${wait / 1000} s`), shown.kill()), wait);
  };
  heard(START, () => "it did not start its suite");
  for await (const line of createInterface({ input: shown.stdout })) {
    const url = /^Serving the map at (\S+)/.exec(line)?.[1];
    if (url) {
      held.children.push(show(`${url}?budget=${process.env.BUDGET ?? 1}`, work));
      continue;
    }
    heard(QUIET, () => `nothing was heard of it after ${last ? `"${last}"` : "its suite started"}`);
    if (!line.startsWith("{")) {
      console.log(`      ${suite}: ${line}`);
      continue;
    }
    const event = JSON.parse(line);
    if (event.cases) count = event.cases;
    if (event.done) ended = true;
    if (!event.name) continue;
    last = event.name;
    cases.push({ suite, ...event });
    if (event.error) tell("FAIL", suite, event.name, `: ${event.error}`);
    else tell("ok", suite, event.name, event.figures ? `: ${event.figures.map(([name, value, allowed]) => `${value} ${name}${allowed === null ? "" : ` of ${allowed}`}`).join(", ")}` : ` (${event.ms} ms)`);
    if (flags.waits || event.error) for (const [what, ms] of event.waits ?? []) console.log(`      ${String(ms).padStart(6)} ms  ${what}`);
  }
  clearTimeout(quiet);
  if (!ended && !cases.at(-1)?.error) fail("the program that showed it ended before the suite did");
  const left = count - cases.filter((item) => item.name !== "the page").length;
  if (left > 0) console.log(`      ${suite}: the ${left === 1 ? "case" : `${left} cases`} after it did not run`);
  if (cases.some((item) => item.error) && notes.trim()) console.error(notes.trim().replace(/^/gm, `      ${suite}: `));
  putAway(held);
  return cases;
}

const began = Date.now();
const jobs = flags.window || perf ? 1 : Number(flags.jobs ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))));
const waiting = [...names];
const cases = (await Promise.all(Array.from({ length: jobs }, async () => {
  const mine = [];
  for (let suite; (suite = waiting.shift()); ) {
    const first = await run(suite);
    // A measure over its budget is taken again, and fails when it is over twice: a stall of the machine does not come again, one of the page does.
    const again = perf && first.some((item) => item.error);
    if (again) console.log(`      ${suite}: measured again`);
    mine.push(...(again ? await run(suite) : first));
  }
  return mine;
}))).flat();

const failed = cases.filter((item) => item.error);
const took = `${names.length} ${names.length === 1 ? "suite" : "suites"} in ${Math.round((Date.now() - began) / 1000)} s`;
console.log(failed.length ? `\n${failed.length} of ${cases.length} cases failed, ${took}: ${failed.map((item) => `${item.suite} › ${item.name}`).join("; ")}` : `\nall ${cases.length} cases passed, ${took}`);
if (perf) {
  const figures = Object.fromEntries(cases.filter((item) => item.figures).map((item) => [`${item.suite} › ${item.name}`, Object.fromEntries(item.figures)]));
  const copy = join(target, "perf.json");
  writeFileSync(copy, `${JSON.stringify(figures, null, 2)}\n`);
  console.log(`As JSON: ${copy}`);
}
process.exit(failed.length ? 1 : 0);
