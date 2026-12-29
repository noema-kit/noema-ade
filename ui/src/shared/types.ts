// What the core answers, as the page reads it. Each type mirrors the Rust
// type of the same name in `crates/noema-ade-core`, as JSON spells it;
// `Domain` and `Session` are the core's `DomainView` and `SessionView`.

export type Agent = "claude" | "codex" | "antigravity" | "acp";

/** An agent named in Settings, run by a command that speaks ACP. */
export interface Named {
  name: string;
  command: string;
}
/** How an agent has a server: on, or installed and turned off in its own settings. */
/** A skill agents have on this Mac: its `SKILL.md` where it is kept, the agents whose own folders have it, and those it comes with, each with what brings it. */
export interface Skill {
  name: string;
  description: string;
  file: string;
  agents: Agent[];
  comes: Partial<Record<Agent, string>>;
}
/** An MCP server installed for agents on this Mac: its command or its address, and how each agent that has it does. */
export interface Server {
  name: string;
  runs: string;
  /** For each agent that has it: whether its own settings turn it off, and the keys of what it keeps for it that a removal loses. */
  agents: Partial<Record<Agent, { off: boolean; own: string[] }>>;
}
export type DomainId = number;
export type PaneId = number;

/** Names a session: the agent it runs in, and the ID that agent gave it. */
export interface SessionKey {
  agent: Agent;
  id: string;
}

export interface Domain {
  id: DomainId;
  name: string;
  x: number;
  y: number;
  /** Its own sessions and those of its subdomains, each once. */
  sessions: SessionKey[];
  /** When one of them last changed, in Unix seconds. */
  updated: number | null;
}

export interface Session extends SessionKey {
  title: string;
  folder: string | null;
  updated: number;
  /** The host it runs on, over SSH, where its folder then is. Left out on this machine. */
  host?: string;
  /** The agent named in Settings that runs it, for one that speaks ACP. */
  acp?: string;
  domains: DomainId[];
  /** The routine whose runs go on in it, by name, if one's do. */
  routine?: string;
}

/** A session assigned to domains that its agent no longer lists. */
export interface MissingSession extends SessionKey {
  domains: DomainId[];
}

/** A pane kept for the next run: a session, or a shell in a folder, with its keeper, which may still run it. */
export type OpenPane = ({ kind: "session"; session: SessionKey; chat?: boolean; driven?: boolean; draft?: string; shell?: boolean } | { kind: "shell"; folder: string; name: string | null; host?: string | null; background?: boolean; server?: boolean }) & { keeper?: string | null; side?: SideTabs | null };
/** The tabs of a pane's own side panel, and the place of the one in front. */
export type SideTabs = { tabs: ({ kind: "file"; path: string; mode: "file" | "preview" | "live" | "diff" } | { kind: "changes" } | { kind: "page"; url: string | null })[]; front: number };
export type Direction = "row" | "column";
/**
 * How kept panes tile: a group of tabs, each a pane by its place in `open`,
 * with the one in front; a pane alone, as ADE kept it before it had tabs;
 * or a split of parts.
 */
export type Layout = number | { tabs: number[]; front: number } | { dir: Direction; items: Layout[]; sizes: number[] };

export interface OpenPanes {
  open: OpenPane[];
  layout: Layout | null;
}

export type Mode = "system" | "light" | "dark";

export interface Appearance {
  theme: string;
  mode: Mode;
  interface_font: string | null;
  terminal_font: string | null;
  terminal_size: number;
  line_height: number;
}

/** The keys the person moved, by action. */
export type Shortcuts = Record<string, string>;

export interface Profile {
  name: string | null;
  avatar: string | null;
}

/** The answer to every "map" request. */
export interface Snapshot {
  domains: Domain[];
  links: [parent: DomainId, child: DomainId][];
  sessions: Session[];
  missing: MissingSession[];
  last_folder: string | null;
  last_agent: Agent;
  /** New sessions whose agent has since chosen their ID: the ID given, then the one chosen. */
  replaced: [SessionKey, SessionKey][];
  /** New sessions their agent has not stored yet. */
  waiting: SessionKey[];
  panes: OpenPanes;
  appearance: Appearance;
  shortcuts: Shortcuts;
  profile: Profile;
  hosts: Host[];
  /** The agents named in Settings. */
  agents: Named[];
  /** The routines, by name. */
  routines: Routine[];
}

