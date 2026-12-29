// Settings: the look, the shortcuts, zoom, an agent's own theme, Usage and the profile.

import { tauri } from "../../app/requests";
import { panes, send, state, type TermPane } from "../../main";
import { look } from "../../settings/theme";
import { $ } from "../../shared/dom";
import { recolourText, turned } from "../../terminal/turn";
import { before, expect, test, until } from "../harness";
import { all, choose, key, leaf, onDisk, one, onScreen, seed, sideNames, terminal, toast } from "../page";

before(seed);

test("settings change the theme, mode and typeface, and the core keeps them", async () => {
  const root = document.documentElement;
  const kept = () => state.snapshot.appearance!;
  const page = (name: string) => one(`section[data-page="${name}"]`, $("settings"));
  $("show-settings").click();
  expect(!$("settings").hidden && !page("general").hidden, "the settings did not open at General");
  const chosen = (id: string) => one(`#${id} .on`).dataset.value;
  expect(chosen("face-choice") === "terminal" && chosen("wake-choice") === "open" && chosen("first-agent-choice") === "last", "General did not show how sessions open and start");
  one('[data-page="appearance"]', $("settings-nav")).click();
  // Chat text takes its size at once.
  const size = () => getComputedStyle(root).getPropertyValue("--chat-size");
  one('#chat-size-choice [data-value="15"]').click();
  expect(size() === "15px" && chosen("chat-size-choice") === "15", `chat text was ${size()}`);
  one('#chat-size-choice [data-value="14"]').click();
  // So does its width.
  const width = () => getComputedStyle(root).getPropertyValue("--chat-width");
  one('#chat-width-choice [data-value="1160"]').click();
  expect(width() === "1160px" && chosen("chat-width-choice") === "1160", `chat width was ${width()}`);
  one('#chat-width-choice [data-value="880"]').click();
  const card = (theme: string) => one(`[data-theme="${theme}"]`, $("theme-choice"));
  card("galaxy").click();
  await until("the Galaxy theme", () => root.dataset.theme === "galaxy" && kept().theme === "galaxy");
  expect(root.dataset.mode === "dark" && $("mode-note").textContent, "Galaxy did not keep to its dark mode");
  // Galaxy's terminals paint no ground, and its sky lies behind them. Noema's paint their own.
  const sky = () => getComputedStyle($("shell"), "::before").backgroundImage.includes("sky.svg");
  const terminals = () => `${look.terminal!.allowTransparency ? "clear" : "solid"} ${look.terminal!.theme.background}`;
  expect(terminals() === "clear #07080e00" && sky(), `in Galaxy the terminals were ${terminals()}`);
  card("noema").click();
  one('[data-mode="light"]', $("mode-choice")).click();
  await until("Noema in light", () => root.dataset.theme === "noema" && root.dataset.mode === "light");
  await until("the light mode kept", () => kept().theme === "noema" && kept().mode === "light");
  const ground = getComputedStyle(document.body).backgroundColor;
  expect(ground === "rgb(244, 243, 239)", `the page's ground is ${ground}`);
  expect(terminals() === "solid #fafaf8" && !sky(), `in Noema the terminals were ${terminals()}`);
  // Fonts are chosen from those installed: Menlo, which macOS always has, or the first there is elsewhere.
  one('[data-page="terminal"]', $("settings-nav")).click();
  expect(page("appearance").hidden && !page("terminal").hidden, "the Terminal page did not show");
  const offered = () => all("li > span", $("font-list"));
  $("terminal-font").click();
  const choice = await until("a typeface in the menu", () => offered().find((name) => name.textContent === "Menlo") ?? offered()[1]);
  const font = choice.textContent!;
  choice.click();
  await until("the typeface kept", () => kept().terminal_font === font);
  expect(getComputedStyle(root).getPropertyValue("--font-mono").includes(font), "terminals kept their typeface");
  expect($("terminal-font").textContent === font && $("font-menu").hidden, "the menu did not show the choice");
  $("terminal-font").click();
  (await until("the default in the menu", () => offered().find((name) => name.textContent === "Theme default"))).click();
  one('[data-mode="system"]', $("mode-choice")).click();
  await until("the default look", () => kept().terminal_font === null && kept().mode === "system");
  one('[data-page="about"]', $("settings-nav")).click();
  // Only the desktop app knows its version.
  if (tauri) await until("the version on the About page", () => /^Version \d+\.\d+\.\d+$/.test($("version").textContent));
  $("close-settings").click();
});

