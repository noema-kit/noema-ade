//! What other programs ask of a running ADE: the `noema-ade` commands an
//! agent or a person runs in a pane, and the tools `noema-ade mcp` gives an
//! agent a chat runs.
//!
//! ADE listens on a socket among the keepers', in the folder only the user
//! can open, so whoever may type into a pane may also call. Each call comes on
//! a connection of its own as one line of JSON, naming the pane it comes from,
//! the tool and its arguments, and is answered with one line. The tools act
//! on the window, so the core hands each call to the page, which takes the
//! calls waiting as it reads a pane's output and answers each by its number.
//! A call no page takes in a few seconds is answered that no window is open.
//!
//! Every pane ADE opens names itself to what it runs by its keeper's name in
//! [`PANE`], which outlives ADE as the keeper does, and the socket in
//! [`SOCKET`]; its `PATH` starts with a folder holding `noema-ade`, ADE's own
//! program, so a command typed there reaches this ADE.

use std::{
    collections::{HashMap, VecDeque},
    env, fs,
    io::{BufRead, BufReader, ErrorKind, Read, Write},
    os::unix::{
        fs::{DirBuilderExt, symlink},
        net::{UnixListener, UnixStream},
    },
    path::{Path, PathBuf},
    sync::{
        Weak,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, Sender},
    },
    thread,
    time::Duration,
};

use anyhow::{Context, Result, anyhow, bail};
use parking_lot::{Condvar, Mutex};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{Ade, phone::Standing, store};

/// The variable naming the pane a program runs in, by its keeper's name.
pub const PANE: &str = "NOEMA_ADE_PANE";
/// The variable naming the socket of the ADE that opened the pane.
pub const SOCKET: &str = "NOEMA_ADE_SOCKET";
/// The variable naming the store of the ADE that opened the pane, which the
/// session tools read.
pub const STORE: &str = "NOEMA_ADE_STORE";
/// The socket's name, among the keepers' sockets, whose names end in `.sock`
/// and so never name this one.
pub(crate) const NAME: &str = "ade.calls";
/// The folder beside the store that holds `noema-ade`, put first on a pane's `PATH`.
pub(crate) const BIN: &str = "bin";
/// What a pane's `PATH` finds as ADE's program.
pub(crate) const PROGRAM: &str = "noema-ade";

/// The name an agent knows ADE's tools by, as `mcp__ade__show`.
pub const SERVER: &str = "ade";
/// The commands of `noema-ade` a chat's agent runs without asking, each by
/// its words: ADE's tools, and the commands that only read what ADE keeps.
pub const COMMANDS: [&str; 24] = [
    "context",
    "show",
    "page",
    "visual",
    "plan",
    "recap",
    "guide",
    "preview list",
    "preview start",
    "preview stop",
    "preview logs",
    "pane list",
    "pane read",
    "pane send",
    "pane wait",
    "session list",
    "session read",
    "session search",
    "session wait",
    "domain list",
    "domain show",
    "routine list",
    "routine show",
    "usage",
];
/// The tools that act in another session or open a pane, with the person's
/// authority: ADE approves none of them itself, so each agent asks or not as
/// the person set it to.
pub const ASKING: [&str; 3] = ["pane open", "session send", "session start"];

/// Whether the tool `name`, as `session_send`, is one of [`ASKING`].
pub(crate) fn asks(name: &str) -> bool {
    ASKING.iter().any(|words| words.replace(' ', "_") == name)
}
/// The skill that teaches an agent the tools, written beside the store: what
/// every job needs, and a page for each job, read when the job comes.
const SKILL: &str = include_str!("../../../skills/noema-ade/SKILL.md");
const PAGES: [(&str, &str); 6] = [
    ("preview", include_str!("../../../skills/noema-ade/references/preview.md")),
    ("panes", include_str!("../../../skills/noema-ade/references/panes.md")),
    ("sessions", include_str!("../../../skills/noema-ade/references/sessions.md")),
    ("workers", include_str!("../../../skills/noema-ade/references/workers.md")),
    ("visual", include_str!("../../../skills/noema-ade/references/visual.md")),
    ("organize", include_str!("../../../skills/noema-ade/references/organize.md")),
];

