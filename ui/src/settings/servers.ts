// MCP servers: those a person lists in Settings, each a command or the
// address of one over HTTP. The core hands those that are on to every agent
// it starts, beside ADE's own tools, and writes no agent's settings.

import { el } from "../shared/dom";
import { listed } from "./listed";
import type { Server } from "../shared/types";

/** What the page lends this file. */
interface Lent {
  /** Keeps these as the listed servers. True when the core did; a refusal is shown by the page. */
  keep: (servers: Server[]) => Promise<boolean>;
  icon: (name: "edit" | "trash" | "servers") => SVGElement;
}

/** Takes the servers the core keeps, and draws the page. */
export let drawServers: (now: Server[]) => void = () => {};

export function setupServers({ keep, icon }: Lent) {
  drawServers = listed<Server>({
    one: "server",
    parts: ["name", "run"],
    blank: { name: "", run: "", on: true },
    fresh: "New server",
    keep,
    icon,
    row: (server, change) => {
      const handed = el("button", { type: "button", className: "switch", role: "switch", ariaChecked: String(server.on), ariaLabel: `Hand ${server.name} to agents`, title: server.on ? "On" : "Off" });
      handed.addEventListener("click", () => change({ ...server, on: !server.on }));
      return { sign: icon("servers"), note: server.run, out: !server.on, tools: [handed] };
    },
  });
}
