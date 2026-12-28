//! Claude Code.
//!
//! Claude Code keeps one transcript per session at
//! `<config>/projects/<project>/<session-id>.jsonl`, and each sub-agent's in a
//! folder beside it. The format is undocumented, so only the few fields in
//! `Record` are read. What a transcript tells as a chat is in `chat`, the
//! tokens it counts in `usage`, and what was said in `search`.

mod chat;
mod search;
mod usage;

use std::{
    collections::HashMap,
    fs::{self, File},
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    time::SystemTime,
};

use anyhow::{Context, Result};
use serde::Deserialize;
use serde_json::json;

use super::{
    Agent, Launch, Lister, Runs, Sessions, append, clean_title, entries, has_option, is_uuid,
    light_or_dark, opens_interface, option, require_folder, session_folder,
};
use crate::{
    agent::records::{Stamp, walk},
    control,
    mcp::{self, Server},
    model::{Session, SessionKey, folder, session::unix_seconds},
};

/// Claude Code, as ADE runs and reads it.
pub struct Claude;

impl Sessions for Claude {
    fn listing(&self) -> Option<Box<dyn Lister>> {
        Some(Box::<Listing>::default())
    }

    /// Every transcript, and the sub-agents' a few folders down.
    fn records(&self, projects: &Path, sub_agents: bool) -> Result<Vec<PathBuf>> {
        let mut found = Vec::new();
        walk(projects, ".jsonl", if sub_agents { 4 } else { 1 }, &mut found)?;
        Ok(found)
    }

    fn open(&self, session: &Session) -> Result<Launch> {
        let folder = session_folder(session)?;
        let args = resume_args(&session.key.id);
        Ok(Launch { folder, program: program(), args, env: Vec::new() })
    }

    /// Starts the session under the ID ADE chose, so ADE knows it before
    /// Claude Code has stored it, and under `name` when one is given.
    fn start(&self, id: &str, folder: &Path, name: Option<&str>) -> Result<Launch> {
        require_folder(folder)?;
        let args = start_args(id, name);
        Ok(Launch { folder: folder.into(), program: program(), args, env: Vec::new() })
    }

    fn takes_id(&self) -> bool {
        true
    }

    fn program(&self) -> Option<String> {
        Some(program())
    }

    /// The session in `sessions/<pid>.json` beside its transcripts, which
    /// Claude Code keeps for each process it runs as.
    fn running(&self, home: &Path, processes: &[u32]) -> Option<String> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Running {
            session_id: String,
        }
        let sessions = home.parent()?.join("sessions");
        processes.iter().find_map(|process| {
            let file = File::open(sessions.join(format!("{process}.json"))).ok()?;
            Some(serde_json::from_reader::<_, Running>(file).ok()?.session_id)
        })
    }

    /// By its theme, dark when it names none.
    fn draws_light(&self) -> Option<bool> {
        let (config, state) = (config_dir().ok()?, state_file().ok()?);
        let chosen = [&config.join("settings.json"), &state].iter().find_map(|file| theme(file));
        light_or_dark(&chosen.unwrap_or_else(|| "dark".into()), |name, word| name.starts_with(word))
    }

    /// Its interface, unless printing one answer or naming itself; on the
    /// session `--resume` or `--session-id` names, or a new one for a fork.
    fn typed(&self, args: &[String]) -> Runs {
        let other = ["-p", "--print", "-h", "--help", "-v", "--version"];
        if !opens_interface(args) || has_option(args, &other) {
            return Runs::Other;
        }
        if has_option(args, &["--fork-session"]) {
            return Runs::Session(None);
        }
        Runs::Session(option(args, &["-r", "--resume", "--session-id"]))
    }

    /// With no terminal, keeping its task list with ADE's `plan`. Its own task
    /// tools stay out, as its structured mode leaves them: they take a call
    /// for each task, once it has searched for them, and it seldom does.
    fn as_chat(&self, launch: Launch, servers: &[Server]) -> Launch {
        let mut given = with_tools(servers, &["--plan"]);
        given.extend(["--append-system-prompt".into(), PLANNING.into()]);
        structured(launch, given)
    }

    /// A person whose Claude Code theme is of the other kind gets its
    /// counterpart, for this run only. Their own settings are left alone.
    fn for_pane(&self, mut launch: Launch, light: bool, servers: &[Server]) -> Launch {
        launch.args.extend(with_tools(servers, &[]));
        let files = config_dir().ok().zip(state_file().ok());
        if let Some(theme) = files.and_then(|(config, state)| counterpart(&config, &state, light)) {
            let settings = serde_json::json!({ "theme": theme });
            launch.args.extend(["--settings".into(), settings.to_string()]);
        }
        launch
    }
}