/** A prompt ADE gives an agent on a schedule; each run is a new session in its domain. */
export interface Routine {
  /** 0 for one not yet saved. */
  id: number;
  name: string;
  agent: Agent;
  /** For an agent named in Settings, its name. */
  acp?: string | null;
  domain: DomainId;
  folder: string;
  prompt: string;
  /** Five fields of cron in local time, or empty to run only when asked. */
  schedule: string;
  paused: boolean;
  /** Its schedule in a few words. */
  said?: string;
  /** When it next runs on its schedule, in Unix seconds. */
  next?: number | null;
  /** Its latest runs, the latest first. */
  runs?: Run[];
}

export type Outcome = "running" | "asks" | "done" | "failed" | "skipped" | "left";

/** One run of a routine, or a time it was due and did not run. Times are Unix seconds. */
export interface Run {
  id: number;
  due: number;
  started: number;
  ended?: number;
  session?: SessionKey;
  /** The keeper that runs its agent, while that runs or waits. */
  keeper?: string;
  outcome: Outcome;
  /** Why it was skipped or failed, or the start of the agent's last reply. */
  note?: string;
}

/** A machine reached over SSH: one the person's `ssh` config names, or one added in ADE. */
export interface Host {
  name: string;
  /** What `ssh` is given: the config's alias, or `user@machine`. */
  address: string;
  port?: number | null;
  /** The folder shells and new sessions start in there. */
  folder?: string | null;
  /** Whether the `ssh` config names it, so ADE keeps only its folder. */
  config: boolean;
  /** Its user, machine and port as far as known. */
  detail: string;
  /** Whether ADE keeps a password for it, in the Keychain. The password itself never comes here. */
  password?: boolean;
  /** Whether the person took it out of the lists. */
  hidden?: boolean;
}

/** Whether a host answered, and how. */
export interface Probe {
  reached: boolean;
  millis: number;
  system: string | null;
  error: string | null;
}

/** The answer to a "hosts" request, holding what its command gives. */
export interface HostsReply {
  connected?: string[];
  probe?: Probe;
}

/** The answer to a "pane" request, holding what its command gives. */
export interface PaneReply {
  events?: ChatEvent[]; // What a chat pane's agent told, where a terminal's gives `data`.
  pane?: PaneId;
  keeper?: string; // The name the pane's keeper is found again by.
  elsewhere?: boolean; // Another ADE holds the pane's keeper, so none opened here.
  strays?: { keeper: string; folder: string }[]; // Shells whose keepers run with no pane kept for them.
  agent?: Agent; // The agent a shell runs, as typed there.
  light?: boolean; // Whether that agent draws for a light terminal, by its own settings.
  session?: SessionKey;
  data?: string;
  exited?: boolean;
  renewed?: boolean; // The chat's agent ended at rest because a newer build of it was installed.
  paths?: (string | null)[];
  ports?: number[]; // The ports a pane serves, lowest first.
  folder?: string;
  prompt?: boolean; // Whether a shell waits at its prompt in the folder asked about.
  note?: string; // Something to tell the person about the pane that opened.
}

/** Where a searched phrase was said in a session. */
export interface Hit extends SessionKey {
  count: number;
  before: string;
  found: string;
  after: string;
}

export interface Tokens {
  input: number;
  cached: number;
  written: number;
  output: number;
  replies: number;
}

export interface DayUse extends Tokens {
  day: string;
  agent: Agent;
  model: string;
}

export interface SessionUse extends SessionKey, Tokens {
  day: string;
}

export interface Report {
  days: DayUse[];
  sessions: SessionUse[];
}

export interface Limit {
  name: string;
  used: number;
  resets: number | null;
}

export interface Plan {
  agent: Agent;
  limits: Limit[];
  checked: number | null;
}

export interface Font {
  family: string;
  mono: boolean;
  icons: boolean;
}

export interface Process {
  pid: number;
  parent: number;
  name: string;
  user: string;
  cpu: number;
  memory: number;
  partial: boolean;
  pane: PaneId | null;
}

export interface PaneLoad {
  pane: PaneId;
  cpu: number;
  memory: number;
  processes: number;
}

/** One reading of the machine. */
export interface Sample {
  host: { name: string; system: string; cpu: string; uptime: number };
  cpu: { usage: number; cores: number[]; load: [number, number, number] };
  memory: { total: number; used: number; swap_total: number; swap_used: number };
  gpus: { name: string; usage: number }[];
  disk: { read: number; written: number; volumes: { name: string; mount: string; total: number; available: number }[] };
  network: { received: number; sent: number; total_received: number; total_sent: number };
  processes: Process[];
  panes: PaneLoad[];
}

