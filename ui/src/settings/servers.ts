// MCP servers: those each agent has in its own settings, in one table. A
// switch installs a server for an agent, or removes it, by the agent's own
// command, and the form installs a new one for every agent. A removal that
// loses what the agent keeps for the server asks first.

import { $ } from "../shared/dom";
import { menu, menuHeading, menuItem } from "../shared/menu";
import type { Server } from "../shared/types";
import { drawInstalled, type Installed, type Lent as Table } from "./installed";

/** What the page lends this file. */
interface Lent extends Table {
  /** Asks the core about the servers, and answers them as they then are. A refusal is shown by the page, and answers null. */
  ask: (command: string, args?: object) => Promise<Server[] | null>;
}

let lent: Lent;

/** Asks the core for a change, or for the servers as they are, and draws what it answers. Whether it did. */
async function change(command: string, args?: object) {
  const servers = await lent.ask(command, args);
  if (!servers) return false;
  const rows = servers.map(({ name, runs, agents }) => {
    const has: Installed["agents"] = {};
    for (const agent of Object.keys(agents) as (keyof typeof agents)[]) has[agent] = agents[agent]!.off ? "paused" : "on";
    return { name, note: runs, agents: has };
  });
  drawInstalled($("servers-table"), rows, lent, async ({ name }, agent, install, from) => {
    const own = servers.find((server) => server.name === name)?.agents[agent]?.own ?? [];
    if (install || !own.length) return change(install ? "install" : "remove", { name, agent });
    const called = lent.names[agent];
    menu(from, [menuHeading(`Remove ${name} from ${called}? Lost with it: ${own.join(", ")}.`), menuItem("Remove", () => change("remove", { name, agent })), menuItem("Cancel", () => {})]);
  });
  $("servers-none").hidden = servers.length > 0;
  return true;
}

/** Reads the servers again, as the page opens. */
export const drawServers = () => change("list");

export function setupServers(lend: Lent) {
  lent = lend;
  const [name, run] = [$("server-name"), $("server-run")];
  const form = (open: boolean) => {
    $("server-form").hidden = !open;
    name.value = run.value = "";
    if (open) name.focus();
  };
  const save = async () => (await change("add", { name: name.value, run: run.value })) && form(false);
  $("server-new").addEventListener("click", () => form(true));
  $("server-cancel").addEventListener("click", () => form(false));
  $("server-save").addEventListener("click", save);
  for (const field of [name, run]) field.addEventListener("keydown", (event) => event.key === "Enter" && (event.preventDefault(), save()));
}