/// What gives Claude Code ADE's tools and `listed`, the servers of Settings,
/// beside those of its own settings, in a chat or a terminal. ADE's tools and
/// program are ADE's own, so they run without asking, and they are loaded at
/// the start rather than left for the agent to find by searching, which it
/// seldom does for tools it has not heard of. The listed servers' tools ask
/// as its own servers' do. ADE's server is started with `options` besides.
fn with_tools(listed: &[Server], options: &[&str]) -> Vec<String> {
    let Some((command, args)) = control::server() else { return Vec::new() };
    let args = [&args[..], options].concat();
    let server = json!({ "type": "stdio", "command": command, "args": args, "alwaysLoad": true });
    let mut servers = serde_json::Map::from_iter([(control::SERVER.to_owned(), server)]);
    servers.extend(mcp::on(listed).map(|server| (server.name.clone(), server.for_claude())));
    let servers = json!({ "mcpServers": servers });
    // Each by its name, as the server's own would allow those that ask too.
    let allowed: Vec<_> = control::COMMANDS
        .iter()
        .flat_map(|word| {
            let tool = format!("mcp__{}__{}", control::SERVER, word.replace(' ', "_"));
            [tool, format!("Bash({} {word}:*)", control::PROGRAM)]
        })
        .collect();
    let allowed = format!("--allowedTools={}", allowed.join(","));
    vec!["--mcp-config".into(), servers.to_string(), allowed]
}

/// Claude Code's own folder: `$CLAUDE_CONFIG_DIR`, else `~/.claude`.
pub(crate) fn config_dir() -> Result<PathBuf> {
    folder::from_env("CLAUDE_CONFIG_DIR", ".claude")
}

/// Where Claude Code stores transcripts.
pub fn projects_dir() -> Result<PathBuf> {
    Ok(config_dir()?.join("projects"))
}

/// Claude Code's state file: `.claude.json` in `$CLAUDE_CONFIG_DIR`, else in
/// the home folder, beside `~/.claude`.
pub fn state_file() -> Result<PathBuf> {
    Ok(folder::from_env("CLAUDE_CONFIG_DIR", "")?.join(".claude.json"))
}

/// Remembers each transcript as last read. Transcripts run to megabytes and
/// most sit idle, so listing again reads only the ones that changed.
#[derive(Default)]
struct Listing {
    read: HashMap<PathBuf, (Stamp, Session)>,
}

impl Lister for Listing {
    /// A machine where Claude Code has never run has no such folder and no
    /// sessions.
    fn sessions(&mut self, projects: &Path) -> Result<Vec<Session>> {
        let mut found = HashMap::new();
        let projects = entries(projects)?;
        // Sub-agent transcripts sit in sub-folders, so one level is enough.
        for project in projects.iter().filter(|project| project.is_dir()) {
            for transcript in entries(project)? {
                let Some(id) = session_id(&transcript) else { continue };
                let unread = || format!("Read {}", transcript.display());
                let metadata = fs::metadata(&transcript).with_context(unread)?;
                let stamp = (metadata.modified()?, metadata.len());
                let known = self.read.remove(&transcript).filter(|(read, _)| *read == stamp);
                let session = match known {
                    Some((_, session)) => session,
                    None => read_session(&transcript, id, stamp.0).with_context(unread)?,
                };
                found.insert(transcript, (stamp, session));
            }
        }
        self.read = found;
        Ok(self.read.values().map(|(_, session)| session.clone()).collect())
    }