/** When a file last changed, to the millisecond, and its length. */
export interface Stamp {
  modified: number;
  size: number;
}

/** A folder's entries, folders first. */
export interface Listing {
  folder: string;
  entries: { name: string; dir: boolean; ignored: boolean }[];
  more: number; // Entries left out of a long folder.
  missing: boolean;
}

/** A file as it opens: its text, or what it is shown as and the address it is loaded by, both for a drawing kept as text, or neither when it is too large or not text. */
export interface OpenedFile {
  path: string;
  text?: string;
  shows?: "picture" | "audio" | "video" | "pdf";
  address?: string;
  stamp: Stamp | null;
  binary: boolean;
  large: boolean;
  writable: boolean;
}

export type ChangeKind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";

/** What changes are compared against: the last commit, the index, or where the branch left the default one. */
export type Base = "uncommitted" | "staged" | "unstaged" | "branch" | "commit";

/** A commit of a repository, as History lists it. */
export interface Commit {
  id: string;
  short: string;
  subject: string;
  author: string;
  time: number; // When it was made, in seconds.
  /** The branches and tags that name it, as `main` and `origin/main`. */
  refs: string[];
}

/** A repository, or a worktree of one, to compare in. */
export interface Repo {
  root: string;
  name: string; // Its remote's name, else its folder's.
  branch: string | null;
  worktree: boolean;
}

/** A place a search found its text, from the folder searched. */
export interface Match {
  path: string;
  line: number;
  text: string;
}

/** A file changed since the last commit, from the repository's top folder. */
export interface Change {
  path: string;
  from?: string;
  kind: ChangeKind;
  added: number | null;
  removed: number | null;
  stamp: Stamp | null; // When the file in the work tree last changed.
}

/** The uncommitted changes of a repository, and the files a session wrote in it. */
export interface Changes {
  root: string | null;
  name: string | null; // What the repository is called: its remote's name, else its folder's.
  branch: string | null;
  base: Base;
  against?: string; // For a branch's changes, the branch compared against.
  files: Change[];
  more: number;
  written?: string[];
}

/** A repository as Source Control shows it: its branch, and what is staged, what is not and what is unmerged. */
export interface Status {
  root: string | null;
  name: string | null;
  branch: string | null; // None when detached.
  upstream: string | null;
  ahead: number;
  behind: number;
  staged: Change[];
  unstaged: Change[];
  conflicted: Change[];
  more: number;
}

/** A branch to switch to; a remote's names the local branch it would make. */
export interface Branch {
  name: string;
  local?: string;
  remote: boolean;
  current: boolean;
  worktree?: string; // Where it is checked out, if in another worktree.
}

/** A place in a note: the note, from the folder, its line, and the line around what was found, from `from` to `to`. */
export interface Mention {
  path: string;
  line: number;
  text: string;
  from: number;
  to: number;
}

/** A link a note makes, with the file it leads to, or null where none is. */
export interface Outgoing {
  target: string;
  path: string | null;
  heading?: string;
  line: number;
  count: number;
  embed: boolean;
}

/** A note's links both ways, as Obsidian shows them. */
export interface NoteLinks {
  outgoing: Outgoing[];
  backlinks: Mention[];
}

export interface FilesReply {
  folders?: Listing[];
  file?: OpenedFile;
  stamps?: (Stamp | null)[];
  conflict?: boolean;
  changes?: Changes;
  diff?: { before: string | null; binary: boolean; file: OpenedFile | null };
  repos?: Repo[];
  status?: Status;
  branches?: Branch[];
  commits?: Commit[];
  links?: NoteLinks;
  /** Where a new worktree or a copy was made, or where in the Trash a file went, if the system tells. */
  place?: string;
  names?: string[];
  matches?: Match[];
  more?: number;
  /** The folder or file chosen in the system's panel, unless the person cancelled. */
  chosen?: string;
  /** Each path asked about as the system names it, with `~` and links followed. */
  paths?: string[];
}

/** A stretch of an edit: where it starts before and after, and its lines, each led by a space, `-` or `+`. */
export interface Hunk {
  old: number;
  new: number;
  lines: string[];
}

