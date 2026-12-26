// The map of domains: adding, linking and moving them, the sessions in them, the panel and the list beside it, an import and the arranging.

import { setWidth, state } from "../../main";
import { $ } from "../../shared/dom";
import { expect, sleep, test, until } from "../harness";
import { addRootDomain, all, carryTo, centre, clickDomain, count, domain, doubleClickMap, drag, enterName, giveName, leaf, leaves, links, one, pointer, row, sign, snapshot, titles, toast, treeRow, unfoldTree } from "../page";

test("the agent's history stays out of the session list", async () => {
  await until("five sessions", () => state.snapshot.sessions.length === 5);
  const listed = [...titles("open-list"), ...titles("tree")];
  expect(!listed.length, `the list showed ${listed}`);
});

test("double-clicking empty space adds a root domain", async () => {
  await addRootDomain("System", 0.4, 0.3);
  await addRootDomain("AI", 0.6, 0.3);
  await addRootDomain("Memory", 0.5, 0.7);
  expect(state.snapshot.domains.length === 3, "expected three domains");
});

test("every domain is painted", async () => {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const scale = $("map").width / $("map").clientWidth;
  const ctx = $("map").getContext("2d")!;
  const [r0, g0, b0] = ctx.getImageData(2, $("map").height - 2, 1, 1).data; // The bare map.
  for (const item of state.snapshot.domains) {
    const [x, y] = centre(item).map((at) => Math.round(at * scale));
    const { data } = ctx.getImageData(x - 6, y - 6, 13, 13);
    let marked = false;
    for (let at = 0; at < data.length; at += 4) {
      marked ||= Math.abs(data[at] - r0) + Math.abs(data[at + 1] - g0) + Math.abs(data[at + 2] - b0) > 90;
    }
    expect(marked, `nothing marks ${item.name} on the map`);
  }
});

test("shift-dragging links domains, and a domain can have two parents", async () => {
  await drag(domain("System"), domain("Memory"), { shiftKey: true });
  await drag(domain("AI"), domain("Memory"), { shiftKey: true });
  expect(links() === 2, `expected 2 links, found ${links()}`);
});

test("a link that would form a loop is refused", async () => {
  await drag(domain("Memory"), domain("System"), { shiftKey: true });
  expect(toast().includes("loop"), `the message was "${toast()}"`);
  expect(links() === 2, `expected 2 links, found ${links()}`);
});

test("dragging a domain moves it and the move is saved", async () => {
  const saved = async () => (await snapshot()).domains.find((item) => item.name === "AI")!;
  const before = await saved();
  const [x, y] = centre(domain("AI"));
  pointer($("map"), "pointerdown", [x, y]);
  pointer($("map"), "pointermove", [x + 30, y + 20]);
  pointer($("map"), "pointermove", [x + 60, y + 40]);
  pointer($("map"), "pointerup", [x + 60, y + 40]);
  await sleep(300);
  const [nowX, nowY] = centre(domain("AI"));
  const moved = [Math.round(nowX - x), Math.round(nowY - y)];
  expect(moved[0] === 60 && moved[1] === 40, `it moved by ${moved} on screen`);
  const after = await saved();
  expect(after.x > before.x && after.y > before.y, "the new position was not saved");
});

test("sessions join a domain from the history, and its parents count them once", async () => {
  await clickDomain("Memory");
  $("add-existing").click();
  await until("the history", () => titles("picker-list").length === 5);
  const sign = (title: string) => one("svg.agent", row("picker-list", title)!).classList;
  const signs = sign("Alpha").contains("claude") && sign("Delta").contains("codex") && sign("Epsilon").contains("antigravity");
  expect(signs, "the history did not show each session's agent");
  const only = (name: string) => [...$("picker-agent").children].find((option) => option.textContent === name)!.click();
  only("Codex");
  expect(titles("picker-list").join() === "Delta", `Codex's sessions were ${titles("picker-list")}`);
  only("Antigravity");
  expect(titles("picker-list").join() === "Epsilon", `Antigravity's sessions were ${titles("picker-list")}`);
  $("picker-agent").children[0].click();
  row("picker-list", "Alpha")!.click();
  row("picker-list", "Beta")!.click();
  one("form", $("picker")).requestSubmit();
  await until("the sessions in Memory", () => count("Memory") === 2 && $("picker").hidden);
  expect(count("System") === 2 && count("AI") === 2, "the parents did not count them");
  expect(leaves().sort().join() === "Alpha,Beta", `the list showed ${leaves()}`);
});

test("the panel shows a domain's sessions and its parents", async () => {
  expect(titles("domain-sessions").sort().join() === "Alpha,Beta", `sessions were ${titles("domain-sessions")}`);
  pointer($("panel-edge"), "pointerdown", [innerWidth - 320, 300]);
  pointer($("panel-edge"), "pointermove", [innerWidth - 400, 300]);
  pointer($("panel-edge"), "pointerup", [innerWidth - 400, 300]);
  // Rounded, as the panel may still be sliding in, which leaves a fraction of a pixel.
  expect(Math.round($("panel").getBoundingClientRect().width) === 400, "the panel kept its width");
  setWidth("panel");
  const parents = all(".go", $("domain-links")).map((node) => node.textContent);
  expect(parents.sort().join() === "AI,System", `parents were ${parents}`);
});