/// How long a call waits for a page to take it.
const TAKEN: Duration = Duration::from_secs(5);
/// How long a call a page took may run: the longest wait a tool offers, and some.
const LONGEST: Duration = Duration::from_mins(10);
/// The longest call read, in bytes.
const LIMIT: u64 = 1 << 20;

/// One call: the pane it comes from, if it comes from one, and the tool with
/// its arguments.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Call {
    #[serde(default)]
    pub pane: Option<String>,
    pub tool: String,
    #[serde(default)]
    pub args: Value,
    /// Whether a paired phone makes it, through [`Ade::phone`]. No call read
    /// from the socket says so, so no program in a pane can pass for one.
    #[serde(default, skip_deserializing, skip_serializing_if = "std::ops::Not::not")]
    pub phone: bool,
}

/// What a call is answered with: what the tool gives, or why it could not.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Answer {
    Ok(Value),
    Error(String),
}

/// A call waiting for the page, by the number the page answers it by.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Waiting {
    pub id: u64,
    #[serde(flatten)]
    pub call: Call,
}

/// What the page asks of the calls.
#[derive(Debug, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    /// The calls waiting, once there are any or a while has passed.
    Take,
    /// Answers the call numbered `id`.
    Answer {
        id: u64,
        #[serde(flatten)]
        answer: Answer,
    },
    /// Tells how the sessions open in the window stand, for a phone to read:
    /// whenever that changes, and every few seconds while it does not.
    Stand { board: Vec<Standing> },
}

/// The calls waiting for the page, and those it took, until it answers.
#[derive(Default)]
pub(crate) struct Desk {
    waiting: Mutex<VecDeque<Waiting>>,
    came: Condvar,
    answers: Mutex<HashMap<u64, Sender<Answer>>>,
    last: AtomicU64,
}

impl Desk {
    /// Hands `call` to the page and waits for its answer.
    pub(crate) fn relay(&self, call: Call) -> Answer {
        self.relay_within(call, TAKEN)
    }

    fn relay_within(&self, call: Call, taken: Duration) -> Answer {
        let id = self.last.fetch_add(1, Ordering::Relaxed) + 1;
        let (send, answered) = mpsc::channel();
        self.answers.lock().insert(id, send);
        self.waiting.lock().push_back(Waiting { id, call });
        self.came.notify_all();
        if let Ok(answer) = answered.recv_timeout(taken) {
            return answer;
        }
        let untaken = {
            let mut waiting = self.waiting.lock();
            let before = waiting.len();
            waiting.retain(|call| call.id != id);
            waiting.len() < before
        };
        let answer = if untaken {
            Err("No Noema ADE window is open to take this")
        } else {
            answered.recv_timeout(LONGEST).map_err(|_| "Noema ADE's window did not answer")
        };
        self.answers.lock().remove(&id);
        answer.unwrap_or_else(|why| Answer::Error(why.into()))
    }

    /// The calls waiting, once there are any or `wait` has passed.
    pub(crate) fn take(&self, wait: Duration) -> Vec<Waiting> {
        let mut waiting = self.waiting.lock();
        if waiting.is_empty() {
            self.came.wait_for(&mut waiting, wait);
        }
        waiting.drain(..).collect()
    }

    /// Answers the call numbered `id`, unless it gave up waiting.
    pub(crate) fn answer(&self, id: u64, answer: Answer) {
        if let Some(send) = self.answers.lock().remove(&id) {
            let _ = send.send(answer);
        }
    }
}

