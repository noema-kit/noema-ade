// The Changes list, as VS Code's Source Control: a message to commit with,
// what is unmerged, staged and not, each file with its group's actions, and
// the branch's commits (`history.ts`).
// The branch stands on the head the lists about a folder share, with how far
// it is from its upstream: it switches branch, makes one or makes a
// worktree, and a branch checked out in another worktree opens that worktree
// as the folder shown. Every action is one Git command, and the list reads
// the repository again after it.

import { $, el, keep, kept } from "../shared/dom";
import { fileIcon } from "../shared/file-icons";
import { menu, menuField, menuHeading, menuItem, menuRule } from "../shared/menu";
import { nameOf, parentOf, shortPath } from "../shared/path";
import type { Branch, Change, Status } from "../shared/types";
import { showFile } from "./file";
import { historyRows } from "./history";
import { empty, fileMenu, files, groupHead, icon, letter, type Panel, rootOf, rowTool, shared } from "./panel";

/** A group of changes, and the actions on each of its files and on all of them. */
interface Group {
  name: "conflicted" | "staged" | "unstaged";
  title: string;
  acts: Act[];
}
type Act = "discard" | "stage" | "unstage";

const GROUPS: Group[] = [
  { name: "conflicted", title: "Merge Changes", acts: ["stage"] },
  { name: "staged", title: "Staged Changes", acts: ["unstage"] },
  { name: "unstaged", title: "Changes", acts: ["discard", "stage"] },
];
// Each action's icon, what a file's button says, and what a group's says.
const ACTS: Record<Act, [string, string, string]> = {
  discard: ["discard", "Discard changes", "Discard all changes"],
  stage: ["add", "Stage changes", "Stage all changes"],
  unstage: ["minus", "Unstage changes", "Unstage all changes"],
};

const state = {
  root: "", // The folder the status was read for.
  reading: "", // The folder a status is being read for.
  status: null as Status | null,
  asked: 0, // Counts the looks asked for, so only the latest is drawn.
  busy: false, // Whether an action runs, which the tab waits on.
  folded: new Set<string>(JSON.parse(kept("source-groups") ?? "[]")), // Groups folded away.
};
/** The message typed for each repository, kept until it commits. */
const messages = new Map<string, string>();

const top = () => state.status?.root ?? null;
const full = (change: Change) => `${top()}/${change.path}`;

/** How many files changed in the repository shown, for the tab's count. */
export const changedCount = () => (state.status ? state.status.staged.length + state.status.unstaged.length + state.status.conflicted.length : 0);

/** Reads the repository of the folder shown again, and draws it if it changed. */
export async function refreshSource(panel: Panel) {
  const root = rootOf(panel);
  if (!root || panel.context?.quiet) {
    Object.assign(state, { root, status: null });
    return drawSource(panel);
  }
  const turn = ++state.asked;
  state.reading = root;
  const status = await files("status", { folder: root }).then((reply) => reply.status ?? null, () => null);
  if (turn !== state.asked || rootOf(panel) !== root) return;
  state.reading = "";
  const changed = JSON.stringify(status) !== JSON.stringify(state.status) || state.root !== root;
  Object.assign(state, { root, status });
  if (changed) drawSource(panel);
}

/** Runs `act` in the repository shown, says what went wrong if it did, and reads the repository again. */
async function run(panel: Panel, act: object, done?: (place?: string) => unknown) {
  const root = top();
  if (!root || state.busy) return;
  state.busy = true;
  $("folder-source").classList.add("busy");
  try {
    const reply = await files("git", { folder: root, act });
    await done?.(reply.place);
  } catch (error) {
    shared.lent.toast((error as Error).message);
  } finally {
    state.busy = false;
    $("folder-source").classList.remove("busy");
    await refreshSource(panel);
    shared.refresh();
  }
}

/** Does `act` on `changes`; discarding asks first, as the changes are lost. */
function act(panel: Panel, what: Act, anchor: HTMLElement, changes: Change[]) {
  const paths = changes.map((change) => change.path);
  if (what !== "discard") return run(panel, { act: what, paths });
  const named = changes.length === 1 ? nameOf(changes[0].path) : `${changes.length} files`;
  const lost = changes.some((change) => change.kind === "untracked") ? " Files Git does not track are deleted." : "";
  menu(anchor, [menuHeading(`Discard the changes in ${named}?${lost}`), menuItem("Discard", () => run(panel, { act: "discard", paths })), menuItem("Cancel", () => {})]);
}

