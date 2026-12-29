// Skills: those each agent finds in its own folder, in one table, read as
// the page opens. A switch installs a skill for an agent by a link to where
// it is kept, or removes it, the form adds one from its folder for every
// agent, and a skill's name opens it in the editor. Those that come with an
// agent, built in or from a plugin, are listed folded under the table.

import { $ } from "../shared/dom";
import type { Agent, Skill } from "../shared/types";
import { drawInstalled, type Installed, type Lent as Table } from "./installed";

/** What the page lends this file. */
interface Lent extends Table {
  /** Asks the core about the skills, and answers them as they then are. A refusal is shown by the page, and answers null. */
  ask: (command: string, args?: object) => Promise<Skill[] | null>;
  /** Opens a file in the editor. */
  open: (path: string) => unknown;
  toast: (message: string) => unknown;
}

let lent: Lent;

/** Asks the core for a change, or for the skills as they are, and draws what it answers. Whether it did. */
async function change(command: string, args?: { name: string; agent: Agent } | { folder: string }) {
  const skills = await lent.ask(command, args);
  if (!skills) return false;
  const rows = skills.map(({ name, description, file, agents, comes }): Installed => {
    const has: Installed["agents"] = {};
    for (const agent of Object.keys(comes) as Agent[]) has[agent] = "given";
    for (const agent of agents) has[agent] = "on";
    // One that only comes with agents stays as it is.
    return { name, note: description, agents: has, comes, fixed: !agents.length && Object.keys(comes).length > 0, open: () => lent.open(file) };
  });
  const [own, given] = [rows.filter((row) => !row.fixed), rows.filter((row) => row.fixed)];
  drawInstalled($("skills-table"), own, lent, ({ name }, agent, install) => change(install ? "install" : "remove", { name, agent }));
  drawInstalled($("skills-given-table"), given, lent);
  $("skills-none").hidden = own.length > 0;
  $("skills-given").hidden = given.length === 0;
  $("skills-given-count").textContent = `${given.length} ${given.length === 1 ? "comes" : "come"} with the agents`;
  // A skill no link led to is listed no longer: its folder went to the Trash.
  if (command === "remove" && args && "name" in args && !own.some((skill) => skill.name === args.name)) lent.toast(`Moved ${args.name} to the Trash`);
  return true;
}

/** Reads the skills again, as the page opens. */
export const drawSkills = () => change("list");

export function setupSkills(lend: Lent) {
  lent = lend;
  const folder = $("skill-folder");
  const form = (open: boolean) => {
    $("skill-form").hidden = !open;
    folder.value = "";
    if (open) folder.focus();
  };
  const save = async () => (await change("add", { folder: folder.value })) && form(false);
  $("skill-new").addEventListener("click", () => form(true));
  $("skill-cancel").addEventListener("click", () => form(false));
  $("skill-save").addEventListener("click", save);
  folder.addEventListener("keydown", (event) => event.key === "Enter" && (event.preventDefault(), save()));
}