/// Listens for calls on the socket in `room`, the keepers' folder, for
/// `ade`, unless another ADE on the same store listens there already, and
/// puts ADE's program where a pane's `PATH` finds it.
pub(crate) fn listen(room: &Path, ade: Weak<Ade>) -> Result<()> {
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(room)
        .with_context(|| format!("Make {}", room.display()))?;
    if let Some(store) = room.parent() {
        link_program(&store.join(BIN))?;
        write_skill(store)?;
    }
    let socket = room.join(NAME);
    if UnixStream::connect(&socket).is_ok() {
        eprintln!("Another Noema ADE takes calls at {}", socket.display());
        return Ok(());
    }
    let _ = fs::remove_file(&socket);
    let listener =
        UnixListener::bind(&socket).with_context(|| format!("Listen on {}", socket.display()))?;
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { continue };
            let ade = ade.clone();
            // A call may wait on the person, so each has a thread of its own.
            thread::spawn(move || {
                if let Err(error) = answer(&ade, &stream) {
                    eprintln!("A call to ADE: {error:#}");
                }
            });
        }
    });
    Ok(())
}

/// Reads one call from `stream` and answers it.
fn answer(ade: &Weak<Ade>, stream: &UnixStream) -> Result<()> {
    let mut line = String::new();
    BufReader::new(stream.take(LIMIT)).read_line(&mut line)?;
    let answer = match serde_json::from_str::<Call>(&line) {
        Ok(call) => match ade.upgrade() {
            Some(ade) => ade.relay(call),
            None => Answer::Error("Noema ADE is quitting".into()),
        },
        Err(error) => Answer::Error(format!("Not a call: {error}")),
    };
    let mut reply = serde_json::to_vec(&answer)?;
    reply.push(b'\n');
    let mut stream = stream;
    stream.write_all(&reply)?;
    Ok(())
}

/// Makes `folder` hold `noema-ade`, a link to this very program.
fn link_program(folder: &Path) -> Result<()> {
    let program = env::current_exe()?;
    let link = folder.join(PROGRAM);
    if fs::read_link(&link).is_ok_and(|to| to == program) {
        return Ok(());
    }
    fs::create_dir_all(folder).with_context(|| format!("Make {}", folder.display()))?;
    let _ = fs::remove_file(&link);
    symlink(&program, &link).with_context(|| format!("Link {}", link.display()))
}

/// The skill that teaches an agent the tools, as `noema-ade guide` prints
/// it, or the one of its pages named `page`.
pub fn guide(page: Option<&str>) -> Result<&'static str> {
    let Some(page) = page else { return Ok(SKILL) };
    let named = page_name(page);
    let found = PAGES.iter().find(|(name, _)| *name == named);
    found.map(|(_, text)| *text).with_context(|| {
        format!("The guide has no page `{page}`; it has {}", pages().collect::<Vec<_>>().join(", "))
    })
}

/// The guide's pages, by name.
pub fn pages() -> impl Iterator<Item = &'static str> {
    PAGES.iter().map(|(name, _)| *name)
}

/// The name of the page `page` asks for, which may be given as its file, as
/// `references/visual.md`.
#[must_use]
pub fn page_name(page: &str) -> &str {
    page.trim_start_matches("references/").trim_end_matches(".md")
}

/// The skill beside the store at `store`, or the per-user one, and what it
/// says it is for: its `description`, which tells an agent when to read it.
pub fn skill(store: Option<&Path>) -> Result<(PathBuf, String)> {
    let store = store::path(store)?;
    let path = write_skill(store.parent().context("The store's folder")?)?;
    Ok((path, described(SKILL)))
}

/// The `description` in the front matter of `skill`, on its line or, folded,
/// on the indented lines after it.
pub(crate) fn described(skill: &str) -> String {
    let front = skill.split("---").nth(1).unwrap_or_default();
    let mut lines = front.lines().skip_while(|line| !line.starts_with("description:"));
    let first =
        lines.next().and_then(|line| line.strip_prefix("description:")).unwrap_or_default().trim();
    if !matches!(first, ">" | ">-" | "|" | "|-") {
        return first.to_owned();
    }
    let folded = lines.take_while(|line| line.starts_with(' ')).map(str::trim);
    folded.collect::<Vec<_>>().join(" ")
}

