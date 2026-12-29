// What the agents have, as Settings › MCP and › Skills list it: a row for
// each server or skill and a column for each agent, whose switch installs it
// for that agent or removes it. What comes with an agent has a mark there in
// place of a switch.

import { el, hold } from "../shared/dom";
import type { Agent } from "../shared/types";

/** The agents that keep servers and skills of their own, in the order of the columns. */
const KEEP: Agent[] = ["claude", "codex", "antigravity"];

/** How an agent has a row: installed, installed and turned off in its own settings, or come with it. */
type Has = "on" | "paused" | "given";

/** A row: its name, what is told beside it, how each agent has it, what brings it to those it comes with, and what its name opens, if anything. One that is `fixed` has no switch. */
export interface Installed {
  name: string;
  note: string;
  agents: Partial<Record<Agent, Has>>;
  comes?: Partial<Record<Agent, string>>;
  fixed?: boolean;
  open?: () => unknown;
}

/** What a page lends its table. */
export interface Lent {
  /** What each agent is called, and its mark. */
  names: Record<Agent, string>;
  mark: (agent: Agent) => Element;
}

/** Draws `rows` in `table`, under the agents' marks. `change` installs a row for an agent, or removes it, from the switch it is given. */
export function drawInstalled(table: HTMLElement, rows: Installed[], { names, mark }: Lent, change?: (row: Installed, agent: Agent, install: boolean, from: HTMLElement) => Promise<unknown>) {
  const head = el("li", { className: "head" }, ...KEEP.map((agent) => el("span", { title: names[agent] }, mark(agent))));
  const line = (row: Installed) => {
    const name = row.open ? el("button", { type: "button", className: "name", textContent: row.name }) : el("span", { className: "name", textContent: row.name });
    if (row.open) name.addEventListener("click", row.open);
    const cells = KEEP.map((agent) => {
      const has = row.agents[agent];
      if (has === "given") return el("span", { className: "given", role: "img", ariaLabel: `${row.name} comes with ${names[agent]}`, title: `${names[agent]}: ${row.comes?.[agent]}` });
      if (row.fixed || !change) return el("span", {});
      const title = has === "paused" ? `Off in ${names[agent]}'s own settings` : names[agent];
      const made = el("button", { type: "button", className: `switch${has === "paused" ? " paused" : ""}`, role: "switch", ariaChecked: String(Boolean(has)), ariaLabel: `${row.name} for ${names[agent]}`, title });
      // An agent's own command takes a moment, and is asked once.
      made.addEventListener("click", () => {
        made.disabled = true;
        change(row, agent, !has, made).finally(() => (made.disabled = false));
      });
      return made;
    });
    return el("li", {}, name, el("span", { className: "note", textContent: row.note, title: row.note }), ...cells);
  };
  hold(table, head, ...rows.map(line));
  table.hidden = rows.length === 0;
}
