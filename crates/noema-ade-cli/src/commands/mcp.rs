//! `noema-ade mcp`: ADE's tools served to an agent over the Model Context
//! Protocol, as lines of JSON-RPC on standard input and output.
//!
//! Each tool is one of the commands in [`TOOLS`], named by its words joined
//! with `_`: it is described by that command's text and arguments, and a call
//! is parsed as the command line parses the command, then answered as the
//! command answers. A call may wait, so each runs on a thread of its own, and
//! the answers go out a line at a time.

use std::{
    any::TypeId,
    io::{self, BufRead, Write},
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
};

use anyhow::{Context, Result, bail};
use clap::{CommandFactory, Parser};
use parking_lot::Mutex;
use serde_json::{Map, Value, json};

use noema_ade_core::{control, files};

use crate::{
    Cli, Command,
    tools::{self, TOOLS},
};

/// The versions of the protocol spoken, newest first.
const VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// The tools that change more than what the window shows.
const ACTING: [&str; 6] =
    ["preview_start", "preview_stop", "pane_send", "pane_open", "session_send", "session_start"];

/// The marks that have an agent list a tool to its model from the start, each
/// in the words of an agent that else leaves a server's tools to be looked
/// up, which a model seldom does for tools it has not heard of. Codex reads
/// no mark: its settings tell it.
const FROM_THE_START: [&str; 2] = ["anthropic/alwaysLoad", "antigravity/alwaysLoad"];

type Out = Arc<Mutex<io::Stdout>>;

/// Serves the tools until the agent closes standard input. Calls come from
/// the pane `pane`, if the agent runs in one. The tools are the same for
/// every agent, but `plan` is offered only to one that runs as a `chat`: a
/// terminal shows the task list its agent draws there itself.
pub fn run(store: Option<&Path>, pane: Option<&str>, chat: bool) -> Result<()> {
    let out: Out = Arc::new(Mutex::new(io::stdout()));
    let (store, pane) = (store.map(Path::to_path_buf), pane.map(str::to_owned));
    // Whether the agent has been given the guide's page on drawing, or told of it.
    let taught = Arc::new(AtomicBool::new(false));
    for line in io::stdin().lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
            fail(&out, &Value::Null, -32700, "Parse error");
            continue;
        };
        // A notification, as `notifications/initialized` or a cancellation, wants no answer.
        let Some(id) = message.get("id").cloned() else { continue };
        let params = message.get("params").cloned().unwrap_or(Value::Null);
        match message["method"].as_str().unwrap_or_default() {
            "initialize" => answer(&out, &id, &initialize(store.as_deref(), &params)),
            "ping" => answer(&out, &id, &json!({})),
            "tools/list" => answer(&out, &id, &json!({ "tools": list(chat) })),
            "tools/call" => {
                let (out, store, pane) = (Arc::clone(&out), store.clone(), pane.clone());
                let taught = Arc::clone(&taught);
                thread::spawn(move || {
                    let from = Caller { store: store.as_deref(), pane: pane.as_deref(), chat };
                    answer(&out, &id, &called(&from, &taught, &params));
                });
            }
            method => fail(&out, &id, -32601, &format!("No method `{method}`")),
        }
    }
    Ok(())
}

fn answer(out: &Out, id: &Value, result: &Value) {
    send(out, &json!({ "jsonrpc": "2.0", "id": id, "result": result }));
}

fn fail(out: &Out, id: &Value, code: i32, message: &str) {
    send(
        out,
        &json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }),
    );
}

fn send(out: &Out, message: &Value) {
    let mut out = out.lock();
    let _ = writeln!(out, "{message}");
    let _ = out.flush();
}

/// What the server tells of itself: its version, and, as its instructions,
/// what the skill that teaches its tools is for and where it is.
fn initialize(store: Option<&Path>, params: &Value) -> Value {
    let asked = params["protocolVersion"].as_str().unwrap_or_default();
    let version = VERSIONS.iter().find(|version| **version == asked).unwrap_or(&VERSIONS[0]);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": {} },
        "serverInfo": { "name": "noema-ade", "title": "Noema ADE", "version": env!("CARGO_PKG_VERSION") },
        "instructions": instructions(store),
    })
}

