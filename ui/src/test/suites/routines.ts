// A routine: made in its sheet, run now and again in one session.

import { panes, state } from "../../main";
import { $ } from "../../shared/dom";
import { before, expect, sleep, test, until } from "../harness";
import { all, answer, asked, choose, clickDomain, count, domain, leaf, newest, one, row, seed, snapshot, toast, unfoldTree } from "../page";

before(seed);

test("a routine made in its sheet runs now as a chat in its domain, waits for the person in a tab, and goes on in the same session at each run", async () => {
  const before = panes.length;
  await clickDomain("Memory");
  $("add-routine").click();
  await until("the routine's sheet", () => !$("routine").hidden && $("routine-domain").value === String(domain("Memory")!.id));
  $("routine-name").value = "Journal";

  // The folder comes from the system's panel, and the prompt from a file in it, then a skill.
  $("routine-choose").click();
  await until("the folder chosen", () => $("routine-folder").value.endsWith("/routine"));
  $("routine-prompt").value = "";
  $("routine-load").click();
  await until("the file's text in the prompt", () => $("routine-prompt").value === "Review the day");
  $("routine-load").click();
  const skill = `${$("routine-folder").value}/.claude/skills/journal/SKILL.md`;
  await until("the skill in the prompt", () => $("routine-prompt").value === `Review the day\n\nUse the \`journal\` skill at \`${skill}\`.`);

  // Daily on the days chosen says what it means; cron starts from it, and a mistake in it is told.
  const repeat = (name: string) => one(`#routine-repeat [data-repeat="${name}"]`).click();
  repeat("daily");
  expect(!$("routine-days").hidden && !$("routine-at").hidden && $("routine-each").hidden && $("routine-crontab").hidden, "daily did not ask for days and a time");
  for (const day of ["Sunday", "Saturday"]) one(`#routine-days [aria-label="${day}"]`).click();
  $("routine-time").value = "00:15";
  $("routine-time").dispatchEvent(new Event("input"));
  await until("the schedule said", () => $("routine-next").textContent!.startsWith("Weekdays at 00:15 · next "));
  repeat("cron");
  expect($("routine-cron").value === "15 0 * * 1-5", `cron started from ${$("routine-cron").value}`);
  $("routine-cron").value = "61 0 * * 1-5";
  $("routine-cron").dispatchEvent(new Event("input"));
  await until("the mistake told", () => $("routine-next").classList.contains("wrong") && $("routine-next").textContent!.includes("61 is not from 0 to 59"));
  $("routine-cron").value = "15 0 * * 1-5";
  repeat("daily");
  expect(all("#routine-days .on").length === 5 && $("routine-time").value === "00:15", "daily did not start from cron");
  (one("#routine-sheet") as HTMLFormElement).requestSubmit();
  await until("the routine in the list", () => $("routine").hidden && row("routine-list", "Journal"));
  const kept = state.snapshot.routines.find((routine) => routine.name === "Journal")!;
  expect(kept.schedule === "15 0 * * 1-5" && kept.said === "Weekdays at 00:15" && kept.next && !kept.runs?.length, `the routine was kept as ${JSON.stringify(kept)}`);

  // Run now starts its agent as a chat in no tab. Its session joins the domain, and the run waits for the person.
  one('[aria-label="Run now"]', row("routine-list", "Journal")!).click();
  const last = async () => (await snapshot()).routines.find((routine) => routine.name === "Journal")?.runs?.[0];
  await until("the run to wait for the person", async () => (await last())?.outcome === "asks", 20000);
  const ran = (await last())!;
  expect(ran.keeper && ran.session && panes.length === before, `the run was ${JSON.stringify(ran)}`);
  window.dispatchEvent(new Event("focus"));
  await until("the run's mark in the list", () => row("routine-list", "Journal")?.querySelector(".dot.blocked"));
  expect(domain("Memory")!.sessions.some((key) => key.id === ran.session!.id), "the run's session did not join Memory");
  // In its domain, the run's session is marked as the routine's.
  await until("the run's session marked in the tree", () => {
    unfoldTree();
    return state.snapshot.sessions.find((session) => session.id === ran.session!.id)?.routine === "Journal" && all(".leaf .scheduled", $("tree")).some((mark) => mark.title === "Run by Journal");
  });

  // Opened from the sheet, the run takes a tab, whose chat runs its agent from the keeper, the question waiting.
  row("routine-list", "Journal")!.click();
  await until("the run in the sheet", () => document.querySelector("#routine-runs .run.asks"));
  one("#routine-runs .run.asks").click();
  const chat = await until("the chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])"));
  await until("its question", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
  const pane = newest();
  expect(pane.key === `${ran.session!.agent}/${ran.session!.id}` && pane.runs === "chat", "the tab did not run the run's session");

  // Answered there, the run is done, though its tab stays open.
  const finish = async (chat: HTMLElement) => {
    await until("the question", () => asked(chat)?.textContent!.startsWith("Which word should I add to notes.txt?"));
    answer(chat, "alpha");
    await until("the request", () => asked(chat)?.textContent!.startsWith("Allow Edit · notes.txt?"));
    answer(chat, "Allow");
    await until("the run done", async () => (await last())?.outcome === "done");
  };
  await finish(chat);

  // Run again, the routine goes on in the session, in the tab that has it open.
  const members = count("Memory");
  const again = async (what: string) => {
    const { id: was, due } = (await last())!;
    // A run is known by the second it was asked for in, and the stand-in ends one within it.
    await until("the next second", () => Date.now() >= (due + 1) * 1000);
    one('[aria-label="Run now"]', row("routine-list", "Journal")!).click();
    const run = await until(what, async () => {
      const run = (await last())!;
      return run.id !== was && run.outcome === "asks" ? run : undefined;
    }, 20000).catch(async (error) => {
      throw new Error(`${error.message}: the last run is ${JSON.stringify(await last())}, after ${was}; ${toast()}`);
    });
    expect(run.session?.id === ran.session!.id && count("Memory") === members, `${what} went to ${JSON.stringify(run)}, not on in ${ran.session!.id}`);
    return run;
  };
  const joined = await again("a run in the open tab");
  expect(!joined.keeper && panes.length === before + 1, "the run in the open tab started an agent of its own");
  await finish(chat);
  one(".close", pane.tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

  // With no tab it wakes the same session, which stays one row in its domain.
  const woken = await again("a run with no tab");
  expect(woken.keeper && panes.length === before, "the run with no tab was given one");
  unfoldTree();
  // Memory stands in the tree once under each domain that holds it.
  const [marked, stands] = [all(".leaf .scheduled", $("tree")).length, all(".node.domain .title", $("tree")).filter((title) => title.textContent === "Memory").length];
  expect(marked === stands && state.snapshot.sessions.filter((session) => session.routine === "Journal").length === 1, `the routine's session stands in ${marked} rows, and Memory in ${stands}`);
  window.dispatchEvent(new Event("focus"));
  await until("the woken run's mark", () => row("routine-list", "Journal")?.querySelector(".dot.blocked"));
  row("routine-list", "Journal")!.click();
  (await until("the woken run in the sheet", () => document.querySelector<HTMLElement>("#routine-runs .run.asks"))).click();
  await finish(await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])")));
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

  // While a terminal has the session, a run waits and says so, and starts once that closes.
  const { id: done } = (await last())!;
  await sleep(1100);
  leaf("Journal").click();
  await until("the session in a terminal", () => panes.length === before + 1 && newest().id != null && newest().runs === "terminal");
  const play = () => one('[aria-label="Run now"]', row("routine-list", "Journal")!).click();
  play();
  await until("why the run waits", () => toast().includes("open in a terminal"));
  expect((await last())!.id === done, "a run started beside the terminal");
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));
  play();
  await until("the run that waited", async () => {
    const run = (await last())!;
    return run.id !== done && run.outcome === "asks" && run.session?.id === ran.session!.id;
  }, 20000);
  // Its agent waits there now, so a click on its row opens it as a chat with that agent.
  window.dispatchEvent(new Event("focus"));
  await until("the run's mark once more", () => row("routine-list", "Journal")?.querySelector(".dot.blocked"));
  leaf("Journal").click();
  await finish(await until("its chat", () => document.querySelector<HTMLElement>(".pane:not([hidden]) .chat:not([hidden])")));
  one(".close", newest().tab).click();
  await until("the map", () => $("shell").hidden && !document.querySelector(".pane"));

  // Deleted from its menu, it goes, and its session stays.
  row("routine-list", "Journal")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 200 }));
  choose("Delete");
  await until("the routine gone", () => !row("routine-list", "Journal") && !state.snapshot.routines.length);
  expect(domain("Memory")!.sessions.some((key) => key.id === ran.session!.id), "the run's session left Memory with its routine");
});