/** The head's branch: its name, and how far it is ahead of and behind its upstream. */
function drawBranch(status: Status | null) {
  const button = $("source-branch");
  button.hidden = !status?.root;
  if (!status?.root) return;
  const apart = [status.ahead ? `↑${status.ahead}` : "", status.behind ? `↓${status.behind}` : ""].filter(Boolean).join(" ");
  button.replaceChildren(icon("branch"), el("span", { className: "name", textContent: status.branch ?? "detached" }), apart ? el("span", { className: "apart", textContent: apart }) : "");
  button.title = [status.branch ? `On ${status.branch}` : "Detached", status.upstream ? `tracking ${status.upstream}` : ""].filter(Boolean).join(", ");
}

/** Offers a new branch, a new worktree, and the branches to switch to. */
async function branchMenu(panel: Panel) {
  const root = top();
  if (!root) return;
  const branches: Branch[] = (await files("branches", { folder: root }).catch(() => null))?.branches ?? [];
  const local = branches.filter((branch) => !branch.remote);
  const remote = branches.filter((branch) => branch.remote && !local.some((other) => other.name === branch.local));
  // Git checks a branch out in one worktree at a time, so one checked out elsewhere opens there.
  const pick = (branch: Branch) => () => (branch.worktree ? shared.inFolders(branch.worktree) : run(panel, { act: "switch", branch: branch.local ?? branch.name }));
  const item = (branch: Branch) => menuItem(branch.name, pick(branch), { on: branch.current, hint: branch.worktree ? nameOf(branch.worktree) : undefined, title: branch.worktree ? `Open its worktree, ${shortPath(branch.worktree)}` : "", mark: branch.worktree ? icon("folder") : undefined });
  const field = (placeholder: string, worktree: boolean) =>
    menuField(placeholder, (name) => {
      const exists = branches.some((branch) => branch.name === name || branch.local === name);
      if (!worktree) return run(panel, { act: "switch", branch: name, create: !exists });
      run(panel, { act: "worktree", branch: name, create: !exists, start: exists ? null : "HEAD" }, (place) => place && shared.inFolders(place));
    });
  menu($("source-branch"), [
    menuHeading("New branch from here"),
    field("Name, then ⏎", false),
    menuHeading("New worktree"),
    field("Branch, new or existing, then ⏎", true),
    menuRule(),
    ...local.map(item),
    remote.length ? menuHeading("Remote") : null,
    ...remote.map(item),
  ]);
  document.querySelector<HTMLInputElement>(".side-menu .menu-field")?.focus();
}

/** A file's row in its group: its sign, name and folder, the group's actions on hover, and its letter. */
function row(panel: Panel, group: Group, change: Change) {
  const tools = el("span", { className: "row-tools" });
  if (change.kind !== "deleted") tools.append(rowTool("file", "Open the file", () => showFile(panel, full(change))));
  for (const what of group.acts) tools.append(rowTool(ACTS[what][0], ACTS[what][1], (anchor) => act(panel, what, anchor, [change])));
  const made = el("li", { className: "side-row", title: change.from ? `${change.from} → ${change.path}` : change.path, tabIndex: -1 },
    fileIcon(change.path),
    el("span", { className: "name", textContent: nameOf(change.path) }),
    el("span", { className: "folder", textContent: change.path.includes("/") ? parentOf(change.path) : "" }),
    tools,
    letter(change.kind),
  );
  made.dataset.kind = change.kind;
  made.addEventListener("click", () => showFile(panel, full(change), { mode: change.kind === "deleted" || change.kind === "untracked" ? undefined : "diff" }));
  made.addEventListener("contextmenu", (event) => fileMenu(made, full(change), event, top() ?? undefined, change.kind === "deleted" ? undefined : () => showFile(panel, full(change))));
  return made;
}

/** The box for the commit's message, which stays while the tab is drawn again, and its button. */
const commit = {
  field: el("textarea", { className: "commit-message", rows: 1 }),
  button: el("button", { type: "button", className: "commit" }),
  box: null as unknown as HTMLElement,
  panel: null as Panel | null,
};
commit.box = el("div", { className: "commit-box" }, commit.field, commit.button);