    /// Its transcript, with its sub-agents' in a folder named after it.
    fn records_of(&self, _: &Path, id: &str) -> Result<Vec<PathBuf>> {
        let Some(transcript) = self.transcript(id) else { return Ok(Vec::new()) };
        let mut found = vec![transcript.to_owned()];
        walk(&transcript.with_extension(""), ".jsonl", 2, &mut found)?;
        Ok(found)
    }

    /// Names it the way Claude Code's own `/rename` does: by appending a
    /// `custom-title` record to its transcript. Naming is not activity, so
    /// the transcript keeps its modification time.
    fn rename(&self, _: &Path, id: &str, title: &str) -> Result<String> {
        let transcript = self.transcript(id).context("That session is no longer listed")?;
        let title = super::title(title)?;
        let record =
            serde_json::json!({ "type": "custom-title", "customTitle": title, "sessionId": id });
        let modified = fs::metadata(transcript)
            .and_then(|metadata| metadata.modified())
            .with_context(|| format!("Read {}", transcript.display()))?;
        append(transcript, &record)?;
        File::options().write(true).open(transcript)?.set_modified(modified)?;
        Ok(title)
    }
}

impl Listing {
    /// The transcript of session `id`, as found by the last listing.
    fn transcript(&self, id: &str) -> Option<&Path> {
        let found = self.read.iter().find(|(_, (_, session))| session.key.id == id);
        found.map(|(path, _)| path.as_path())
    }
}

/// The mode a session ADE opens runs in: Auto, which asks only for what
/// looks risky. The person changes it in the chat, or with ⇧⇥ in a terminal.
const MODE: [&str; 2] = ["--permission-mode", "auto"];

/// What Claude Code is given to reopen the session `id`.
pub(crate) fn resume_args(id: &str) -> Vec<String> {
    ["--resume", id].into_iter().chain(MODE).map(String::from).collect()
}

/// What Claude Code is given before a session's own arguments to run it
/// without a terminal: its structured mode, where it reads and prints lines
/// of JSON, streams what it writes, repeats what it was told under the ID it
/// keeps it by, and asks leave over the same lines.
const CHAT: [&str; 10] = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--replay-user-messages",
    "--permission-prompt-tool",
    "stdio",
];

/// What a chat's agent is told besides its own system prompt. Claude Code
/// keeps the prompt a session began with until the session is compacted, so
/// `plan` says as much of itself to a session from before.
const PLANNING: &str = "# Task list

The person follows your work in Noema ADE on the task list it keeps under your latest message, more than by reading your messages. `mcp__ade__plan` is that list, and the only one shown.

- For every request that changes a file or takes more than one command, your very first tool call of the turn, even one that only looks around, goes out in the same message as `mcp__ade__plan` with every step.
- As each step ends, call it again in the same message as the call that starts the next step.
- Take the steps in the order listed. To take another first, give the list in its new order, so that nothing unfinished stands above the step in hand.
- Don't write the list in your text as well.";

/// `launch` in Claude Code's structured mode, with what else it is `given`,
/// keeping the files it edits as they were before each message, as its own
/// interface does, so that they can be put back.
fn structured(mut launch: Launch, given: Vec<String>) -> Launch {
    launch.args.splice(0..0, CHAT.map(String::from).into_iter().chain(given));
    launch.env.push(("CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING".into(), "true".into()));
    launch
}

/// The command that runs Claude Code with `args` in a pane on a host.
#[must_use]
pub fn on_host(args: Vec<String>) -> Vec<String> {
    [program()].into_iter().chain(args).collect()
}

/// The command that runs Claude Code with `args` as a chat on a host: its
/// structured mode, after what its environment is to hold, as `env` takes it.
/// No ADE runs there to give it `plan`, so its own task tools keep its list.
/// The servers of Settings stay on this Mac.
#[must_use]
pub fn chat_on_host(args: Vec<String>) -> Vec<String> {
    let launch = Launch { folder: PathBuf::new(), program: program(), args, env: Vec::new() };
    let mut launch = structured(launch, Vec::new());
    launch.env.push(("CLAUDE_CODE_ENABLE_TODO_TOOLS".into(), "1".into()));
    let mut command = vec!["env".to_owned()];
    command.extend(launch.env.into_iter().map(|(name, value)| format!("{name}={value}")));
    command.push(launch.program);
    command.extend(launch.args);
    command
}