fn instructions(store: Option<&Path>) -> String {
    match control::skill(store) {
        // On one line, what to do first: Codex may show its model the start of the first alone.
        // `guide` comes before the file, as an agent may ask to read one outside its folder.
        Ok((path, about)) => {
            format!("Call `guide` before first use, or read the skill {}. {about}", path.display())
        }
        Err(error) => format!("{error:#}"),
    }
}

/// The name of the tool `words` run.
fn name(words: &[&str]) -> String {
    words.join("_")
}

/// The command `words` run, among ADE's own.
fn command(words: &[&str]) -> Result<clap::Command> {
    let mut command = Cli::command();
    command.build();
    for word in words {
        command = command
            .find_subcommand(word)
            .cloned()
            .with_context(|| format!("No command `{word}`"))?;
    }
    Ok(command)
}

/// The arguments of `command` a tool takes: those of its own, as global ones,
/// such as `--store`, are the caller's to choose.
fn arguments(command: &clap::Command) -> impl Iterator<Item = &clap::Arg> {
    command
        .get_arguments()
        .filter(|arg| !arg.is_global_set() && !matches!(arg.get_id().as_str(), "help" | "version"))
}

/// Whether `arg` takes a whole number.
fn counts(arg: &clap::Arg) -> bool {
    let kind = arg.get_value_parser().type_id();
    [TypeId::of::<u64>(), TypeId::of::<usize>(), TypeId::of::<u32>()]
        .iter()
        .any(|number| kind == *number)
}

/// Whether `arg` takes a value each time it is given.
fn many(arg: &clap::Arg) -> bool {
    matches!(arg.get_action(), clap::ArgAction::Append)
}

/// Every tool, described by its command, `plan` among them in a `chat`.
fn list(chat: bool) -> Vec<Value> {
    TOOLS
        .iter()
        .filter(|words| chat || words[..] != ["plan"])
        .filter_map(|words| {
            let command = command(words).ok()?;
            let (mut properties, mut required) = (Map::new(), Vec::new());
            for arg in arguments(&command) {
                let id = arg.get_id().as_str();
                properties.insert(id.into(), property(arg));
                if arg.is_required_set() {
                    required.push(id);
                }
            }
            let name = name(words);
            let about = command.get_long_about().or(command.get_about()).map(ToString::to_string);
            let acts = ACTING.contains(&name.as_str());
            Some(json!({
                "name": name,
                "description": about.unwrap_or_default(),
                "inputSchema": { "type": "object", "properties": properties, "required": required },
                "annotations": { "readOnlyHint": !acts, "destructiveHint": name == "preview_stop", "openWorldHint": false },
                "_meta": FROM_THE_START.iter().map(|key| ((*key).to_owned(), json!(true))).collect::<Map<_, _>>(),
            }))
        })
        .collect()
}

/// The schema of an argument: its kind, its help and its default.
fn property(arg: &clap::Arg) -> Value {
    let kind = if !arg.get_action().takes_values() {
        "boolean"
    } else if counts(arg) {
        "integer"
    } else {
        "string"
    };
    let mut property = if many(arg) {
        json!({ "type": "array", "items": { "type": kind } })
    } else {
        json!({ "type": kind })
    };
    if let Some(help) = arg.get_help() {
        property["description"] = json!(help.to_string());
    }
    if let [default] = arg.get_default_values() {
        let default = default.to_string_lossy();
        property["default"] =
            if kind == "integer" { json!(default.parse::<u64>().ok()) } else { json!(default) };
    }
    property
}

/// Where the calls come from: the store and the pane of the agent, and
/// whether it runs as a chat.
#[derive(Clone, Copy)]
struct Caller<'a> {
    store: Option<&'a Path>,
    pane: Option<&'a str>,
    chat: bool,
}

/// Answers a call of a tool: what it gives, or why it could not. An agent
/// not yet `taught` to draw is told of the guide's page with its first
/// visual, once.
fn called(from: &Caller, taught: &AtomicBool, params: &Value) -> Value {
    let result = run_tool(from, taught, params);
    let (text, failed) = match &result {
        Ok(answer) => (tools::text(answer), false),
        Err(error) => (format!("{error:#}"), true),
    };
    let mut content = vec![json!({ "type": "text", "text": text.trim_end() })];
    // A screenshot goes as a picture the agent sees, not only as its file.
    let picture = result.as_ref().ok().and_then(|answer| answer["picture"].as_str());
    if let Some(bytes) = picture.and_then(|path| std::fs::read(path).ok()) {
        content.push(
            json!({ "type": "image", "data": files::base64(&bytes), "mimeType": "image/png" }),
        );
    }
    json!({ "content": content, "isError": failed })
}

