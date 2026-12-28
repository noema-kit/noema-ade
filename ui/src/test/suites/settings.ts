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

test("Settings › Skills lists ADE's skill and each agent's, lends one to another agent by a link that is taken back, and opens one in the editor", async () => {
  $("show-settings").click();
  one('#settings-nav [data-page="skills"]').click();
  const listed = () => all("#skills-list h3, #skills-list li").map((row) => (row.tagName === "H3" ? `${row.textContent}:` : `${one("h4", row).textContent} ${one(".note", row).textContent}`)).join(" ");
  await until("the skills", () => listed().startsWith("Noema ADE: noema-ade Work inside Noema ADE") && listed().endsWith("Claude Code: review Review a change before it lands."));
  const row = (agent: string) => all("#skills-list h3").find((head) => head.textContent === agent)?.nextElementSibling?.querySelector<HTMLElement>("li");
  // Lent to Codex, it is a link in Codex's folder to the one copy, and is no longer offered to it.
  one('[aria-label="Share with another agent"]', row("Claude Code")!).click();
  expect(all(".side-menu .item .label").map((item) => item.textContent).join() === "Codex,Antigravity", "the menu did not offer the two other agents");
  choose("Codex");
  await until("the skill under Codex", () => row("Codex")?.textContent!.startsWith("reviewLinked"));
  const work = state.snapshot.sessions.find((session) => session.title === "Alpha")!.folder!;
  expect((await onDisk(`${work}/codex/skills/review/SKILL.md`))?.includes("# Review"), "Codex's folder did not lead to the skill");
  one('[aria-label="Share with another agent"]', row("Claude Code")!).click();
  expect(all(".side-menu .item .label").map((item) => item.textContent).join() === "Antigravity", "a skill Codex has was offered to it again");
  key("Escape");
  // Taken back, the link goes and the skill stays where it is kept.
  one('[aria-label="Remove the link"]', row("Codex")!).click();
  await until("the link gone", () => !row("Codex") && row("Claude Code"));
  expect((await onDisk(`${work}/claude/skills/review/SKILL.md`))?.includes("# Review"), "taking the link back took the skill");
  // Opened, its file is a tab beside the panes, and Settings makes way for it.
  one('[aria-label="Open"]', row("Claude Code")!).click();
  await until("the skill's file beside the panes", () => $("settings").hidden && sideNames().split(",").includes("SKILL.md"));
});