/// What Claude Code is given besides a new session's own arguments to start
/// it as a fork of the session `parent`, kept up to the agent's message
/// `last`, or with none of it before the first.
#[must_use]
pub fn fork_args(parent: &str, last: Option<&str>) -> Vec<String> {
    let Some(last) = last else { return Vec::new() };
    ["--resume", parent, "--fork-session", "--resume-session-at", last].map(String::from).to_vec()
}

/// What Claude Code is given to start a session under `id`, and under `name`
/// when one is given.
pub(crate) fn start_args(id: &str, name: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> =
        ["--session-id", id].into_iter().chain(MODE).map(String::from).collect();
    if let Some(name) = name.and_then(clean_title) {
        args.extend(["--name".into(), name]);
    }
    args
}

/// The theme matching the one chosen in the Claude Code folder `config`, or
/// in its older `state` file, for a light or a dark terminal, when the
/// chosen one is of the other kind. Claude Code is dark unless a theme is chosen.
fn counterpart(config: &Path, state: &Path, light: bool) -> Option<String> {
    let chosen = [&config.join("settings.json"), state].iter().find_map(|file| theme(file));
    let chosen = chosen.unwrap_or_else(|| "dark".into());
    let (from, to) = if light { ("dark", "light") } else { ("light", "dark") };
    Some(format!("{to}{}", chosen.strip_prefix(from)?))
}

/// The theme a Claude Code settings file names, if it can be read and has one.
fn theme(settings: &Path) -> Option<String> {
    #[derive(Deserialize)]
    struct Settings {
        theme: String,
    }
    let settings: Settings = serde_json::from_reader(File::open(settings).ok()?).ok()?;
    Some(settings.theme)
}

/// The Claude Code executable: `$NOEMA_ADE_CLAUDE` when set, else `claude`
/// wherever the `PATH` finds it.
pub(crate) fn program() -> String {
    super::program("NOEMA_ADE_CLAUDE", "claude")
}

/// The session ID of a transcript, which Claude Code names `<uuid>.jsonl`.
fn session_id(transcript: &Path) -> Option<&str> {
    if transcript.extension()? != "jsonl" || !transcript.is_file() {
        return None;
    }
    let id = transcript.file_stem()?.to_str()?;
    is_uuid(id).then_some(id)
}

/// The title in the lines of a transcript that name it: the last name the
/// person gave, else the last Claude Code gave. A host prints these lines of
/// a session it keeps.
#[must_use]
pub fn title_in(lines: &str) -> Option<String> {
    let records: Vec<Record> =
        lines.lines().filter_map(|line| serde_json::from_str(line).ok()).collect();
    let last = |title: fn(&Record) -> Option<&String>| {
        records.iter().rev().find_map(title).and_then(|title| clean_title(title))
    };
    last(|record| record.custom_title.as_ref()).or_else(|| last(|record| record.ai_title.as_ref()))
}

/// The transcript fields ADE reads. Each appears on only some record types.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    cwd: Option<PathBuf>,
    custom_title: Option<String>,
    ai_title: Option<String>,
    last_prompt: Option<String>,
}

const TITLE_FIELDS: [&str; 3] = ["\"customTitle\"", "\"aiTitle\"", "\"lastPrompt\""];

/// A prompt the person typed, read only while a transcript has no title: a
/// session closed early, or one that only ran commands such as `/login`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Typed {
    #[serde(default)]
    is_meta: bool,
    message: Message,
}

#[derive(Deserialize)]
struct Message {
    content: String,
}

/// What a typed message offers as a title: its text, or the command it ran.
/// Claude Code wraps a command and its output in tags.
enum Offer {
    Prompt(String),
    Command(String),
}

fn offer(typed: Typed) -> Option<Offer> {
    let text = typed.message.content;
    if typed.is_meta {
        return None;
    }
    if let Some(rest) = text.trim_start().strip_prefix("<command-name>") {
        return rest.split_once("</command-name>").map(|(name, _)| Offer::Command(name.into()));
    }
    (!text.trim_start().starts_with('<')).then_some(Offer::Prompt(text))
}