/** Whether a commit takes everything, as nothing is staged. */
const takesAll = (status: Status) => !status.staged.length;

/** Fits the box to the message, and the button to what it would commit. */
function drawCommit(status: Status) {
  const { field, button } = commit;
  if (field.dataset.root !== status.root) {
    field.dataset.root = status.root!;
    field.value = messages.get(status.root!) ?? "";
  }
  field.placeholder = "Message";
  const all = takesAll(status);
  button.textContent = all ? "Commit All" : "Commit";
  button.title = all ? "Stage every change and commit it" : "Commit what is staged";
  button.disabled = !field.value.trim() || (all && !status.unstaged.length);
  field.style.height = "auto";
  field.style.height = `${Math.min(140, field.scrollHeight + 2)}px`;
}

function sendCommit() {
  const { status } = state;
  const root = status?.root;
  if (!status || !root || !commit.panel || commit.button.disabled) return;
  run(commit.panel, { act: "commit", message: commit.field.value, all: takesAll(status) }, () => {
    messages.delete(root);
    commit.field.value = "";
  });
}

/** Folds the group `name` away, or unfolds it, and keeps the choice. */
function fold(name: string, panel: Panel) {
  if (!state.folded.delete(name)) state.folded.add(name);
  keep("source-groups", JSON.stringify([...state.folded]));
  drawSource(panel);
}

/** Draws the tab for the folder's panel, keeping the message's field while it is typed in. */
export function drawSource(panel: Panel) {
  const body = $("folder-source");
  const { status } = state;
  // Another folder shown is read before it is drawn.
  if (state.root !== rootOf(panel)) {
    if (state.reading !== rootOf(panel)) refreshSource(panel);
    return;
  }
  drawBranch(status);
  // The rows wait until the list is in front.
  if (body.offsetParent === null) return;
  if (!status?.root) {
    const quiet = panel.context?.quiet;
    const said = quiet ? empty("Opened from another app") : empty("Not in Git");
    if (quiet) said.append(el("button", { type: "button", className: "primary", textContent: "Compare with Git", onclick: () => shared.trust(panel) }));
    return body.replaceChildren(el("ul", { className: "side-list" }, said));
  }
  commit.panel = panel;
  drawCommit(status);
  const lists = GROUPS.flatMap((group) => {
    const changes = status[group.name];
    // Changes always shows, so a clean work tree says so; the others only with something in them.
    if (!changes.length && group.name !== "unstaged") return [];
    const shut = state.folded.has(group.name);
    const tools = changes.length ? group.acts.map((what) => rowTool(ACTS[what][0], ACTS[what][2], (anchor) => act(panel, what, anchor, changes))) : [];
    const list = el("ul", { className: "side-list", hidden: shut }, ...changes.map((change) => row(panel, group, change)));
    if (!changes.length) list.append(el("li", { className: "side-note", textContent: "Nothing to commit." }));
    return [groupHead(group.title, changes.length, shut, () => fold(group.name, panel), ...tools), list];
  });
  if (status.more) lists.push(el("p", { className: "side-note", textContent: `${status.more} more not shown` }));
  const commits = historyRows(panel, status.upstream);
  if (commits.length) {
    const shut = state.folded.has("history");
    lists.push(groupHead("History", null, shut, () => fold("history", panel)), el("ul", { className: "side-list", hidden: shut }, ...commits));
  }
  // The box is moved, not made again, so a message being typed keeps the keys.
  for (const node of [...body.children]) if (node !== commit.box) node.remove();
  if (commit.box.parentElement !== body) body.prepend(commit.box);
  commit.box.after(...lists);
}

/** Sets the branch's button and the commit box up. */
export function setupSource(panel: () => Panel) {
  $("source-branch").addEventListener("click", () => branchMenu(panel()));
  commit.field.setAttribute("aria-label", "Commit message");
  commit.field.addEventListener("input", () => {
    messages.set(commit.field.dataset.root ?? "", commit.field.value);
    if (state.status) drawCommit(state.status);
  });
  commit.field.addEventListener("keydown", (event) => event.key === "Enter" && (event.metaKey || event.ctrlKey) && (event.preventDefault(), sendCommit()));
  commit.button.addEventListener("click", sendCommit);
}
