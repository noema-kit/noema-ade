// New session on the phone: its agent, the domain it goes on, the folder it
// works in and, where the person has it ready, what it is told first. The window starts it, behind what the
// person looks at there.

import { AGENTS } from "../app/icons";
import { el } from "../shared/dom";
import { nest } from "../shared/domains";
import type { Agent, Domain, DomainId, SessionKey } from "../shared/types";
import { ask } from "./requests";
import { type Standing, told } from "./state";

/** What the form needs of the page. */
interface Lent {
  /** Says something to the person for a moment. */
  tell(message: string): void;
  /** Turns to the session just started. */
  started(session: SessionKey): void;
}

/** The form, and what readies it as it shows. */
export function makeStarter(lent: Lent) {
  const agents = el("div", { className: "segmented" }, ...(Object.keys(AGENTS) as Agent[]).map((agent) => el("button", { type: "button", textContent: AGENTS[agent], value: agent })));
  const domain = el("select", { ariaLabel: "Domain" });
  const folders = el("datalist", { id: "phone-folders" });
  const folder = el("input", { placeholder: "Folder, such as ~/project", ariaLabel: "Folder", autocomplete: "off", spellcheck: false });
  folder.setAttribute("list", folders.id);
  folder.setAttribute("autocapitalize", "off");
  const prompt = el("textarea", { placeholder: "What to do, or leave empty and type in the chat", ariaLabel: "What to do", rows: 5 });
  const begin = el("button", { className: "begin", type: "button", textContent: "Start" });
  const node = el("div", { className: "form" }, agents, domain, folder, folders, prompt, begin);
  let agent: Agent = "claude";

  /** Offers the domains as they nest, each once and a step in under the first it lies under, and the folders sessions worked in, the latest first. */
  function offer() {
    for (const choice of agents.children as HTMLCollectionOf<HTMLButtonElement>) choice.classList.toggle("on", choice.value === agent);
    const tree = nest(told.domains, told.links, []);
    const offered = new Map<DomainId, HTMLOptionElement>();
    const walk = (under: Domain, depth: number) => {
      if (offered.has(under.id)) return;
      offered.set(under.id, el("option", { value: String(under.id), textContent: `${"\u00a0\u00a0".repeat(depth)}${under.name}` }));
      for (const child of tree.kids.get(under.id)!) walk(child, depth + 1);
    };
    for (const root of tree.roots) walk(root, 0);
    const chosen = domain.value;
    domain.replaceChildren(...offered.values());
    if (chosen) domain.value = chosen;
    // With no domain yet the window says so when asked to start.
    domain.hidden = !offered.size;
    const worked = [...new Set(told.sessions.flatMap((session) => (session.folder && !session.host ? [session.folder] : [])))];
    folders.replaceChildren(...worked.map((value) => el("option", { value })));
    if (!folder.value && worked.length) folder.value = worked[0];
  }

  async function start() {
    const [where, what] = [folder.value.trim(), prompt.value.trim()];
    if (!where) return lent.tell("Name a folder on the Mac");
    begin.disabled = true;
    try {
      const { session } = await ask<{ session: SessionKey }>("phone", "start", { agent, folder: where, prompt: what, domain: domain.value ? Number(domain.value) : null });
      prompt.value = "";
      // The window lists it at once, so its chat shows as soon as the phone has heard of it.
      told.board = (await ask<{ board: Standing[] }>("phone", "board")).board;
      lent.started(session);
    } catch (error) {
      lent.tell((error as Error).message);
    } finally {
      begin.disabled = false;
    }
  }

  for (const choice of agents.children as HTMLCollectionOf<HTMLButtonElement>) choice.addEventListener("click", () => ((agent = choice.value as Agent), offer()));
  begin.addEventListener("click", () => void start());
  return { node, offer };
}