fn read_session(transcript: &Path, id: &str, modified: SystemTime) -> Result<Session> {
    let updated = unix_seconds(modified);

    let (mut folder, mut custom, mut ai, mut prompt) = (None, None, None, None);
    let (mut typed, mut command) = (None, None);
    let mut reader = BufReader::new(File::open(transcript)?);
    let mut line = Vec::new();
    while reader.read_until(b'\n', &mut line)? != 0 {
        // Lines run to megabytes, so parse only those that can hold a wanted field.
        if let Ok(text) = std::str::from_utf8(&line)
            && (folder.is_none() && text.contains("\"cwd\"")
                || TITLE_FIELDS.iter().any(|field| text.contains(field)))
            && let Ok(record) = serde_json::from_str::<Record>(text)
        {
            folder = folder.or(record.cwd);
            custom = record.custom_title.or(custom);
            ai = record.ai_title.or(ai);
            prompt = record.last_prompt.or(prompt);
        }
        if typed.is_none()
            && let Ok(text) = std::str::from_utf8(&line)
            && text.contains("\"type\":\"user\"")
            && let Ok(record) = serde_json::from_str::<Typed>(text)
        {
            match offer(record) {
                Some(Offer::Prompt(text)) => typed = Some(text),
                Some(Offer::Command(name)) => command = command.or(Some(name)),
                None => {}
            }
        }
        line.clear();
    }

    let title = [custom, ai, prompt, typed, command]
        .into_iter()
        .flatten()
        .find_map(|text| {
            text.lines().map(str::trim).find(|line| !line.is_empty()).map(String::from)
        })
        .unwrap_or_else(|| "Untitled".into());
    let key = SessionKey { agent: Agent::Claude, id: id.into() };
    Ok(Session { key, title, folder, updated, host: None, acp: None })
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, SystemTime};

    use super::*;

    const FIRST: &str = "11111111-1111-4111-8111-111111111111";
    const SECOND: &str = "22222222-2222-4222-8222-222222222222";

    #[test]
    fn a_chat_keeps_its_task_list_with_ades_plan_and_one_on_a_host_with_its_own_tools() {
        let launch = Launch {
            program: "claude".into(),
            args: vec!["--resume".into(), FIRST.into()],
            folder: "/work".into(),
            env: Vec::new(),
        };
        let own = "CLAUDE_CODE_ENABLE_TODO_TOOLS";
        let chat = Claude.as_chat(launch, &[]);
        assert!(chat.args.iter().any(|arg| arg.contains(r#""args":["mcp","--plan"]"#)));
        let told = chat.args.iter().position(|arg| arg == "--append-system-prompt");
        assert!(told.is_some_and(|at| chat.args[at + 1].contains("`mcp__ade__plan`")));
        assert!(chat.args.ends_with(&["--resume".into(), FIRST.into()]));
        assert!(!chat.env.iter().any(|(name, _)| name == own));
        let there = chat_on_host(resume_args(FIRST));
        assert!(there.contains(&format!("{own}=1")));
        assert!(!there.iter().any(|arg| arg.contains("mcp")));
    }

    #[test]
    fn a_terminal_has_ades_tools_as_a_chat_does() {
        let launch = Launch {
            program: "claude".into(),
            args: vec!["--resume".into(), FIRST.into()],
            folder: "/work".into(),
            env: Vec::new(),
        };
        let server = |name: &str, on| Server { name: name.into(), run: "docs-mcp".into(), on };
        let args =
            Claude.for_pane(launch, true, &[server("docs", true), server("off", false)]).args;
        assert_eq!(&args[..2], ["--resume", FIRST]);
        let config = args.iter().position(|arg| arg == "--mcp-config").map(|at| &args[at + 1]);
        // Its own interface shows its own task list.
        assert!(config.is_some_and(|config| {
            config.contains(r#""alwaysLoad":true"#) && !config.contains("--plan")
        }));
        // The servers of Settings that are on come beside ADE's own, and are not approved.
        let listed = r#""docs":{"args":["-c","docs-mcp"],"command":"/bin/sh","type":"stdio"}"#;
        assert!(config.is_some_and(|config| config.contains(listed) && !config.contains("off")));
        // Only the tools' commands, never all of `noema-ade`.
        let allowed = args.iter().find_map(|arg| arg.strip_prefix("--allowedTools="));
        assert!(allowed.is_some_and(|allowed| {
            allowed.starts_with("mcp__ade__context,Bash(noema-ade context:*),")
                && allowed.contains(",mcp__ade__pane_send,Bash(noema-ade pane send:*),")
                // What acts in another session is the person's to allow.
                && !allowed.contains("mcp__ade,")
                && !allowed.contains("docs")
                && !allowed.contains("session_send")
                && !allowed.contains("session start")
                && allowed.contains(",Bash(noema-ade domain list:*),")
                && !allowed.contains("Bash(noema-ade:*)")
                && !allowed.contains("Bash(noema-ade domain:*)")
        }));
    }

    fn transcript(project: &Path, name: &str, lines: &[&str], modified: u64) -> Result<()> {
        fs::create_dir_all(project)?;
        let path = project.join(name);
        fs::write(&path, lines.join("\n"))?;
        File::options()
            .write(true)
            .open(path)?
            .set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(modified))?;
        Ok(())
    }

    /// Every session under `projects`, most recent first, as ADE lists them.
    fn sorted(projects: &Path) -> Result<Vec<Session>> {
        let mut sessions = Listing::default().sessions(projects)?;
        sessions.sort_by_key(|session| std::cmp::Reverse(session.updated));
        Ok(sessions)
    }

    #[test]
    fn lists_sessions_across_projects_most_recent_first() -> Result<()> {
        let root = tempfile::tempdir()?;
        let lines =
            [r#"{"type":"user","cwd":"/work/a"}"#, r#"{"type":"ai-title","aiTitle":"Older"}"#];
        transcript(&root.path().join("a"), &format!("{FIRST}.jsonl"), &lines, 100)?;
        let lines =
            [r#"{"type":"user","cwd":"/work/b"}"#, r#"{"type":"ai-title","aiTitle":"Newer"}"#];
        transcript(&root.path().join("b"), &format!("{SECOND}.jsonl"), &lines, 200)?;

        let sessions = sorted(root.path())?;

        let seen: Vec<_> =
            sessions.iter().map(|s| (s.key.id.as_str(), s.title.as_str(), s.updated)).collect();
        assert_eq!(seen, [(SECOND, "Newer", 200), (FIRST, "Older", 100)]);
        assert_eq!(sessions[0].folder.as_deref(), Some(Path::new("/work/b")));
        Ok(())
    }

    #[test]
    fn title_prefers_the_last_custom_title_then_ai_title_then_prompt() -> Result<()> {
        let root = tempfile::tempdir()?;
        let project = root.path().join("p");
        let lines = [
            r#"{"type":"last-prompt","lastPrompt":"\n  first line of prompt\nsecond"}"#,
            r#"{"type":"ai-title","aiTitle":"Generated"}"#,
            r#"{"type":"custom-title","customTitle":"Named"}"#,
            r#"{"type":"custom-title","customTitle":"Renamed"}"#,
        ];
        transcript(&project, &format!("{FIRST}.jsonl"), &lines, 3)?;
        transcript(&project, &format!("{SECOND}.jsonl"), &lines[..1], 2)?;

        let titles: Vec<_> = sorted(root.path())?.into_iter().map(|s| s.title).collect();

        assert_eq!(titles, ["Renamed", "first line of prompt"]);
        Ok(())
    }

    #[test]
    fn without_a_title_the_first_typed_prompt_or_command_names_a_session() -> Result<()> {
        let root = tempfile::tempdir()?;
        let project = root.path().join("p");
        let caveat =
            r#"{"type":"user","isMeta":true,"message":{"role":"user","content":"Typed by hand"}}"#;
        let command = r#"{"type":"user","message":{"role":"user","content":"<command-name>/login</command-name>\n<command-args></command-args>"}}"#;
        let output = r#"{"type":"user","message":{"role":"user","content":"<local-command-stdout>Done</local-command-stdout>"}}"#;
        let prompt =
            r#"{"type":"user","message":{"role":"user","content":"\n  Fix the build\nthen test"}}"#;
        let result =
            r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result"}]}}"#;
        transcript(
            &project,
            &format!("{FIRST}.jsonl"),
            &[caveat, command, output, result, prompt],
            2,
        )?;
        transcript(&project, &format!("{SECOND}.jsonl"), &[caveat, command, output], 1)?;

        let titles: Vec<_> = sorted(root.path())?.into_iter().map(|s| s.title).collect();

        assert_eq!(titles, ["Fix the build", "/login"]);
        Ok(())
    }

    #[test]
    fn renaming_appends_a_custom_title_and_keeps_the_time() -> Result<()> {
        let root = tempfile::tempdir()?;
        let project = root.path().join("p");
        // The last line has no newline, as if cut off.
        transcript(
            &project,
            &format!("{FIRST}.jsonl"),
            &[r#"{"type":"ai-title","aiTitle":"Old"}"#],
            100,
        )?;
        let mut listing = Listing::default();
        listing.sessions(root.path())?;
        let path = listing.transcript(FIRST).context("transcript")?.to_owned();

        let stored = listing.rename(root.path(), FIRST, "  ADE\n  rename ")?;

        assert_eq!(stored, "ADE rename");
        let sessions = listing.sessions(root.path())?;
        assert_eq!((sessions[0].title.as_str(), sessions[0].updated), ("ADE rename", 100));
        let text = fs::read_to_string(&path)?;
        let last: serde_json::Value = serde_json::from_str(text.lines().last().context("line")?)?;
        assert_eq!(last["sessionId"], FIRST);
        assert!(text.ends_with('\n') && text.lines().count() == 2);
        assert!(listing.rename(root.path(), FIRST, " \n ").is_err());
        assert!(listing.transcript(SECOND).is_none());
        Ok(())
    }

    #[test]
    fn folder_is_the_first_cwd_and_broken_lines_are_skipped() -> Result<()> {
        let root = tempfile::tempdir()?;
        let lines = [
            r#"{"type":"queue-operation","content":"mentions \"cwd\" only in text"}"#,
            r#"{"type":"user","cwd":"/work/start"#,
            r#"{"type":"user","cwd":"/work/start"}"#,
            r#"{"type":"user","cwd":"/work/elsewhere"}"#,
        ];
        transcript(&root.path().join("p"), &format!("{FIRST}.jsonl"), &lines, 1)?;

        let sessions = Listing::default().sessions(root.path())?;

        assert_eq!(sessions[0].folder.as_deref(), Some(Path::new("/work/start")));
        assert_eq!(sessions[0].title, "Untitled");
        Ok(())
    }

    #[test]
    fn a_transcript_is_read_again_only_when_it_changes() -> Result<()> {
        let root = tempfile::tempdir()?;
        let (project, name) = (root.path().join("p"), format!("{FIRST}.jsonl"));
        transcript(&project, &name, &[r#"{"type":"ai-title","aiTitle":"Before"}"#], 100)?;
        let mut listing = Listing::default();
        assert_eq!(listing.sessions(root.path())?[0].title, "Before");

        // The same length and time: nothing says it changed, so it is not read.
        transcript(&project, &name, &[r#"{"type":"ai-title","aiTitle":"Edited"}"#], 100)?;
        assert_eq!(listing.sessions(root.path())?[0].title, "Before");

        transcript(&project, &name, &[r#"{"type":"ai-title","aiTitle":"Edited"}"#], 200)?;
        let sessions = listing.sessions(root.path())?;
        assert_eq!((sessions[0].title.as_str(), sessions[0].updated), ("Edited", 200));

        fs::remove_file(project.join(&name))?;
        assert!(listing.sessions(root.path())?.is_empty());
        Ok(())
    }

    #[test]
    fn a_theme_of_the_other_kind_has_a_counterpart_for_panes() -> Result<()> {
        let root = tempfile::tempdir()?;
        let config = root.path().join("claude");
        let state = root.path().join(".claude.json");
        fs::create_dir(&config)?;
        assert_eq!(counterpart(&config, &state, false), None);
        assert_eq!(counterpart(&config, &state, true).as_deref(), Some("light"));

        fs::write(&state, r#"{"theme":"light"}"#)?;
        assert_eq!(counterpart(&config, &state, false).as_deref(), Some("dark"));
        assert_eq!(counterpart(&config, &state, true), None);
        fs::write(config.join("settings.json"), r#"{"theme":"light-daltonized","other":1}"#)?;
        assert_eq!(counterpart(&config, &state, false).as_deref(), Some("dark-daltonized"));
        fs::write(config.join("settings.json"), r#"{"theme":"dark-ansi"}"#)?;
        assert_eq!(counterpart(&config, &state, false), None);
        assert_eq!(counterpart(&config, &state, true).as_deref(), Some("light-ansi"));
        Ok(())
    }

    #[test]
    fn starting_passes_the_chosen_id_and_needs_a_folder() -> Result<()> {
        let folder = tempfile::tempdir()?;

        let launch = Claude.start(FIRST, folder.path(), None)?;

        // A session ADE opens runs in Auto mode.
        assert_eq!(launch.args, ["--session-id", FIRST, "--permission-mode", "auto"]);
        assert_eq!(launch.folder, folder.path());
        assert!(Claude.start(FIRST, &folder.path().join("gone"), None).is_err());
        let named = Claude.start(FIRST, folder.path(), Some(" Fix  the build "))?;
        assert_eq!(
            named.args,
            ["--session-id", FIRST, "--permission-mode", "auto", "--name", "Fix the build"]
        );
        assert_eq!(Claude.start(FIRST, folder.path(), Some("  "))?.args.len(), 4);
        Ok(())
    }

    #[test]
    fn only_uuid_named_transcripts_at_project_level_are_sessions() -> Result<()> {
        let root = tempfile::tempdir()?;
        let project = root.path().join("p");
        let line = [r#"{"type":"user","cwd":"/work"}"#];
        transcript(&project, &format!("{FIRST}.jsonl"), &line, 1)?;
        transcript(&project, "notes.jsonl", &line, 1)?;
        transcript(&project, &format!("{SECOND}.json"), &line, 1)?;
        transcript(&project.join(FIRST).join("subagents"), &format!("{SECOND}.jsonl"), &line, 1)?;
        fs::write(root.path().join("stray.jsonl"), "")?;

        let ids: Vec<_> =
            Listing::default().sessions(root.path())?.into_iter().map(|s| s.key.id).collect();

        assert_eq!(ids, [FIRST]);
        Ok(())
    }

    #[test]
    fn opening_resumes_the_session_in_its_folder() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let key = SessionKey { agent: Agent::Claude, id: FIRST.into() };
        let mut session = Session {
            key,
            title: "Any".into(),
            folder: Some(folder.path().into()),
            updated: 0,
            host: None,
            acp: None,
        };

        let launch = Claude.open(&session)?;

        assert_eq!(launch.program, "claude");
        assert_eq!(launch.args, ["--resume", FIRST, "--permission-mode", "auto"]);
        assert_eq!(launch.folder, folder.path());

        session.folder = Some(folder.path().join("gone"));
        assert!(Claude.open(&session).is_err());
        session.folder = None;
        assert!(Claude.open(&session).is_err());
        Ok(())
    }

    #[test]
    fn the_session_claude_code_runs_is_the_one_its_process_notes() -> Result<()> {
        let root = tempfile::tempdir()?;
        let projects = root.path().join("projects");
        fs::create_dir_all(root.path().join("sessions"))?;
        let note = serde_json::json!({ "pid": 4242, "sessionId": SECOND, "kind": "interactive" });
        fs::write(root.path().join("sessions/4242.json"), note.to_string())?;
        assert_eq!(Claude.running(&projects, &[4241, 4242]).as_deref(), Some(SECOND));
        assert_eq!(Claude.running(&projects, &[4241]), None);
        Ok(())
    }
}