/// Writes the skill and its pages into `folder`, the store's, each unless
/// the folder holds it as it is. Answers where the skill is.
fn write_skill(folder: &Path) -> Result<PathBuf> {
    let skill = folder.join("skills/noema-ade");
    let pages = PAGES.iter().map(|(name, text)| (format!("references/{name}.md"), *text));
    for (name, text) in std::iter::once(("SKILL.md".to_owned(), SKILL)).chain(pages) {
        let path = skill.join(name);
        if fs::read_to_string(&path).is_ok_and(|kept| kept == text) {
            continue;
        }
        let dir = path.parent().context("The skill's folder")?;
        fs::create_dir_all(dir).with_context(|| format!("Make {}", dir.display()))?;
        fs::write(&path, text).with_context(|| format!("Write {}", path.display()))?;
    }
    Ok(skill.join("SKILL.md"))
}

/// ADE's tools as an MCP server an agent starts: this very program, run as
/// `noema-ade mcp`, the same for every agent. It learns its pane from
/// [`PANE`], which the agent hands down from the pane's keeper, and that the
/// agent runs as a `chat`, which draws its task list, from its command line.
pub(crate) fn server(chat: bool) -> Option<(String, &'static [&'static str])> {
    let program = env::current_exe().ok()?;
    let args: &[_] = if chat { &["mcp", "--chat"] } else { &["mcp"] };
    Some((program.to_str()?.to_owned(), args))
}

/// The tool of Antigravity's own through which it calls one of a server's it
/// had to look up, with the server, the tool and its arguments as its input.
pub(crate) const LOOKED_UP: &str = "call_mcp_tool";

/// The tool of ADE's a call is of, and what it was given, by the call's
/// `name` and `input` as its agent tells them. Agents join a server's name to
/// a tool's each in a way of their own: `mcp__ade__show` for Claude Code and
/// Codex, `mcp_ade_show` for Antigravity, `ade_show` for `OpenCode`.
pub(crate) fn called<'a>(name: &'a str, input: &'a Value) -> Option<(&'a str, &'a Value)> {
    let (tool, given) = if name == LOOKED_UP {
        let tool = input["ToolName"].as_str().filter(|_| input["ServerName"] == SERVER)?;
        (tool, &input["Arguments"])
    } else {
        let named = name.strip_prefix("mcp_").unwrap_or(name).trim_start_matches('_');
        (named.strip_prefix(SERVER)?.strip_prefix('_')?.trim_start_matches('_'), input)
    };
    let known = COMMANDS.iter().chain(&ASKING).any(|words| words.replace(' ', "_") == tool);
    known.then_some((tool, given))
}

/// Whether `command` only runs one of ADE's [`COMMANDS`], as `noema-ade show
/// notes.md`, which a chat's agent runs without asking: by the name a pane's
/// `PATH` finds, or by a path to this very program, never a program of
/// another's making that bears its name. Anything a shell would chain, pipe,
/// redirect or substitute makes it another command.
pub(crate) fn ours(command: &str) -> bool {
    let mut words = command.split_whitespace().filter(|word| *word != "--json");
    let program = words.next().unwrap_or_default();
    let asked = words.collect::<Vec<_>>().join(" ");
    (program == PROGRAM || is_this(Path::new(program)))
        && COMMANDS.iter().any(|own| {
            asked.strip_prefix(own).is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
        })
        && !command.contains(['\n', ';', '&', '|', '`', '$', '<', '>', '(', ')'])
}

/// Whether the absolute `path` leads to this very program.
fn is_this(path: &Path) -> bool {
    let this = env::current_exe().and_then(fs::canonicalize);
    path.is_absolute()
        && matches!((fs::canonicalize(path), this), (Ok(path), Ok(this)) if path == this)
}