test("a shortcut moves to another key, and the core keeps it", async () => {
  key("/", { code: "Slash", metaKey: true });
  expect(!$("settings").hidden && $("settings-title").textContent === "Shortcuts", "⌘/ did not open the shortcuts");
  const cap = (label: string) =>
    one(".keycap", all("dt", $("key-list")).find((node) => node.textContent === label)!.nextElementSibling!);
  cap("Sidebar").click();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", code: "KeyT", metaKey: true, bubbles: true, cancelable: true }));
  expect($("key-note").textContent.includes("already"), "a key in use was taken");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "l", code: "KeyL", metaKey: true, bubbles: true, cancelable: true }));
  await until("the moved key kept", () => state.snapshot.shortcuts?.list === "mod+KeyL");
  expect(cap("Sidebar").textContent === "⌘L", `the key read ${cap("Sidebar").textContent}`);
  $("close-settings").click();
  key("h", { metaKey: true });
  expect(document.body.classList.contains("listed"), "the old key still hid the list");
  key("l", { metaKey: true });
  expect(!document.body.classList.contains("listed"), "the new key did not hide the list");
  key("l", { metaKey: true });
  $("show-settings").click();
  one(".reset", cap("Sidebar").parentElement!).click();
  await until("the key put back", () => !Object.keys(state.snapshot.shortcuts ?? {}).length);
  $("close-settings").click();
});

test("⌘= and ⌘− zoom the window a step at a time, ⌘0 puts it back, and ⇧⌘0 shows every domain", async () => {
  const zoom = (name: string, code: string) => key(name, { code, metaKey: true });
  if (tauri) {
    const width = innerWidth;
    zoom("=", "Equal");
    await until("the window drawn larger", () => innerWidth < width);
    // The map is drawn at the screen's pixels, not stretched to them.
    await until("the map drawn sharp", () => $("map").width === Math.round($("map").clientWidth * devicePixelRatio));
    zoom("-", "Minus");
    zoom("-", "Minus");
    await until("the window drawn smaller", () => innerWidth > width);
    zoom("0", "Digit0");
    await until("the window at its actual size", () => innerWidth === width);
  } else {
    // A browser zooms its own page, so the page leaves these keys to it.
    expect(zoom("=", "Equal") && zoom("-", "Minus") && zoom("0", "Digit0"), "the page kept a zoom key from the browser");
  }
  expect(!key("0", { metaKey: true, shiftKey: true }), "⇧⌘0 ran nothing");
});