fn run_tool(from: &Caller, taught: &AtomicBool, params: &Value) -> Result<Value> {
    let asked = params["name"].as_str().unwrap_or_default();
    let words = TOOLS
        .iter()
        .find(|words| name(words) == asked)
        .with_context(|| format!("No tool `{asked}`"))?;
    let given = match &params["arguments"] {
        Value::Object(given) => given.clone(),
        Value::Null => Map::new(),
        _ => bail!("The arguments are not an object"),
    };
    let line = command_line(words, &command(words)?, &given)?;
    let cli =
        Cli::try_parse_from(line).map_err(|error| anyhow::anyhow!(error.render().to_string()))?;
    let command = cli.command.context("No command")?;
    let knows = match &command {
        Command::Guide { page: Some(page) } if control::page_name(page) == "visual" => {
            taught.store(true, Ordering::Relaxed);
            true
        }
        Command::Visual(_) => taught.swap(true, Ordering::Relaxed),
        _ => true,
    };
    tools::drawn(&command, from.chat, knows)
        .unwrap_or_else(|| tools::answer(from.store, from.pane, command))
}

/// The command line that runs the tool `words` with the arguments given:
/// its options first, each as `--name=value`, then `--`, so no value is read
/// as an option, then the values that go by place, in their order.
fn command_line(
    words: &[&str],
    command: &clap::Command,
    given: &Map<String, Value>,
) -> Result<Vec<String>> {
    let mut line: Vec<String> =
        ["noema-ade"].iter().chain(words).map(ToString::to_string).collect();
    let mut placed = Vec::new();
    let known: Vec<_> = arguments(command).collect();
    for (key, value) in given {
        let arg = known
            .iter()
            .find(|arg| arg.get_id().as_str() == key)
            .with_context(|| format!("No argument `{key}`"))?;
        // An option goes with its value as one word, so a value led by `-` stays a value.
        let long = arg.get_long().unwrap_or(key);
        let text = |value: &Value| match value {
            Value::String(text) => Ok(text.clone()),
            Value::Bool(_) | Value::Number(_) => Ok(value.to_string()),
            _ => bail!("`{key}` takes one value"),
        };
        let value = match value {
            Value::Null => continue,
            Value::Array(values) if many(arg) => {
                for value in values {
                    line.push(format!("--{long}={}", text(value)?));
                }
                continue;
            }
            value => text(value)?,
        };
        if arg.is_positional() {
            placed.push((arg.get_index().unwrap_or_default(), value));
        } else if !arg.get_action().takes_values() {
            if value == "true" {
                line.push(format!("--{long}"));
            }
        } else {
            line.push(format!("--{long}={value}"));
        }
    }
    placed.sort_by_key(|(at, _)| *at);
    line.push("--".into());
    line.extend(placed.into_iter().map(|(_, value)| value));
    Ok(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool(name: &str) -> Value {
        list(true).into_iter().find(|tool| tool["name"] == name).unwrap_or_default()
    }

    #[test]
    fn every_tool_is_described_by_its_command() {
        assert_eq!(list(true).len(), TOOLS.len());
        // Only a chat draws a task list, whichever agent it runs.
        assert!(!list(false).iter().any(|tool| tool["name"] == "plan"));
        assert_eq!(list(false).len(), TOOLS.len() - 1);
        let plan = &tool("plan")["inputSchema"];
        assert_eq!(plan["required"], json!(["steps"]));
        assert_eq!(plan["properties"]["steps"]["items"]["type"], "string");
        assert_eq!(plan["properties"]["now"]["default"], 1);
        // A chat runs each without asking, as one of ADE's own commands, but those that act for the person elsewhere.
        assert!(TOOLS.iter().all(|words| {
            let name = words.join(" ");
            control::COMMANDS.contains(&name.as_str()) != control::ASKING.contains(&name.as_str())
        }));
        let show = tool("show");
        assert!(
            show["description"]
                .as_str()
                .is_some_and(|about| about.starts_with("Show a file at a line"))
        );
        assert_eq!(show["inputSchema"]["properties"]["focus"]["type"], "boolean");
        assert_eq!(show["inputSchema"]["properties"]["path"]["type"], "string");
        assert!(show["inputSchema"]["properties"].get("store").is_none());
        let wait = tool("pane_wait");
        assert_eq!(wait["inputSchema"]["required"], json!(["pane"]));
        assert_eq!(
            wait["inputSchema"]["properties"]["timeout"],
            json!({ "type": "integer", "description": "The longest to wait, in seconds", "default": 120 })
        );
        assert_eq!(tool("recap")["inputSchema"]["properties"]["replies"]["type"], "array");
        assert_eq!(tool("pane_send")["annotations"]["readOnlyHint"], false);
        assert_eq!(tool("session_read")["annotations"]["readOnlyHint"], true);
        // The guide's page is its to leave out, and its description names each, so a page is known of unread.
        let guide = tool("guide");
        assert_eq!(guide["inputSchema"]["properties"]["page"]["type"], "string");
        assert_eq!(guide["inputSchema"]["required"], json!([]));
        for page in control::pages() {
            let named = format!("`{page}`");
            for told in
                [&guide["description"], &guide["inputSchema"]["properties"]["page"]["description"]]
            {
                assert!(told.as_str().is_some_and(|told| told.contains(&named)), "{page}: {told}");
            }
        }
        // A tool whose job has a page says so, as few agents read the guide unasked.
        for (name, page) in [
            ("visual", "visual"),
            ("page", "preview"),
            ("preview_start", "preview"),
            ("pane_send", "panes"),
            ("session_start", "workers"),
        ] {
            let told = tool(name)["description"].as_str().unwrap_or_default().to_owned();
            assert!(told.contains(&format!("guide's `{page}` page")), "{name}: {told}");
        }
        assert_eq!(tool("session_wait")["inputSchema"]["required"], json!(["session"]));
        assert_eq!(tool("session_start")["inputSchema"]["required"], json!(["prompt"]));
        assert_eq!(tool("session_send")["annotations"]["readOnlyHint"], false);
        // Each agent that would leave a tool to be looked up is told, in its own word, not to.
        for tool in list(false) {
            assert!(FROM_THE_START.iter().all(|mark| tool["_meta"][*mark] == true), "{tool}");
        }
    }

    #[test]
    fn what_a_chat_draws_is_said_to_show_only_where_it_does() {
        let taught = AtomicBool::new(true);
        let call = |chat: bool, name: &str, given: Value| {
            let from = Caller { store: None, pane: None, chat };
            let answer = called(&from, &taught, &json!({ "name": name, "arguments": given }));
            let text = answer["content"][0]["text"].as_str().unwrap_or_default().to_owned();
            (answer["isError"] == true, text)
        };
        // A plan is answered with the step in hand, which must be one of its own.
        let plan = |now: usize| {
            call(true, "plan", json!({ "steps": ["Look around", "- Fix it"], "now": now }))
        };
        assert_eq!(plan(2), (false, "Shown. Step 2 of 2 in hand: - Fix it".into()));
        assert!([0, 3].map(plan).iter().all(|(refused, _)| *refused));
        let drawn =
            [("visual", json!({ "code": "<svg/>" })), ("recap", json!({ "recap": "Done" }))];
        for (name, given) in drawn {
            let (refused, chat) = call(true, name, given.clone());
            assert!(!refused && chat.contains("in the chat"), "{chat}");
            let (refused, terminal) = call(false, name, given);
            assert!(!refused && terminal.contains("say it in your answer too"), "{terminal}");
        }
        // An agent that has not asked for the page on drawing is told of it with its first visual, once.
        let from = Caller { store: None, pane: None, chat: true };
        let draw = |taught: &AtomicBool| {
            let asked = json!({ "name": "visual", "arguments": { "code": "<svg/>" } });
            called(&from, taught, &asked)["content"][0]["text"].as_str().map(str::to_owned)
        };
        let untaught = AtomicBool::new(false);
        assert!(draw(&untaught).is_some_and(|told| told.contains("the guide's `visual` page")));
        assert_eq!(draw(&untaught).as_deref(), Some("Drawn in the chat."));
        let reads = AtomicBool::new(false);
        let page = json!({ "name": "guide", "arguments": { "page": "references/visual.md" } });
        assert_eq!(called(&from, &reads, &page)["isError"], false);
        assert_eq!(draw(&reads).as_deref(), Some("Drawn in the chat."));
        // None is a command a person or a script gets anything of.
        for line in [&["plan", "--step=Look"][..], &["recap", "Done"], &["visual", "<svg/>"]] {
            let parsed = Cli::try_parse_from([&["noema-ade"], line].concat());
            let command = parsed.ok().and_then(|cli| cli.command);
            let Some(command) = command else { panic!("{line:?}") };
            let Err(why) = tools::answer(None, None, command) else { panic!("{line:?}") };
            assert!(why.to_string().contains("say it in your answer instead"), "{why}");
        }
    }

    #[test]
    fn a_call_reads_as_the_command_line_would_and_values_stay_values() -> Result<()> {
        let words = ["pane", "send"];
        let given = json!({ "pane": "site", "text": "-rf", "no_return": true });
        let Value::Object(given) = given else { bail!("an object") };
        let line = command_line(&words, &command(&words)?, &given)?;
        assert_eq!(line, ["noema-ade", "pane", "send", "--no-return", "--", "site", "-rf"]);
        let cli = Cli::try_parse_from(line)?;
        let Some(crate::Command::Pane(tools::PaneCommand::Send(send))) = cli.command else {
            bail!("pane send")
        };
        assert_eq!((send.pane.as_str(), send.text.as_str(), send.no_return), ("site", "-rf", true));
        // An option's value led by `-` stays its value.
        let words = ["pane", "wait"];
        let Value::Object(given) = json!({ "pane": "site", "text": "-x" }) else {
            bail!("an object")
        };
        let line = command_line(&words, &command(&words)?, &given)?;
        let Some(crate::Command::Pane(tools::PaneCommand::Wait(wait))) =
            Cli::try_parse_from(line)?.command
        else {
            bail!("pane wait")
        };
        assert_eq!(wait.text.as_deref(), Some("-x"));
        let words = ["recap"];
        let Value::Object(given) = json!({ "recap": "Done", "replies": ["Ship it", "-n"] }) else {
            bail!("an object")
        };
        let line = command_line(&words, &command(&words)?, &given)?;
        let Some(crate::Command::Recap(recap)) = Cli::try_parse_from(line)?.command else {
            bail!("recap")
        };
        assert_eq!(
            (recap.recap.as_str(), recap.replies),
            ("Done", vec!["Ship it".to_owned(), "-n".to_owned()])
        );
        let words = ["pane", "send"];
        let Value::Object(wrong) = json!({ "colour": "red" }) else { bail!("an object") };
        assert!(command_line(&words, &command(&words)?, &wrong).is_err());
        Ok(())
    }

    #[test]
    fn the_server_names_its_version_and_skill_and_refuses_what_it_does_not_know() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = dir.path().join("deck.db");
        let known = initialize(Some(&store), &json!({ "protocolVersion": "2025-06-18" }));
        assert_eq!(known["protocolVersion"], "2025-06-18");
        // The instructions are how to read the skill, then its description, on one line.
        let skill = dir.path().join("skills/noema-ade/SKILL.md");
        let told = known["instructions"].as_str().unwrap_or_default();
        assert!(
            told.starts_with("Call `guide` before first use")
                && told.contains(&format!("read the skill {}. ", skill.display()))
                && told.contains(" Work inside Noema ADE")
                && !told.contains('\n'),
            "{told}"
        );
        assert!(std::fs::read_to_string(&skill)?.starts_with("---\nname: noema-ade"));
        assert_eq!(
            initialize(Some(&store), &json!({ "protocolVersion": "1999-01-01" }))["protocolVersion"],
            VERSIONS[0]
        );
        // The guide and each of its pages are a call away, for an agent that cannot read the file.
        let from = Caller { store: None, pane: None, chat: true };
        let taught = AtomicBool::new(false);
        let call = |asked: Value| called(&from, &taught, &asked);
        let page = call(json!({ "name": "guide", "arguments": { "page": "panes" } }));
        assert_eq!(page["isError"], false);
        assert!(
            page["content"][0]["text"].as_str().is_some_and(|text| text.starts_with("# Panes"))
        );
        let whole = call(json!({ "name": "guide" }));
        assert!(whole["content"][0]["text"].as_str().is_some_and(|text| text.contains("## Pages")));
        let failed = call(json!({ "name": "launch_rockets", "arguments": {} }));
        assert_eq!(failed["isError"], true);
        assert_eq!(failed["content"][0]["text"], "No tool `launch_rockets`");
        Ok(())
    }
}
