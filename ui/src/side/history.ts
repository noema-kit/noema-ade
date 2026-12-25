// History, the last group of the Changes list as the graph is of VS Code's
// Source Control: the commits of the branch checked out in the folder in
// front, the latest first, each with what names it. A commit opens as what it
// changed, in the tab of changes.

import { el } from "../shared/dom";
import type { Commit } from "../shared/types";
import { files, note, type Panel, rootOf, shared } from "./panel";

const state = {
  root: "", // The folder the commits were read for.
  commits: null as Commit[] | null,
  more: false, // Whether older commits were left out.
  asked: 0, // Counts the looks asked for, so only the latest is drawn.
};

/** Reads the commits of the folder of `panel` again, and answers whether they changed. A look that fails leaves them as they are. */
export async function refreshHistory(panel: Panel) {
  const root = rootOf(panel);
  const turn = ++state.asked;
  const reply = !root || panel.context?.quiet ? {} : await files("log", { folder: root }).catch(() => null);
  if (!reply || turn !== state.asked || rootOf(panel) !== root) return false;
  const commits = reply.commits ?? null;
  const changed = root !== state.root || JSON.stringify(commits) !== JSON.stringify(state.commits);
  Object.assign(state, { root, commits, more: Boolean(reply.more) });
  return changed;
}

/**
 * A row for each commit read for the folder of `panel`, drawn as a graph: a
 * knot on a line, a ring on the one checked out, and those `upstream` does
 * not have yet marked. None while another folder's are held, or before a
 * first commit.
 */
export function historyRows(panel: Panel, upstream: string | null) {
  const { commits } = state;
  if (rootOf(panel) !== state.root || !commits) return [];
  // The commits above the one the upstream names are still to push.
  const pushed = upstream ? commits.findIndex((commit) => commit.refs.includes(upstream)) : -1;
  return [
    ...commits.map((commit, at) => {
      const refs = commit.refs.map((ref) => el("span", { className: `ref${ref.includes("/") ? " remote" : ""}`, textContent: ref }));
      const marks = [at === 0 && "head", at < pushed && "ahead", at === commits.length - 1 && !state.more && "root"].filter(Boolean).join(" ");
      const row = el("li", { className: `side-row commit ${marks}`, title: `${commit.short} · ${commit.author}${at < pushed ? " · not pushed" : ""}\n${commit.subject}`, tabIndex: -1 },
        el("i", { className: "knot" }),
        el("span", { className: "name", textContent: commit.subject }),
        ...refs,
        el("span", { className: "when", textContent: shared.lent.ago(commit.time) }),
      );
      row.addEventListener("click", () => shared.compare(commit));
      return row;
    }),
    ...(state.more ? [note("Older not shown")] : []),
  ];
}