test("an agent that keeps its theme has its colours turned over for the new mode, and back, and can reopen in its own", async () => {
  const mode = async (name: string) => {
    one(`[data-mode="${name}"]`, $("mode-choice")).click();
    await until(`the ${name} mode`, () => state.snapshot.appearance!.mode === name);
  };
  await mode("light");
  leaf("Alpha").click();
  await until("Alpha's agent", () => terminal().includes("fake agent --resume"));
  expect(terminal().includes('"theme":"light"'), `the agent was not given the light theme: ${terminal()}`);
  const first = panes[0] as TermPane;
  // The agent writes a word in a colour of its own on one of the 256, as it would for a light ground,
  // and the light mode softens both: the text toward a grey as dark, the pale ground nearer the page.
  const say = (word: string) => send("pane", { command: "write", args: { pane: first.id, data: `\x1b[38;2;10;20;30;48;5;255m${word}\x1b[0m\r` } });
  const colours = (word: string) => {
    const buffer = first.term.buffer.active;
    for (let row = buffer.length - 1; row >= 0; row -= 1) {
      const line = buffer.getLine(row)!;
      const text = line.translateToString(true);
      if (!text.startsWith("got ") || !text.includes(word)) continue;
      const cell = line.getCell(text.indexOf(word))!;
      return `${cell.isFgRGB() && cell.getFgColor().toString(16)} on ${cell.isBgRGB() ? cell.getBgColor().toString(16) : cell.getBgColor()}`;
    }
    return null;
  };
  await say("ink");
  await until("the agent's colours", () => colours("ink") === "15191d on f4f4f4").catch((error) => {
    throw new Error(`${error.message}: ${colours("ink")}`);
  });
  const palette = () => first.term.options.theme!;
  const lightBlack = palette().black;

  // On a dark ground the same word is pale on deep, at once, with the agent still running;
  // its pale ground turns to a faint one, not black, as grounds turn more gently than text.
  await mode("dark");
  await until("the colours turned over", () => colours("ink") === "e1ebf5 on 2e2e2e").catch((error) => {
    throw new Error(`${error.message}: ${colours("ink")}`);
  });
  expect(first.term.options.minimumContrastRatio === 4.5, "text too faint to read was left so");
  expect(palette().black === "#bdc6d3" && lightBlack === "#2c3542", `the light mode's black, ${lightBlack}, was drawn as ${palette().black}`);
  expect(!toast().includes("colours"), `the page said "${toast()}"`);
  // What it writes from now on is turned as it comes, even a sequence that comes in two pieces.
  await say("more");
  await until("its new text turned over", () => colours("more") === "e1ebf5 on 2e2e2e");
  const piece = recolourText("a\x1b[38;2;10;20", turned);
  const whole = recolourText(`${piece.rest};30;48:5:255;31;48;5;7mb`, turned).text;
  expect(piece.text === "a" && whole === "\x1b[38;2;225;235;245;48:2::46:46:46;31;48;5;7mb", `a sequence in two pieces came to ${JSON.stringify(whole)}`);

  // Back in the light, every colour is the agent's own again, softened as before.
  await mode("light");
  await until("the colours back", () => colours("ink") === "15191d on f4f4f4" && colours("more") === "15191d on f4f4f4").catch((error) => {
    throw new Error(`${error.message}: ${colours("ink")}, ${colours("more")}`);
  });
  expect(palette().black === lightBlack && first.again.hidden, "the pane was still treated as out of step");

  // Its pane offers the agent's own dark colours, which take a reopening in place.
  await mode("dark");
  await until("the offer to reopen", () => !first.again.hidden && first.again.title === "Reopen in the agent's own dark colours");
  first.again.click();
  await until("Alpha again", () => !panes.includes(first) && terminal().includes("fake agent --resume"));
  expect(!terminal().includes("theme"), "the agent kept the light theme");
  expect(onScreen() === 1 && panes.length === 1, `${panes.length} panes were open`);
  const reopened = panes[0] as TermPane;
  expect(reopened.term.options.minimumContrastRatio === 1 && reopened.again.hidden && !reopened.turned, "the reopened agent was still treated as out of step");
  await mode("system");
  one(".close", panes[0].tab).click();
  await until("the map", () => $("shell").hidden);
});

test("Settings › Usage shows each agent's plan limits, as the agent reports them", async () => {
  $("show-settings").click();
  one('[data-page="usage"]', $("settings-nav")).click();
  one('[data-tab="overview"]', $("usage-tabs")).click();
  const plan = (name: string) =>
    [...$("usage-plans").children].find((card) => one("h4", card).textContent === name)?.textContent ?? "";
  await until("every agent's answer", () => plan("Antigravity").includes("Weekly · Gemini") && !$("limits-again").disabled);
  expect(plan("Claude Code").includes("5-hour") && plan("Claude Code").includes("8% used"), `Claude Code's plan read "${plan("Claude Code")}"`);
  expect(plan("Codex").includes("Weekly") && plan("Codex").includes("25% used"), `Codex's plan read "${plan("Codex")}"`);
  expect(plan("Antigravity").includes("25% used"), `Antigravity's plan read "${plan("Antigravity")}"`);
  $("close-settings").click();
});

test("Settings › Usage adds up every agent's tokens, by agent and by session", async () => {
  const stat = (label: string) =>
    all("dt", $("usage-stats")).find((node) => node.textContent === label)?.previousElementSibling!.textContent;
  const pick = (agent: string) => {
    $("usage-agent").value = agent;
    $("usage-agent").dispatchEvent(new Event("change"));
  };
  $("show-settings").click();
  one('[data-tab="analytics"]', $("usage-tabs")).click();
  await until("the tokens", () => stat("Tokens") === "7.0K");
  expect(stat("Replies") === "3", `the replies came to ${stat("Replies")}`);
  expect($("usage-chart").querySelectorAll(".fill").length === 3, "a day's bar did not stack all three agents");
  expect($("usage-legend").children.length === 3, "the legend did not give each agent's share");
  const top = $("usage-top").textContent;
  expect(["Alpha", "Delta", "Epsilon"].every((title) => top.includes(title)), `the sessions were "${top}"`);
  pick("codex");
  await until("Codex alone", () => stat("Tokens") === "2.0K");
  expect(stat("From cache") === "66.7%", `the share from cache was ${stat("From cache")}`);
  pick("");
  $("close-settings").click();
});