/** A tool the agent called, and what came of it. */
export interface ChatStep {
  tool: string; // The agent's own name for it.
  does: "read" | "edit" | "run" | "search" | "fetch" | "agent" | "other";
  title: string;
  state: ChatState;
  took: number | null; // Milliseconds.
  input: string;
  output: string;
  cut?: boolean; // Whether `output` was cut.
  path: string | null;
  line: number | null;
  hunks?: Hunk[];
  agent?: string; // The sub-agent it handed work to, where that keeps a record of its own.
  asked?: { question: string; answer: string[] }[]; // The questions it put to the person, each answered once known.
  pictures?: number; // How many pictures it answered with, such as a screenshot.
}

export type ChatState = "pending" | "running" | "done" | "failed";

/** One row of a chat, as the core's `chat` tells it. `at` is in milliseconds since 1970. */
export type ChatItem = { id: string; within?: string; at?: number } & (
  | { row: "said"; by: "you" | "agent"; text: string; pictures?: number }
  | { row: "thought"; text: string; took: number | null }
  | ({ row: "step" } & ChatStep)
  | { row: "note"; note: "compacted" | "stopped" | "failed" | "elsewhere" | "restored"; text?: string }
  | { row: "tasks"; tasks: { text: string; state: ChatState }[] }
  | { row: "limit"; text: string; resets: number | null } // `resets` is in milliseconds since 1970.
);

/** Something the agent waits for the person to answer: leave to use a tool, questions with choices, or a plan to approve. */
export type ChatAsk = { id: string; step: string | null } & (
  | { ask: "allow"; tool: string; what: string; always: string | null }
  | { ask: "question"; questions: ChatQuestion[] }
  | { ask: "plan"; plan: string }
);

/** One of the agent's questions: its choices, whether several may be taken, and whether the person may answer in words of their own. */
export interface ChatQuestion {
  text: string;
  choices: { label: string; detail: string }[];
  many: boolean;
  other: boolean;
}

/** What the person answers an ask: yes, yes from now on, no with a reason, or what was chosen for each question. */
export type ChatAnswer = { answer: "allow" | "always" } | { answer: "deny"; note: string } | { answer: "choices"; choices: string[][] };

/** What a chat shows next. A record tells rows; the others come from an agent as it works. */
export type ChatEvent = ({ event: "item" } & ChatItem) | { event: "more"; id: string; text: string } | ({ event: "ask" } & ChatAsk) | { event: "settled"; id: string } | { event: "turn"; failed: boolean } | ({ event: "facts" } & ChatFacts);

/** A picture in a message: its media type and its bytes in base64. */
export interface Picture {
  kind: string;
  data: string;
}

/** Something of an agent a person may change, such as its model, with the value in use once the agent says. */
export interface ChatSetting {
  name: string;
  label: string;
  now: string | null;
  choices: { value: string; label: string; detail: string }[];
}

/** A command of the agent's own, typed after a `/`, with what it takes after its name. */
export interface ChatCommand {
  name: string;
  hint: string;
  detail: string;
}

/** What an agent that runs says of itself, as far as that is new. */
export interface ChatFacts {
  settings?: ChatSetting[];
  commands?: ChatCommand[];
  context?: ChatFill;
  jobs?: ChatJob[]; // What it runs in the background, every one told.
}

/** How full an agent's context is, in tokens, and where the agent tells, what takes it and what it loaded. */
export interface ChatFill {
  used: number;
  window: number;
  parts?: { name: string; tokens: number }[]; // By the agent's own names.
  loaded?: Loaded[];
}

/** Something an agent loaded into its context: a memory file, a skill, a server's tools or an agent. */
export interface Loaded {
  kind: "memory" | "skill" | "server" | "agent";
  name: string;
  path?: string; // The file it was read from.
  tokens?: number; // Where the agent tells them.
}

/** Work an agent runs in the background, which the person may stop. */
export interface ChatJob {
  id: string;
  title: string;
  does: ChatStep["does"];
}

/** The answer to a "chat" request: what a stretch of a record tells, and where the stretch lies in it, in bytes. */
export interface ChatReply {
  events: ChatEvent[];
  from: number;
  turn: number;
  to: number;
  /** The picture that was asked for, where one was. */
  picture?: Picture;
}

/** A file or folder another program asked the window to show. */
export interface Target {
  path: string;
  line: number | null;
  column: number | null;
}
