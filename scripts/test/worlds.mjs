// The made-up worlds ADE's tests run in. Each writes everything ADE reads
// under one folder and answers the settings that point ADE there, so nothing
// of yours is read or changed.

import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { shelf } from "./shelf.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const lines = (records) => records.map((record) => `${JSON.stringify(record)}\n`).join("");

/**
 * The world the suites drive: three Claude Code sessions, one Codex session
 * and one Antigravity conversation, each agent with a reply's tokens and its
 * plan's limits, a small folder tree, a small Git repository, a host in an
 * `ssh` config, a memory file of Claude Code's, an MCP server in each agent's
 * settings, skills of the agents' own and that come with them, a file of each
 * kind that opens in no editor, and `scripts/stand-ins` for the agents, `ssh`,
 * the Keychain, the program that opens links, the system's panel and the Trash.
 */
export function small(work) {
  const write = (path, text) => {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    appendFileSync(join(work, path), text);
  };
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const repo = join(work, "repo");
  cpSync(join(here, "../stand-ins"), work, { recursive: true });
  // The chat stand-in that knows no models, for an `agy` too old to take a message.
  write("chat/modelless", "");

  // Claude Code: Alpha, Beta and Gamma, with 8% of the session used, as its last answer to `/usage` said.
  const [alpha, beta, gamma] = [1, 2, 3].map((number) => `0000000${number}-0000-4000-8000-000000000000`);
  const claude = (id, records) => write(`claude/projects/fixture/${id}.jsonl`, lines(records));
  for (const [id, aiTitle] of [[alpha, "Alpha"], [beta, "Beta"], [gamma, "Gamma"]]) claude(id, [{ type: "ai-title", aiTitle, cwd: work }]);
  // A skill of Claude Code's own, for Settings to list and install.
  write("claude/skills/review/SKILL.md", "---\nname: review\ndescription: Review a change before it lands.\n---\n\n# Review\n");
  // A skill that comes with Claude Code, from a plugin its settings turn on, and one kept in a folder no agent reads.
  write("claude/plugins/cache/rusty/skills/borrow/SKILL.md", "---\nname: borrow\ndescription: Explain a borrow error.\n---\n");
  write("claude/plugins/installed_plugins.json", JSON.stringify({ version: 2, plugins: { "rusty@market": [{ scope: "user", installPath: join(work, "claude/plugins/cache/rusty") }] } }));
  write("claude/settings.json", JSON.stringify({ enabledPlugins: { "rusty@market": true } }));
  write("kept/notes/SKILL.md", "---\nname: notes\ndescription: Take notes.\n---\n\n# Notes\n");
  write("claude/CLAUDE.md", "# Memory\n\nKeep answers short.\n");
  // A server of Claude Code's, started with a key that Settings must not show.
  const notes = { type: "stdio", command: "npx", args: ["-y", "notes-mcp"], env: { KEY: "secret" } };
  write("claude/.claude.json", lines([{ mcpServers: { notes }, cachedUsageUtilization: { fetchedAtMs: Date.now(), utilization: { limits: [{ kind: "session", percent: 8, resets_at: "2100-01-01T00:00:00Z" }] } } }]));

  // A repository for the side panel: a committed note changed since, a file
  // of Markdown as people and agents write it, and a new file.
  const git = (...command) => execFileSync("git", ["-C", repo, "-c", "user.name=ADE", "-c", "user.email=ade@example.com", "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", ...command]);
  mkdirSync(repo);
  git("init", "-q", "-b", "main");
  write("repo/notes.md", "One\nTwo\nThree\n");
  write("repo/README.md", `${readFileSync(join(here, "preview-sample.md"), "utf8")}\nAs Antigravity links a file, [by its URL](file://${repo}/new.md).\n`);
  git("add", "notes.md", "README.md");
  git("commit", "-q", "-m", "First");
  writeFileSync(join(repo, "notes.md"), "One\nTwo, changed\nThree\n");
  write("repo/new.md", "New\n");
  shelf(join(work, "shelf"));

  // Alpha: a reply that took 1,000 tokens, the note its agent edited, and a
  // turn that reads as a chat: a wide picture and a tall one came with what was
  // typed, and the agent thought, read the note, changed it and ran a command,
  // then answered.
  const picture = (data) => ({ type: "image", source: { type: "base64", media_type: "image/png", data } });
  const said = (uuid, second, id, content, more = {}) => ({ type: "assistant", uuid, timestamp: `2026-11-27T10:00:${second}Z`, ...more, message: { id: `msg_${id}`, content } });
  const result = (uuid, second, id, content, more = {}) => ({ type: "user", uuid, timestamp: `2026-11-27T10:00:${second}Z`, ...more, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] } });
  const use = (id, name, input) => [{ type: "tool_use", id, name, input }];
  claude(alpha, [
    { type: "assistant", sessionId: alpha, timestamp: now, message: { id: "msg_1", model: "claude-opus-5-5", stop_reason: "end_turn", usage: { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 50, output_tokens: 50 } } },
    { type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: `${repo}/notes.md` } }] } },
    { type: "user", uuid: "c1", timestamp: "2026-11-27T10:00:00Z", message: { role: "user", content: [{ type: "text", text: "Change the second line of the note." }, picture("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR42mOo6FkARwzIHACpeg0hA+xT9gAAAABJRU5ErkJggg=="), picture("iVBORw0KGgoAAAANSUhEUgAAAAIAAAAECAIAAAArjXluAAAAEElEQVR42mNY0FMBRAzYKAC5HA0h28F8mAAAAABJRU5ErkJggg==")] } },
    said("c2", "01", "c", [{ type: "thinking", thinking: "The note has three lines." }], { thinkingDurationMs: 2000 }),
    said("c3", "03", "c", use("toolu_read", "Read", { file_path: `${repo}/notes.md` })),
    result("c4", "04", "toolu_read", "1\tOne\n2\tTwo\n3\tThree"),
    said("c5", "05", "d", use("toolu_edit", "Edit", { file_path: `${repo}/notes.md`, old_string: "Two", new_string: "Two, changed" })),
    result("c6", "06", "toolu_edit", "Updated.", { toolUseResult: { structuredPatch: [{ oldStart: 2, oldLines: 1, newStart: 2, newLines: 1, lines: ["-Two", "+Two, changed"] }] } }),
    said("c7", "07", "e", use("toolu_run", "Bash", { command: "cat notes.md", description: "Show the note" })),
    result("c8", "09", "toolu_run", "One\nTwo, changed\nThree"),
    said("c9", "10", "f", [{ type: "text", text: "The second line now says **Two, changed**." }]),
  ]);

  // Beta: what was said in it, which a search reads.
  claude(beta, [
    { type: "user", message: { role: "user", content: "Why does the journal replay twice?" } },
    { type: "assistant", message: { content: [{ type: "text", text: "It is replayed once per mount." }] } },
  ]);

  // Gamma: a long conversation whose middle reply draws a diagram, after
  // more of the record than a chat first reads, which shows nothing.
  const diagram = "The parts:\n\n```mermaid\nflowchart LR\n  Client --> Master\n  Client --> DataNode\n  DataNode --> Replica\n```\n\n";
  claude(gamma, [
    { type: "file-history-snapshot", snapshot: { pad: "x".repeat(1200000) } },
    ...Array.from({ length: 24 }, (_, at) => at + 1).flatMap((turn) => [
      { type: "user", uuid: `g${turn}u`, message: { role: "user", content: `Question ${turn}` } },
      { type: "assistant", uuid: `g${turn}a`, message: { id: `msg_g${turn}`, content: [{ type: "text", text: `${turn === 12 ? diagram : ""}Answer ${turn}. ${"A line that fills the width of the chat. ".repeat(12)}` }] } },
    ]),
  ]);

  // Codex: Delta's rollout, with a reply that took 2,000 tokens and a quarter
  // of the week's allowance used, what Codex answered, and the same turn as
  // Codex keeps its items, which a chat reads: the prompt, a thought that is
  // only its heading and one with words and another heading, a command that
  // read the note, and the answer, which cites the note and tells of browser
  // work as Codex's desktop app has it.
  const delta = "01a20000-0000-7000-8000-000000000001";
  const used = { input_tokens: 1500, cached_input_tokens: 1000, output_tokens: 500, total_tokens: 2000 };
  const item = (at, took, body) => ({ type: "event_msg", payload: { type: "item_completed", started_at_ms: 1795600000000 + at, completed_at_ms: 1795600000000 + at + took, item: body } });
  execFileSync(join(work, "rollout"), [delta, work, "Delta"]);
  write(`codex/sessions/2026/11/26/rollout-2026-11-26T10-00-00-${delta}.jsonl`, lines([
    { timestamp: now, type: "event_msg", payload: { type: "token_count", info: { total_token_usage: used, last_token_usage: used }, rate_limits: { primary: { used_percent: 25, window_minutes: 10080, resets_at: 4102444800 }, secondary: null } } },
    { type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Journal written to disk." }] } },
    item(0, 0, { type: "UserMessage", id: "d1", content: [{ type: "text", text: "Delta" }] }),
    item(1000, 0, { type: "Reasoning", id: "r1", summary_text: ["**Checking the note**"], raw_content: [] }),
    item(1500, 0, { type: "Reasoning", id: "r2", summary_text: ["**Planning the write**\n\nThe journal goes to disk.", "**Writing the journal**"], raw_content: [] }),
    item(2000, 40, { type: "CommandExecution", id: "d2", command: ["/bin/zsh", "-lc", "cat notes.md"], cwd: `file://${repo}`, parsed_cmd: [{ type: "read", cmd: "cat notes.md", name: "notes.md", path: "notes.md" }], status: "completed", aggregated_output: "One\n", exit_code: 0 }),
    item(5000, 0, { type: "AgentMessage", id: "d3", content: [{ type: "Text", text: `Journal written to disk, as :codex-file-citation{path="${repo}/notes.md" purpose="source"} asked.\n\n::browser-complete{title="Checked the page"}` }], phase: "final_answer" }),
    { type: "event_msg", payload: { type: "task_complete", turn_id: "t1", duration_ms: 5000 } },
  ]));

  // What Codex loads: its instructions, and an agent the person wrote for it. Its settings turn their one server off.
  write("codex/AGENTS.md", "# Memory\n\nAnswer in one line.\n");
  write("codex/config.toml", '[mcp_servers.far]\nurl = "https://example.com/mcp"\nenabled = false\nstartup_timeout_sec = 20\n');
  // A skill that comes with Codex, and one kept in a folder no agent reads, which Codex has by a link.
  write("codex/skills/.system/skill-creator/SKILL.md", "---\nname: skill-creator\ndescription: Create a skill.\n---\n");
  write("kept/brief/SKILL.md", "---\nname: brief\ndescription: Answer briefly.\n---\n\n# Brief\n");
  mkdirSync(join(work, "codex/skills"), { recursive: true });
  symlinkSync(join(work, "kept/brief"), join(work, "codex/skills/brief"));
  write("codex/agents/reviewer.toml", 'name = "reviewer"\ndescription = "Reviews a change."\n');
  // What Antigravity loads, which `agy` tells none of: a rule and a server
  // in its settings, beside its own folder, and a skill built into it.
  write("gemini/config/rules/brief.md", "Answer briefly.\n");
  write("gemini/config/mcp_config.json", JSON.stringify({ mcpServers: { docs: { command: "docs-mcp" } } }));
  write("gemini/antigravity/builtin/skills/antigravity_guide/SKILL.md", "---\nname: antigravity-guide\n---\n");

  // Antigravity: Epsilon, with a reply that took 4,000 tokens.
  const epsilon = "6b4c3a20-0000-4000-8000-000000000001";
  execFileSync(join(work, "conversation"), [epsilon, work, "Epsilon"]);
  write(`gemini/antigravity/brain/${epsilon}/.system_generated/logs/transcript_full.jsonl`, lines([{ step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", created_at: now, model: "gemini-4-neon", input_tokens: 3000, output_tokens: 1000 }]));

  // A tree of folders to import as domains, with a note whose name fits
  // `readme` less well than the repository's, a host reached over SSH, another
  // that wants a password, and a routine's folder with its prompt and skill.
  for (const folder of ["os/kernel", "os/linux", "memory", ".hidden"]) mkdirSync(join(work, "topics", folder), { recursive: true });
  write("topics/read-me.md", "");
  write("ssh_config", "Host lab\n  HostName lab.example\n  User me\n  Port 2222\nHost *.example\n  User nobody\n");
  write("lock-me@vault.example", "open sesame");
  write("routine/prompt.md", "Review the day\n");
  write("routine/.claude/skills/journal/SKILL.md", "---\nname: journal\n---\n\nWrite the day down.\n");

  const at = (name) => join(work, name);
  return {
    CLAUDE_CONFIG_DIR: at("claude"),
    CODEX_HOME: at("codex"),
    NOEMA_ADE_STORE: at("deck.db"),
    NOEMA_ADE_CLAUDE: at("agent"),
    NOEMA_ADE_CODEX: at("codex-agent"),
    NOEMA_ADE_ANTIGRAVITY_HOME: at("gemini/antigravity"),
    NOEMA_ADE_ANTIGRAVITY: at("agy-agent"),
    NOEMA_ADE_OPEN: at("opener"),
    NOEMA_ADE_CHOOSE: at("chooser"),
    NOEMA_ADE_TRASH: at("trash"),
    NOEMA_ADE_SSH: at("ssh"),
    NOEMA_ADE_SSH_CONFIG: at("ssh_config"),
    NOEMA_ADE_SECURITY: at("security"),
  };
}

/**
 * The world the measures run in: many Claude Code and Codex sessions over
 * many folders, a few long chats with the Markdown, thinking and tool calls
 * real ones have, one whose last turn is thousands of steps long, and every
 * reply's tokens. `scale` multiplies the counts:
 * about 500 Claude Code and 250 Codex sessions at 1. No agent runs there:
 * chats are only read.
 */
export function large(work, scale = 1) {
  const count = (n) => Math.max(1, Math.round(n * scale));

  // The same records each run, so runs compare.
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const hex = (n, width) => n.toString(16).padStart(width, "0");
  const uuid = (kind, n) => `${hex(kind, 8)}-0000-4000-8000-${hex(n, 12)}`;

  const WORDS = "the journal replays each record once per mount so a crash leaves the tree whole while the cache holds pages that the writer flushes in order and the reader checks against its log".split(" ");
  const sentence = (n = 8 + Math.floor(random() * 16)) => {
    const words = Array.from({ length: n }, () => pick(WORDS));
    return `${words.join(" ").replace(/^./, (c) => c.toUpperCase())}.`;
  };
  const paragraph = (n = 3) => Array.from({ length: n }, () => sentence()).join(" ");
  const code = (lines) => Array.from({ length: lines }, (_, i) => `    let value_${i} = cache.get(${i}).map(|page| page.flush())?;`).join("\n");

  /** A reply as agents write them: prose, lists, a table, code and now and then math. */
  function reply(turn) {
    const parts = [paragraph(2 + (turn % 3))];
    if (turn % 2 === 0) parts.push(["- First, " + sentence(), "- Then `flush()` " + sentence(), "- Last, " + sentence()].join("\n"));
    if (turn % 3 === 0) parts.push("```rust\nfn replay(log: &Log) -> Result<()> {\n" + code(6 + (turn % 10)) + "\n    Ok(())\n}\n```");
    if (turn % 5 === 0) parts.push("| Step | Cost | Note |\n| --- | ---: | --- |\n" + Array.from({ length: 5 }, (_, i) => `| ${i} | ${i * 12} ms | ${sentence(5)} |`).join("\n"));
    if (turn % 7 === 0) parts.push("The bound is $O(n \\log n)$, and in full:\n\n$$\nT(n) = 2T(n/2) + \\Theta(n)\n$$");
    parts.push(paragraph(1));
    return parts.join("\n\n");
  }

  const stamp = (minutes) => new Date(Date.UTC(2026, 10, 1) + minutes * 60000).toISOString();
  const now = new Date().toISOString();

  // Claude Code: one folder of records per project folder.
  const folders = Array.from({ length: count(30) }, (_, i) => join(work, "projects", `project-${i}`, i % 3 ? "src" : ""));
  for (const folder of folders) mkdirSync(folder, { recursive: true });
  const claudeDir = (folder) => join(work, "claude", "projects", folder.replaceAll("/", "-"));

  function claudeSession(n, folder, turns, start, steps = 0) {
    const id = uuid(1, n);
    const records = [{ type: "ai-title", aiTitle: `Session ${n}: ${sentence(4).slice(0, -1)}`, cwd: folder, sessionId: id }];
    let minute = start;
    for (let turn = 0; turn < turns; turn++) {
      const u = `u${turn}`;
      records.push({ type: "user", uuid: u, sessionId: id, cwd: folder, timestamp: stamp(minute++), message: { role: "user", content: sentence() } });
      const message = (content, extra = {}) => ({ type: "assistant", uuid: `a${turn}-${records.length}`, sessionId: id, timestamp: stamp(minute++), ...extra, message: { id: `msg_${n}_${turn}`, model: "claude-opus-5-5", content, usage: { input_tokens: 400, cache_read_input_tokens: 20000 + turn * 50, cache_creation_input_tokens: 300, output_tokens: 600 } } });
      if (turn % 2 === 0) records.push(message([{ type: "thinking", thinking: paragraph(2) }], { thinkingDurationMs: 3000 }));
      if (turn % 3 === 1) {
        const tool = `toolu_${n}_${turn}`;
        records.push(message([{ type: "tool_use", id: tool, name: "Read", input: { file_path: join(folder, `file-${turn}.rs`) } }]));
        records.push({ type: "user", uuid: `r${turn}`, sessionId: id, timestamp: stamp(minute++), message: { role: "user", content: [{ type: "tool_result", tool_use_id: tool, content: code(40) }] } });
      }
      if (turn % 4 === 2) {
        const tool = `toolb_${n}_${turn}`;
        records.push(message([{ type: "tool_use", id: tool, name: "Bash", input: { command: "cargo test --quiet", description: "Run the tests" } }]));
        records.push({ type: "user", uuid: `b${turn}`, sessionId: id, timestamp: stamp(minute++), message: { role: "user", content: [{ type: "tool_result", tool_use_id: tool, content: `running 42 tests\n${"test replay ... ok\n".repeat(42)}` }] } });
      }
      // A last turn of many steps, as an agent left to work for hours writes.
      for (let step = 0; turn === turns - 1 && step < steps; step++) {
        const tool = `tools_${n}_${step}`;
        records.push(message([{ type: "tool_use", id: tool, name: "Read", input: { file_path: join(folder, `step-${step}.rs`) } }]));
        records.push({ type: "user", uuid: `s${step}`, sessionId: id, timestamp: stamp(minute++), message: { role: "user", content: [{ type: "tool_result", tool_use_id: tool, content: code(40) }] } });
      }
      records.push({ ...message([{ type: "text", text: reply(turn) }]), timestamp: turn === turns - 1 ? now : stamp(minute++) });
    }
    const dir = claudeDir(folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${id}.jsonl`), lines(records));
  }

  const claudeLong = [count(400), count(120), count(60)];
  const claudeCount = count(500);
  for (let n = 0; n < claudeCount; n++) claudeSession(n, folders[n % folders.length], claudeLong[n] ?? 2 + (n % 40), n * 30, n === 3 ? count(2000) : 0);

  // Codex: rollouts by day, each turn as its app server keeps items.
  function codexSession(n, folder, turns, start) {
    const id = `01a20000-0000-7000-8000-${hex(n, 12)}`;
    const day = new Date(Date.UTC(2026, 10, 1) + start * 60000);
    const dir = join(work, "codex", "sessions", String(day.getUTCFullYear()), String(day.getUTCMonth() + 1).padStart(2, "0"), String(day.getUTCDate()).padStart(2, "0"));
    mkdirSync(dir, { recursive: true });
    const records = [
      { type: "session_meta", payload: { id, cwd: folder, source: "cli" } },
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: `Codex ${n}: ${sentence(5)}` }] } },
    ];
    let ms = Date.UTC(2026, 10, 1) + start * 60000;
    const item = (body) => ({ type: "event_msg", payload: { type: "item_completed", started_at_ms: ms, completed_at_ms: (ms += 1500), item: body } });
    for (let turn = 0; turn < turns; turn++) {
      records.push(item({ type: "UserMessage", id: `u${turn}`, content: [{ type: "text", text: sentence() }] }));
      records.push(item({ type: "Reasoning", id: `r${turn}`, summary_text: [`**Checking the cache**\n\n${paragraph(1)}`], raw_content: [] }));
      if (turn % 2) records.push(item({ type: "CommandExecution", id: `c${turn}`, command: ["/bin/zsh", "-lc", "rg flush"], cwd: `file://${folder}`, parsed_cmd: [{ type: "search", cmd: "rg flush", query: "flush" }], status: "completed", aggregated_output: code(20), exit_code: 0 }));
      records.push(item({ type: "AgentMessage", id: `m${turn}`, content: [{ type: "Text", text: reply(turn) }], phase: "final_answer" }));
      const used = { input_tokens: 20000, cached_input_tokens: 18000, output_tokens: 700, total_tokens: 20700 };
      records.push({ timestamp: turn === turns - 1 ? now : new Date(ms).toISOString(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: used, last_token_usage: used }, rate_limits: { primary: { used_percent: 25, window_minutes: 10080, resets_at: 4102444800 }, secondary: null } } });
      records.push({ type: "event_msg", payload: { type: "task_complete", turn_id: `t${turn}`, duration_ms: 5000 } });
    }
    writeFileSync(join(dir, `rollout-${day.toISOString().slice(0, 19).replaceAll(":", "-")}-${id}.jsonl`), lines(records));
  }

  const codexLong = [count(150)];
  const codexCount = count(250);
  for (let n = 0; n < codexCount; n++) codexSession(n, folders[(n * 7) % folders.length], codexLong[n] ?? 1 + (n % 8), n * 45);

  mkdirSync(join(work, "antigravity"));
  const none = "/usr/bin/false";
  return { CLAUDE_CONFIG_DIR: join(work, "claude"), CODEX_HOME: join(work, "codex"), NOEMA_ADE_STORE: join(work, "deck.db"), NOEMA_ADE_ANTIGRAVITY_HOME: join(work, "antigravity"), NOEMA_ADE_CLAUDE: none, NOEMA_ADE_CODEX: none, NOEMA_ADE_ANTIGRAVITY: none };
}