test("the profile keeps a name, shows it at the foot of the list, and adds up every day", async () => {
  $("show-profile").click();
  expect(!one('section[data-page="profile"]', $("settings")).hidden, "the profile did not open");
  $("profile-name").value = " Ada Lovelace ";
  $("profile-name").dispatchEvent(new Event("change"));
  await until("the name kept", () => state.snapshot.profile?.name === "Ada Lovelace");
  const foot = `${$("footer-avatar").textContent} ${$("show-profile").title}`;
  expect(foot === "AL Ada Lovelace", `the foot of the rail read "${foot}"`);
  const figure = (label: string) =>
    all("dt", $("profile-stats")).find((node) => node.textContent === label)?.previousElementSibling!.textContent;
  await until("the lifetime figure", () => figure("Lifetime tokens") === "7.0K");
  expect(figure("Current streak") === "1 day", `the streak was ${figure("Current streak")}`);
  expect($("usage-activity").querySelectorAll(".day:not(.shade-0)").length === 1, "the year did not shade today");
  // A picture chosen is drawn, which the window's content policy must allow.
  const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
  canvas.getContext("2d")!.fillRect(0, 0, 40, 30);
  const chosen = new DataTransfer();
  chosen.items.add(new File([(await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png")))!], "me.png", { type: "image/png" }));
  $("avatar-file").files = chosen.files;
  $("avatar-file").dispatchEvent(new Event("change"));
  await until("the picture kept", () => state.snapshot.profile?.avatar?.startsWith("data:image/jpeg;base64,"));
  const drawn = (id: string) => $(id).querySelector("img")?.naturalWidth;
  await until("the picture drawn", () => drawn("avatar-choice") === 256 && drawn("footer-avatar") === 256);
  expect(!$("avatar-remove").hidden, "there was no way to remove the picture");
  $("avatar-remove").click();
  await until("the picture removed", () => !state.snapshot.profile?.avatar && $("footer-avatar").textContent === "AL");
  $("close-settings").click();
});

/** What a table of Settings lists: each row's name and note, then the agents that have it, with one whose own settings turn it off said so. */
const installed = (table: string) =>
  all(`#${table} li:not(.head)`)
    .map((row) => {
      const has = all('.switch[aria-checked="true"]', row).map((made) => `${made.ariaLabel!.split(" for ")[1]}${made.classList.contains("paused") ? " paused" : ""}`);
      return `${one(".name", row).textContent} ${one(".note", row).textContent}: ${has.join(", ") || "none"}`;
    })
    .join("; ");
/** Turns the switch of `name` for `agent`, and waits for the table to say `then`. */
async function flip(table: string, name: string, agent: string, then: string) {
  one(`#${table} [aria-label="${name} for ${agent}"]`).click();
  await until(() => `${name} for ${agent}: the table read "${installed(table)}"`, () => installed(table) === then);
}
/** The world's folder, which Alpha works in. */
const world = () => state.snapshot.sessions.find((session) => session.title === "Alpha")!.folder!;
/** What a file of the world holds, or nothing where there is none. */
const kept = (file: string) =>
  onDisk(`${world()}/${file}`).then(
    (text) => text ?? "",
    () => "",
  );

test("Settings › MCP lists the servers of every agent's own settings in one table, installs one for another agent and removes it by the agent's own command, keeps a row no agent has any more, adds a new server for every agent, and asks before a removal that loses what an agent keeps for a server", async () => {
  $("show-settings").click();
  one('#settings-nav [data-page="servers"]').click();
  const others = "docs docs-mcp: Antigravity; far https://example.com/mcp: Codex paused";
  const notes = "notes npx -y notes-mcp";
  await until(() => `the servers, which read "${installed("servers-table")}"`, () => installed("servers-table") === `${others}; ${notes}: Claude Code`);
  // The key a server is started with never reaches the page.
  expect(!$("servers-table").innerHTML.includes("secret") && $("servers-none").hidden, "the page was told a server's key, or said there were no servers");

  // Installed for the other two, it is in each one's settings as that agent writes it, key and all, and their own are left alone.
  await flip("servers-table", "notes", "Codex", `${others}; ${notes}: Claude Code, Codex`);
  await flip("servers-table", "notes", "Antigravity", `${others}; ${notes}: Claude Code, Codex, Antigravity`);
  const codex = await kept("codex/config.toml");
  expect(codex.includes('[mcp_servers.notes]\ncommand = "npx"\nargs = ["-y","notes-mcp"]') && codex.includes('[mcp_servers.notes.env]\nKEY = "secret"'), `Codex's settings read ${codex}`);
  expect(codex.includes('[mcp_servers.far]\nurl = "https://example.com/mcp"\nenabled = false'), `Codex's own server changed: ${codex}`);
  const agy = await kept("gemini/config/mcp_config.json");
  expect(agy.includes('"notes":{"command":"npx","args":["-y","notes-mcp"],"env":{"KEY":"secret"}') && agy.includes('"docs":{"command":"docs-mcp"}'), `Antigravity's settings read ${agy}`);

  // Removed from every agent, its row stays with none, and the switch that took it puts it back, key and all.
  await flip("servers-table", "notes", "Claude Code", `${others}; ${notes}: Codex, Antigravity`);
  await flip("servers-table", "notes", "Codex", `${others}; ${notes}: Antigravity`);
  await flip("servers-table", "notes", "Antigravity", `${others}; ${notes}: none`);
  const gone = (await Promise.all(["claude/.claude.json", "codex/config.toml", "gemini/config/mcp_config.json"].map(kept))).join("\n");
  expect(!gone.includes("notes-mcp") && gone.includes("docs-mcp") && gone.includes("enabled = false"), `the agents' settings read ${gone}`);
  await flip("servers-table", "notes", "Claude Code", `${others}; ${notes}: Claude Code`);
  const back = JSON.parse(await kept("claude/.claude.json")).mcpServers.notes;
  expect(back.type === "stdio" && back.command === "npx" && back.args.join() === "-y,notes-mcp" && back.env.KEY === "secret", `the server came back as ${JSON.stringify(back)}`);

  // A new one is refused under a name no tool could carry, then installed for every agent, with the variables written before its command.
  const add = (name: string, run: string) => {
    $("server-new").click();
    $("server-name").value = name;
    $("server-run").value = run;
    $("server-save").click();
  };
  add("my docs", "docs-mcp --all");
  await until("the refusal", () => toast().includes("letters, digits") && !$("server-form").hidden);
  const spare = "spare spare-mcp --all";
  add("spare", "TOKEN=abc spare-mcp --all");
  await until(() => `the new server, where the table read "${installed("servers-table")}"`, () => installed("servers-table") === `${others}; ${notes}: Claude Code; ${spare}: Claude Code, Codex, Antigravity` && $("server-form").hidden);
  expect((await kept("gemini/config/mcp_config.json")).includes('"spare":{"command":"spare-mcp","args":["--all"],"env":{"TOKEN":"abc"}'), "the new server reached Antigravity otherwise than written");
  add("spare", "other-mcp");
  await until("a name taken refused", () => toast().includes("spare is installed already"));
  $("server-cancel").click();

  // Taken from each again, the agents' settings are as they were.
  await flip("servers-table", "spare", "Claude Code", `${others}; ${notes}: Claude Code; ${spare}: Codex, Antigravity`);
  await flip("servers-table", "spare", "Codex", `${others}; ${notes}: Claude Code; ${spare}: Antigravity`);
  await flip("servers-table", "spare", "Antigravity", `${others}; ${notes}: Claude Code; ${spare}: none`);

  // What Codex keeps for a server that its command does not write would not come back, so that removal asks first.
  const far = one('#servers-table [aria-label="far for Codex"]');
  far.click();
  await until("the question", () => document.querySelector(".side-menu .heading")?.textContent === "Remove far from Codex? Lost with it: startup_timeout_sec.");
  choose("Cancel");
  expect(installed("servers-table").startsWith(others) && (await kept("codex/config.toml")).includes("startup_timeout_sec = 20"), "a removal went on with no answer");
  far.click();
  await until("the question again", () => document.querySelector(".side-menu .heading"));
  choose("Remove");
  await until(() => `the removal, where the table read "${installed("servers-table")}"`, () => installed("servers-table").startsWith("docs docs-mcp: Antigravity; far https://example.com/mcp: none;"));
  // Put back, it is as Codex's command writes it: on, and without what was Codex's own.
  await flip("servers-table", "far", "Codex", `docs docs-mcp: Antigravity; far https://example.com/mcp: Codex; ${notes}: Claude Code; ${spare}: none`);
  expect(!(await kept("codex/config.toml")).includes("startup_timeout_sec"), "what Codex kept came back, which its command does not write");
  $("close-settings").click();
});

test("Settings › Skills lists the skills of every agent's own folder in one table, with those that come with the agents folded under it, installs one for another agent by a link, hands a folder to the agent that linked to it, puts the last copy in the Trash, adds one from its folder for every agent, and opens a skill in the editor", async () => {
  $("show-settings").click();
  one('#settings-nav [data-page="skills"]').click();
  const brief = "brief Answer briefly.";
  const review = "review Review a change before it lands.";
  await until(() => `the skills, which read "${installed("skills-table")}"`, () => installed("skills-table") === `${brief}: Codex; ${review}: Claude Code`);
  // What comes with an agent, built in or from a plugin, is folded under the table, marked where it comes and with no switch.
  const given = () => all("#skills-given-table li:not(.head)").map((row) => `${one(".name", row).textContent} ${all(".given", row).map((mark) => mark.title).join()}`);
  expect($("skills-given-count").textContent === "3 come with the agents" && !$("skills-given").open, `the fold read "${$("skills-given-count").textContent}", or was open`);
  expect(given().join("; ") === "antigravity_guide Antigravity: built in; borrow Claude Code: plugin rusty; skill-creator Codex: built in" && !document.querySelector("#skills-given-table .switch"), `what comes with the agents read "${given().join("; ")}", or had a switch`);

  // One kept where no agent reads, taken from the only agent that links to it, keeps its row, and the same switch puts it back.
  await flip("skills-table", "brief", "Codex", `${brief}: none; ${review}: Claude Code`);
  expect(!(await kept("codex/skills/brief/SKILL.md")) && (await kept("kept/brief/SKILL.md")).includes("# Brief"), "the link stayed, or what it led to went");
  await flip("skills-table", "brief", "Codex", `${brief}: Codex; ${review}: Claude Code`);

  // Installed, it is a link in the agent's folder to the one copy.
  await flip("skills-table", "review", "Codex", `${brief}: Codex; ${review}: Claude Code, Codex`);
  await flip("skills-table", "review", "Antigravity", `${brief}: Codex; ${review}: Claude Code, Codex, Antigravity`);
  expect((await kept("codex/skills/review/SKILL.md")).includes("# Review") && (await kept("gemini/config/skills/review/SKILL.md")).includes("# Review"), "an agent's folder did not lead to the skill");

  // Taken from the agent whose folder keeps it, the folder moves to the first that linked to it, and the other leads there.
  await flip("skills-table", "review", "Claude Code", `${brief}: Codex; ${review}: Codex, Antigravity`);
  expect(!(await kept("claude/skills/review/SKILL.md")) && (await kept("gemini/config/skills/review/SKILL.md")).includes("# Review"), "the skill did not move to the agent that linked to it");
  // A link goes alone. The last copy goes to the Trash, which the page says.
  await flip("skills-table", "review", "Antigravity", `${brief}: Codex; ${review}: Codex`);
  await flip("skills-table", "review", "Codex", `${brief}: Codex`);
  expect(toast() === "Moved review to the Trash" && (await kept("trash/review/SKILL.md")).includes("# Review"), `the last copy did not go to the Trash: the page said "${toast()}"`);

  // A skill is added from the folder it is kept in, by a link for every agent. A folder that holds none is refused, as is a name that is there.
  const add = (folder: string) => {
    $("skill-new").click();
    $("skill-folder").value = folder;
    $("skill-save").click();
  };
  add(`${world()}/kept`);
  await until("the refusal", () => toast().includes("holds no SKILL.md") && !$("skill-form").hidden);
  const notes = "notes Take notes.";
  add(`${world()}/kept/notes`);
  await until(() => `the new skill, where the table read "${installed("skills-table")}"`, () => installed("skills-table") === `${brief}: Codex; ${notes}: Claude Code, Codex, Antigravity` && $("skill-form").hidden);
  expect((await kept("claude/skills/notes/SKILL.md")).includes("# Notes") && (await kept("gemini/config/skills/notes/SKILL.md")).includes("# Notes"), "an agent's folder did not lead to the new skill");
  add(`${world()}/kept/notes`);
  await until("a name taken refused", () => toast().includes("notes is installed already"));
  $("skill-cancel").click();

  // A skill's name opens it in the editor, a tab beside the panes, and Settings makes way for it.
  all("#skills-table button.name").find((name) => name.textContent === "notes")!.click();
  await until("the skill's file beside the panes", () => $("settings").hidden && sideNames().split(",").includes("SKILL.md"));
});
