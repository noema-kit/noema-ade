// Agents: those a person names in Settings, each run by a command that
// speaks the Agent Client Protocol. Their sessions run as chats, and the
// core keeps them, as it cannot read their records.

import { listed } from "./listed";
import type { Named } from "../shared/types";

/** What the page lends this file. */
interface Lent {
  /** Keeps these as the named agents. True when the core did; a refusal is shown by the page. */
  keep: (agents: Named[]) => Promise<boolean>;
  icon: (name: "edit" | "trash") => SVGElement;
  /** The mark of an agent named in Settings. */
  mark: () => SVGElement;
}

/** Takes the agents the core keeps, and draws the page. */
export let drawAgents: (now: Named[]) => void = () => {};

export function setupAgents({ keep, icon, mark }: Lent) {
  drawAgents = listed<Named>({ one: "agent", parts: ["name", "command"], blank: { name: "", command: "" }, fresh: "New agent", keep, icon, row: (agent) => ({ sign: mark(), note: agent.command }) });
}