test("a search finds a session by what was said in it, in the Search list and in the history", async () => {
  const search = (box: "search-text" | "picker-search", text: string) => {
    $(box).focus();
    $(box).value = text;
    $(box).dispatchEvent(new Event("input", { bubbles: true }));
  };
  // A title matches as it is typed, with nothing to wait for.
  const found = () => all("#search-found .node.leaf .title").map((title) => title.textContent);
  sign("search").click();
  search("search-text", "alp");
  expect(found().length > 0 && found().every((title) => title === "Alpha"), `a title found ${found()}`);
  // What the agent answered in Beta, in other letters' case, comes a moment later with the place it was said.
  search("search-text", "REPLAYED once");
  await until("the session that said it", () => found().length > 0 && found().every((title) => title === "Beta"));
  const quote = one(".quote .said", $("search-found"));
  expect(one("mark", quote).textContent === "replayed once", `the search marked "${quote.textContent}"`);
  expect(quote.textContent === "It is replayed once per mount.", `the search quoted "${quote.textContent}"`);
  search("search-text", "");
  expect(!$("search-found").children.length, `an empty search kept ${found()}`);
  sign("sessions").click();
  expect(leaves().sort().join() === "Alpha,Beta", `the list kept ${leaves()}`);

  // The history finds a session of another agent the same way.
  $("add-existing").click();
  await until("the history", () => titles("picker-list").length === 3);
  search("picker-search", "journal");
  await until("the session that said it", () => titles("picker-list").join() === "Delta");
  const said = one(".said", row("picker-list", "Delta")!);
  expect(said.textContent === "Journal written to disk." && one("mark", said).textContent === "Journal", `the history quoted "${said.textContent}"`);
  $("picker-cancel").click();
});

test("a subdomain is added from the panel, and the sessions' rows stay in place as the panel is drawn again", async () => {
  // A row made again would lose its height while out of sight, and a long list would slide under its reader.
  const rows = [...$("domain-sessions").children];
  $("add-subdomain").click();
  await giveName("CXL");
  expect(links() === 3, `expected 3 links, found ${links()}`);
  await until("the panel drawn again", () => all(".go", $("domain-links")).some((node) => node.textContent === "CXL"));
  expect(rows.length === 2 && rows.every((row, at) => $("domain-sessions").children[at] === row), "the rows were made again");
});

test("the list folds its domains, and a session dropped on one there joins it", async () => {
  unfoldTree();
  const shown = () => [...$("tree").children].map((node) => one(".title", node).textContent);
  expect(shown().includes("CXL") && shown().includes("Alpha"), `the unfolded list showed ${shown()}`);
  $("fold-tree").click();
  expect(shown().sort().join() === "AI,System", `the folded list showed ${shown()}`);
  unfoldTree();
  await carryTo(leaf("Alpha"), centre(treeRow("CXL")));
  await until("Alpha in CXL", () => count("CXL") === 1);
  expect(count("Memory") === 2, "Memory counted Alpha twice");
  await sleep(300); // A click just after a carry ends opens nothing.
});

test("each level of the list has a line under its folder's mark, which passes every row in it clear of the row's own", () => {
  const box = (node: Element) => node.getBoundingClientRect();
  // The folders a row lies in, outermost first: the last row above it at each level.
  const folders: Element[] = [];
  let last: Element | undefined;
  for (const node of $("tree").children) {
    const [name, mark, lines] = [one(".title", node).textContent, box(one(".kind", node)), all(".guides i", node).map(box)];
    const depth = Math.round((mark.left - box(node).left - 6) / 16);
    expect(lines.length === depth, `${name} lies ${depth} deep and had ${lines.length} lines`);
    for (const [level, line] of lines.entries()) {
      const under = box(one(".kind", folders[level]));
      const off = Math.round(line.left - (under.left + under.width / 2));
      expect(Math.abs(off) <= 1, `a line beside ${name} stood ${off}px off the middle of its folder's mark`);
      expect(line.left + 1 <= mark.left, `a line crossed the mark of ${name}`);
      expect(Math.abs(line.top - box(last!).bottom) <= 0.5 && line.bottom === box(node).bottom, `a line broke off above or within ${name}`);
    }
    folders[depth] = last = node;
  }
  expect(folders.length > 2, `the list showed only ${folders.length} levels`);
});

test("typing a folder in the name box imports its tree of domains", async () => {
  // The fixture sessions ran in the folder that also holds the fixture tree.
  const work = one(".folder", row("domain-sessions", "Beta")!).textContent;
  doubleClickMap(0.5, 0.9);
  await enterName(`${work}/topics`);
  await until("the imported domains", () => domain("topics") && domain("kernel"));
  const { domains, links: linked } = await snapshot();
  const id = (name: string) => domains.find((item) => item.name === name)?.id;
  const holds = (parent: string, child: string) => linked.some(([a, b]) => a === id(parent) && b === id(child));
  expect(holds("topics", "os") && holds("os", "kernel") && holds("os", "linux"), "the tree lost its shape");
  expect(holds("topics", "memory") && !id(".hidden"), "a folder was missed or a hidden one added");
});

test("arranging lays every domain out by depth, and undoing puts them back", async () => {
  const places = () => state.snapshot.domains.map(({ x, y }) => [Math.round(x), Math.round(y)]);
  const before = JSON.stringify(places());
  $("arrange-map").click();
  await until("new places", () => JSON.stringify(places()) !== before);
  const now = places();
  for (const [at, [x, y]] of now.entries()) {
    for (const [x2, y2] of now.slice(at + 1)) expect(Math.hypot(x - x2, y - y2) > 100, "two domains landed too close");
  }
  expect(toast().startsWith("Arranged"), `the message was "${toast()}"`);
  one("button", $("toast")).click();
  await until("the old places", () => JSON.stringify(places()) === before);
});
