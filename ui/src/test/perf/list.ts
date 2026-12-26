// The map and the lists around it with 31 domains and 750 sessions: zooming, a domain's panel, the tree folded and unfolded, the history of every session, and a search as it is typed.

import { $ } from "../../shared/dom";
import { before, measure, painted, until } from "../harness";
import { centre, clickDomain, crowd, domain, sign } from "../page";

before(crowd);

/** Types `text` into the search box `box`. */
function type(box: "search-text" | "picker-search", text: string) {
  $(box).value = text;
  $(box).dispatchEvent(new Event("input", { bubbles: true }));
}

measure("zoom the map a notch", (round) => {
  const [clientX, clientY] = centre(domain("project-0"));
  $("map").dispatchEvent(new WheelEvent("wheel", { clientX, clientY, deltaY: round < 6 ? -40 : 40, bubbles: true, cancelable: true }));
}, { repeat: 12, budget: 30, frame: 100 });
measure("show a domain's panel", (round) => clickDomain(`project-${round}`), { repeat: 5, budget: 50, frame: 100 });
measure("fold or unfold every domain of the list", () => $("fold-tree").click(), { repeat: 6, budget: 150, frame: 150 });

// The history offers every session the domain does not hold.
const history = async () => {
  $("add-existing").click();
  await until("the history", () => $("picker-list").children.length > 100);
};
measure("open a domain's history", async () => {
  await history();
  await painted();
  $("picker-cancel").click();
}, { repeat: 3, budget: 180, frame: 150 });
measure("type a letter in the history's search", async (round) => {
  if (!round) await history();
  type("picker-search", "replays".slice(0, round + 1));
  if (round === 6) $("picker-cancel").click();
}, { repeat: 7, budget: 40, frame: 100 });
measure("type a letter in the Search list", (round) => {
  if (!round) sign("search").click();
  type("search-text", "session 1".slice(0, round + 1));
}, { repeat: 9, budget: 40, frame: 100 });
