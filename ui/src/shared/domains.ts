// How the domains nest, for whatever lists them as folders: the window's
// list of sessions, and a phone's.

import type { Domain, DomainId, Session } from "./types";

/**
 * The domains under no other, each one's subdomains, both by name, and each
 * one's own sessions, the latest first. A domain under two others is among
 * the subdomains of both.
 */
export function nest(domains: Domain[], links: [parent: DomainId, child: DomainId][], sessions: Session[]) {
  const byName = (a: Domain, b: Domain) => a.name.localeCompare(b.name);
  const byId = new Map(domains.map((domain) => [domain.id, domain]));
  const kids = new Map<DomainId, Domain[]>(domains.map((domain) => [domain.id, []]));
  const below = new Set<DomainId>();
  for (const [parent, child] of links) {
    if (!byId.has(child)) continue;
    kids.get(parent)?.push(byId.get(child)!);
    below.add(child);
  }
  for (const list of kids.values()) list.sort(byName);
  const own = new Map<DomainId, Session[]>(domains.map((domain) => [domain.id, []]));
  for (const session of sessions) for (const id of session.domains) own.get(id)?.push(session);
  for (const list of own.values()) list.sort((a, b) => b.updated - a.updated);
  return { roots: domains.filter((domain) => !below.has(domain.id)).sort(byName), kids, own };
}