/// The socket of the ADE a call goes to: the one that opened the pane the
/// caller runs in, else the one of the store at `store`, or the per-user one.
pub fn socket(store: Option<&Path>) -> Result<PathBuf> {
    if let Some(socket) = env::var_os(SOCKET).filter(|value| !value.is_empty()) {
        return Ok(socket.into());
    }
    Ok(store::path(store)?.with_file_name("keep").join(NAME))
}

/// The pane the caller runs in, by its keeper's name, if it runs in one.
#[must_use]
pub fn pane() -> Option<String> {
    env::var(PANE).ok().filter(|name| !name.is_empty())
}

/// Sends `call` to the ADE listening on `socket` and answers what the tool gave.
pub fn call(socket: &Path, call: &Call) -> Result<Value> {
    let stream = UnixStream::connect(socket).map_err(|error| match error.kind() {
        ErrorKind::NotFound | ErrorKind::ConnectionRefused => {
            anyhow!("Noema ADE isn't running, or is too old to take calls")
        }
        ErrorKind::PermissionDenied => {
            anyhow!("A sandbox kept this from reaching Noema ADE: run it again outside the sandbox")
        }
        _ => anyhow!(error).context(format!("Reach {}", socket.display())),
    })?;
    let mut line = serde_json::to_vec(call)?;
    line.push(b'\n');
    (&stream).write_all(&line)?;
    let mut reply = String::new();
    BufReader::new(&stream).read_line(&mut reply)?;
    if reply.is_empty() {
        bail!("Noema ADE closed the call");
    }
    match serde_json::from_str(&reply).context("Read ADE's answer")? {
        Answer::Ok(value) => Ok(value),
        Answer::Error(why) => bail!(why),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use serde_json::json;

    use super::*;

    fn show() -> Call {
        Call {
            pane: Some("p".into()),
            tool: "show".into(),
            args: json!({ "path": "a.rs" }),
            phone: false,
        }
    }

    #[test]
    fn the_skill_tells_what_it_is_for() {
        let about = described(SKILL);
        assert!(about.starts_with("Work inside Noema ADE"));
        // The longest a skill's description may be, by the open format every agent reads.
        assert!(about.chars().count() <= 1024, "{}", about.chars().count());
        let folded = "---\nname: x\ndescription: >-\n  One\n  two.\nmore: y\n---\nBody";
        assert_eq!(described(folded), "One two.");
    }

    #[test]
    fn the_skill_names_each_of_its_pages_and_the_folder_holds_them() -> Result<()> {
        let kept = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills/noema-ade/references");
        let mut files: Vec<_> = fs::read_dir(kept)?
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .collect();
        files.sort();
        let mut pages: Vec<_> = PAGES.iter().map(|(name, _)| format!("{name}.md")).collect();
        pages.sort();
        assert_eq!(files, pages);
        for (name, text) in PAGES {
            assert!(
                SKILL.contains(&format!("| `{name}` |")),
                "the skill's table leaves out {name}"
            );
            assert_eq!(guide(Some(name))?, text);
            assert_eq!(guide(Some(&format!("references/{name}.md")))?, text);
        }
        let Err(missing) = guide(Some("rockets")) else { bail!("a page that is not there") };
        assert!(
            missing
                .to_string()
                .ends_with("it has preview, panes, sessions, workers, visual, organize")
        );
        let store = tempfile::tempdir()?;
        let skill = write_skill(store.path())?;
        assert_eq!(fs::read_to_string(&skill)?, SKILL);
        assert_eq!(
            fs::read_to_string(skill.with_file_name("references/panes.md"))?,
            guide(Some("panes"))?
        );
        Ok(())
    }

    #[test]
    fn only_a_plain_run_of_ade_is_its_own() -> Result<()> {
        assert!(ours("noema-ade show notes.md --line 3"));
        assert!(ours("noema-ade --json pane list"));
        let this = env::current_exe()?;
        assert!(ours(&format!("{} session list", this.display())));
        assert!(ours("noema-ade domain list"));
        let others = [
            "noema-ade show a; rm b",
            "noema-ade show $(cat x)",
            "noema-ade show a > b",
            "noema-ade routine add",
            "noema-ade domain delete Work",
            "noema-ade domain",
            "noema-ade showing",
            "noema-ade monitor --host example.com",
            "noema-ade --store x.db pane list",
            "noema-ade",
            "/tmp/made/noema-ade pane list",
            "./noema-ade pane list",
            "ls",
            "",
        ];
        for other in others {
            assert!(!ours(other), "{other}");
        }
        Ok(())
    }

    #[test]
    fn a_tool_of_ades_is_known_by_each_agents_name_for_it() {
        let given = json!({ "pane": "site" });
        for name in ["mcp__ade__pane_read", "mcp_ade_pane_read", "ade_pane_read"] {
            assert_eq!(called(name, &given), Some(("pane_read", &given)), "{name}");
        }
        let through = json!({ "ServerName": SERVER, "ToolName": "pane_read", "Arguments": given });
        assert_eq!(called(LOOKED_UP, &through), Some(("pane_read", &given)));
        // The name tells it, not what a call of another tool was given.
        let elsewhere = json!({ "ServerName": "docs", "ToolName": "pane_read" });
        for (name, input) in [
            (LOOKED_UP, &elsewhere),
            (LOOKED_UP, &given),
            ("run_command", &through),
            ("mcp__docs__pane_read", &through),
            ("mcp__ade__rockets", &given),
            ("mcp__ade2__pane_read", &given),
            ("adept_pane_read", &given),
            ("pane_read", &given),
            ("", &given),
        ] {
            assert_eq!(called(name, input), None, "{name}");
        }
    }

    #[test]
    fn a_call_the_page_takes_is_answered_with_what_it_says() {
        let desk = Arc::new(Desk::default());
        let page = Arc::clone(&desk);
        thread::spawn(move || {
            let taken = page.take(Duration::from_secs(5));
            assert_eq!(taken, [Waiting { id: 1, call: show() }]);
            page.answer(1, Answer::Ok(json!({ "shown": true })));
        });
        assert_eq!(desk.relay(show()), Answer::Ok(json!({ "shown": true })));
    }

    #[test]
    fn a_call_no_page_takes_says_no_window_is_open() {
        let desk = Desk::default();
        let answer = desk.relay_within(show(), Duration::from_millis(50));
        assert_eq!(answer, Answer::Error("No Noema ADE window is open to take this".into()));
        // It is no longer waiting, so a page that comes later does not take it.
        assert!(desk.take(Duration::ZERO).is_empty());
        assert!(desk.answers.lock().is_empty());
    }

    #[test]
    fn a_call_taken_late_still_waits_for_its_answer() {
        let desk = Arc::new(Desk::default());
        let page = Arc::clone(&desk);
        thread::spawn(move || {
            let taken = page.take(Duration::from_secs(5));
            thread::sleep(Duration::from_millis(100));
            page.answer(taken[0].id, Answer::Error("No pane is named p".into()));
        });
        let answer = desk.relay_within(show(), Duration::from_millis(20));
        assert_eq!(answer, Answer::Error("No pane is named p".into()));
    }

    #[test]
    fn a_call_and_its_answer_cross_the_socket_as_lines() -> Result<()> {
        let room = tempfile::tempdir()?;
        let socket = room.path().join(NAME);
        let listener = UnixListener::bind(&socket)?;
        thread::spawn(move || -> Result<()> {
            let (stream, _) = listener.accept()?;
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line)?;
            let call: Call = serde_json::from_str(&line)?;
            assert_eq!(call, show());
            (&stream).write_all(b"{\"ok\":{\"shown\":true}}\n")?;
            Ok(())
        });
        assert_eq!(super::call(&socket, &show())?, json!({ "shown": true }));
        let Err(missing) = super::call(&room.path().join("gone.sock"), &show()) else {
            bail!("a call with no ADE to answer it was answered");
        };
        assert_eq!(missing.to_string(), "Noema ADE isn't running, or is too old to take calls");
        Ok(())
    }
}
