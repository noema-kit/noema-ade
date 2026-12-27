// Skills: ADE's own and those each agent finds in its own folder, read as
// the page opens. A skill opens in the editor, and is lent to another agent
// by a link in that agent's folder, which is taken back there.

import { $, button, el, hold } from "../shared/dom";
import { menu, menuItem } from "../shared/menu";
import type { Agent, Skill } from "../shared/types";

/** What the page lends this file. */
interface Lent {
  /** Asks the core about the skills, and answers them as they then are. A refusal is shown by the page, and answers null. */
  ask: (command: string, args?: object) => Promise<Skill[] | null>;
  /** Opens a file in the editor. */
  open: (path: string) => unknown;
  icon: (name: "fileText" | "link" | "discard") => SVGElement;
  /** What each agent is called. */
  names: Record<Agent, string>;
}

/** The agents that keep a folder of skills, in the order the page lists them. */
const KEEP: Agent[] = ["claude", "codex", "antigravity"];

let lent: Lent;

function draw(skills: Skill[]) {
  const row = (skill: Skill) => {
    const others = KEEP.filter((agent) => agent !== skill.agent && !skills.some((other) => other.agent === agent && other.name === skill.name));
    const lend = (anchor: HTMLElement) => menu(anchor, others.map((agent) => menuItem(lent.names[agent], () => change("share", { folder: skill.folder, agent }))));
    const tools = el(
      "span",
      { className: "actions" },
      others.length > 0 && button("icon", lent.icon("link"), "Share with another agent", (event) => lend(event.currentTarget as HTMLElement)),
      skill.link && button("icon delete", lent.icon("discard"), "Remove the link", () => change("unshare", { folder: skill.folder })),
      button("icon", lent.icon("fileText"), "Open", () => lent.open(`${skill.folder}/SKILL.md`)),
    );
    const head = el("h4", {}, skill.name, skill.link && el("span", { className: "chip plain", textContent: "Linked", title: skill.link }));
    return el("li", { className: "field host skill" }, el("div", {}, head, el("p", { className: "note", textContent: skill.description, title: skill.description })), tools);
  };
  const groups = [null, ...KEEP].map((agent) => [agent, skills.filter((skill) => skill.agent === agent)] as const).filter(([, kept]) => kept.length);
  hold($("skills-list"), ...groups.flatMap(([agent, kept]) => [el("h3", {}, agent ? lent.names[agent] : "Noema ADE"), el("ul", { className: "hosts" }, ...kept.map(row))]));
  $("skills-none").hidden = skills.length > 0;
}

/** Asks the core for a change, or for the skills as they are, and draws what it answers. */
async function change(command: string, args?: object) {
  const skills = await lent.ask(command, args);
  if (skills) draw(skills);
}

/** Reads the skills again, as the page opens. */
export const drawSkills = () => change("list");

export function setupSkills(lend: Lent) {
  lent = lend;
}
