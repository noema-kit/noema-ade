//! The MCP servers installed for the agents on this Mac. Each agent keeps
//! its own in its settings, which Settings reads into one table: a row for
//! each server and a column for each agent. A server is installed for an
//! agent, or removed, by the agent's own command, so its settings stay as it
//! writes them, and ADE keeps no list of its own.
//!
//! | Agent | Its servers | Its command |
//! | --- | --- | --- |
//! | Claude Code | `mcpServers` of `.claude.json` | `claude mcp add-json --scope user`, `claude mcp remove --scope user` |
//! | Codex | `mcp_servers` of `config.toml` | `codex mcp add`, `codex mcp remove` |
//! | Antigravity | `mcpServers` of `mcp_config.json` | `agy mcp add`, `agy mcp remove` |
//!
//! A server's variables and headers, which often hold a key, go from one
//! agent's settings to another's command, and never to the page. What else
//! an agent keeps for a server, as the folder it starts in or its tools'
//! approvals, no command writes: the page is told its keys, to ask before a
//! removal that loses them.

use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    process::{Command, Stdio},
};

use anyhow::{Context, Result, bail, ensure};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    agent::{Agent, antigravity, claude, codex},
    control,
    pane::login_environment,
};

/// Names with their values: a program's variables, or an address's headers.
type Pairs = BTreeMap<String, String>;

/// A server as an agent's settings have it.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Server {
    /// What the agents call it, in the names of its tools.
    name: String,
    run: Run,
}

/// What runs a server.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Run {
    /// A program, with its arguments and the variables it starts with.
    Program { program: String, args: Vec<String>, env: Pairs },
    /// One reached over HTTP at an address, with the headers it is sent.
    Address { url: String, headers: Pairs },
}

/// A server as Settings lists it.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Listed {
    pub name: String,
    /// What runs it: its command, or its address.
    pub runs: String,
    /// The agents it is installed for.
    pub agents: BTreeMap<Agent, Has>,
}

/// How an agent has a server.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Has {
    /// Whether the agent's own settings turn it off.
    pub off: bool,
    /// The keys of what the agent keeps for it that its command does not
    /// write, which do not come back once the server is removed.
    pub own: Vec<String>,
}

/// The keys of a server's entry that an agent's command writes, or that say
/// nothing of how it runs. Codex's command writes no headers.
const WRITTEN: [&str; 10] = [
    "command",
    "args",
    "env",
    "url",
    "serverUrl",
    "headers",
    "type",
    "description",
    "enabled",
    "disabled",
];

/// What Settings asks about servers. Every request is answered with the
/// servers as they then are.
#[derive(Debug, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    List,
    /// Install a new server for every agent: `run` is its address, or its
    /// command as a shell takes one, the variables it starts with first.
    Add {
        name: String,
        run: String,
    },
    /// Install for `agent` a server another agent has.
    Install {
        name: String,
        agent: Agent,
    },
    Remove {
        name: String,
        agent: Agent,
    },
}

/// The servers taken from an agent since ADE started. Settings lists them
/// still, so one removed from the last agent that had it is put back by the
/// switch that removed it.
static HELD: Mutex<Vec<Server>> = Mutex::new(Vec::new());

/// Answers `request`.
pub fn answer(request: Request) -> Result<Vec<Listed>> {
    match request {
        Request::List => {}
        Request::Add { name, run: line } => {
            let server = typed(&name, &line)?;
            ensure!(known(&server.name).is_none(), "{} is installed already", server.name);
            // An agent that is not on this Mac takes none, and the others still do.
            let took = Agent::READ.map(|agent| install(agent, &server));
            if took.iter().all(Result::is_err) {
                took.into_iter().collect::<Result<()>>()?;
            }
        }
        Request::Install { name, agent } => {
            let server = known(&name).with_context(|| format!("{name} is no longer there"))?;
            install(agent, &server)?;
        }
        Request::Remove { name, agent } => {
            let had = installed(agent).into_iter().find(|(server, _)| server.name == name);
            let (server, _) = had.with_context(|| format!("{name} is not installed there"))?;
            run(agent, &removes(agent, &name))?;
            let mut held = HELD.lock();
            held.retain(|other| other.name != name);
            held.push(server);
        }
    }
    Ok(listed(everywhere(), &HELD.lock()))
}

/// Every server in an agent's settings, with the agent and how it has it.
fn everywhere() -> impl Iterator<Item = (Agent, Server, Has)> {
    Agent::READ.into_iter().flat_map(|agent| {
        installed(agent).into_iter().map(move |(server, has)| (agent, server, has))
    })
}

/// The server called `name`, as the first agent that has it does, else as
/// the last agent that had it did.
fn known(name: &str) -> Option<Server> {
    let installed = everywhere().map(|(_, server, _)| server).find(|server| server.name == name);
    installed.or_else(|| HELD.lock().iter().find(|server| server.name == name).cloned())
}

/// The rows of `found`, the servers of every agent, by name, then those of
/// `held` that no agent has. A server two agents have differently is told
/// as the first has it.
fn listed(found: impl Iterator<Item = (Agent, Server, Has)>, held: &[Server]) -> Vec<Listed> {
    let mut rows: BTreeMap<String, Listed> = BTreeMap::new();
    let row = |server: &Server| Listed {
        name: server.name.clone(),
        runs: server.run.told(),
        agents: BTreeMap::new(),
    };
    for (agent, server, has) in found {
        rows.entry(server.name.clone()).or_insert_with(|| row(&server)).agents.insert(agent, has);
    }
    for server in held {
        rows.entry(server.name.clone()).or_insert_with(|| row(server));
    }
    rows.into_values().collect()
}

impl Run {
    /// As a person reads it: the command without its variables, or the
    /// address without its headers and its query, where a key may ride.
    fn told(&self) -> String {
        match self {
            Self::Program { program, args, .. } => {
                shell_words::join(std::iter::once(program).chain(args))
            }
            Self::Address { url, .. } => url.split('?').next().unwrap_or(url).to_owned(),
        }
    }
}

/// The server a person wrote in Settings as `name` and `line`.
fn typed(name: &str, line: &str) -> Result<Server> {
    let (name, line) = (name.trim(), line.trim());
    ensure!(!name.is_empty(), "Name the server");
    ensure!(!line.is_empty(), "Give {name} a command or an address");
    // It becomes part of each tool's name, and a key in Codex's settings.
    let plain = name.chars().all(|letter| letter.is_ascii_alphanumeric() || "-_".contains(letter));
    ensure!(plain, "A server's name takes letters, digits, - and _: {name}");
    ensure!(name != control::SERVER, "`{name}` is the name of ADE's own tools");
    let run = if ["http://", "https://"].iter().any(|scheme| line.starts_with(scheme)) {
        Run::Address { url: line.to_owned(), headers: Pairs::new() }
    } else {
        let words = shell_words::split(line).with_context(|| format!("Read `{line}`"))?;
        let variable = |word: &String| {
            let (name, value) = word.split_once('=')?;
            let named = !name.is_empty()
                && name.chars().all(|letter| letter.is_ascii_alphanumeric() || letter == '_');
            named.then(|| (name.to_owned(), value.to_owned()))
        };
        let env: Vec<_> = words.iter().map_while(variable).collect();
        let mut words = words.into_iter().skip(env.len());
        let program = words.next().with_context(|| format!("Give {name} a command"))?;
        Run::Program { program, args: words.collect(), env: env.into_iter().collect() }
    };
    Ok(Server { name: name.to_owned(), run })
}

/// An agent's settings file, and what it calls its servers there.
fn settings(agent: Agent) -> Option<(PathBuf, &'static str)> {
    Some(match agent {
        Agent::Claude => (claude::state_file().ok()?, "mcpServers"),
        Agent::Codex => (codex::home().ok()?.join("config.toml"), "mcp_servers"),
        Agent::Antigravity => (antigravity::config().ok()?.join("mcp_config.json"), "mcpServers"),
        Agent::Acp => return None,
    })
}

/// The servers `agent` has for every folder. Settings that are not there, or
/// cannot be read, hold none.
fn installed(agent: Agent) -> Vec<(Server, Has)> {
    let Some((file, key)) = settings(agent) else { return Vec::new() };
    let Ok(text) = fs::read_to_string(&file) else { return Vec::new() };
    let settings = if file.extension().is_some_and(|kind| kind == "toml") {
        toml::from_str(&text).unwrap_or_default()
    } else {
        serde_json::from_str(&text).unwrap_or_default()
    };
    read(&settings, key)
}

/// The servers under `key` of an agent's `settings`. The three agents write
/// an entry alike, but for the name of an address and of what turns it off.
fn read(settings: &Value, key: &str) -> Vec<(Server, Has)> {
    let entries = settings[key].as_object().into_iter().flatten();
    let servers = entries.filter_map(|(name, entry)| {
        let pairs = |key: &str| -> Pairs {
            let pairs = entry[key].as_object().into_iter().flatten();
            pairs
                .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned())))
                .collect()
        };
        let run = if let Some(url) = entry["url"].as_str().or(entry["serverUrl"].as_str()) {
            let key = if entry["http_headers"].is_object() { "http_headers" } else { "headers" };
            Run::Address { url: url.to_owned(), headers: pairs(key) }
        } else {
            let args = entry["args"].as_array().into_iter().flatten();
            Run::Program {
                program: entry["command"].as_str()?.to_owned(),
                args: args.filter_map(|arg| arg.as_str().map(str::to_owned)).collect(),
                env: pairs("env"),
            }
        };
        let keys = entry.as_object().into_iter().flat_map(|entry| entry.keys());
        let has = Has {
            off: entry["enabled"] == false || entry["disabled"] == true,
            own: keys.filter(|key| !WRITTEN.contains(&key.as_str())).cloned().collect(),
        };
        Some((Server { name: name.clone(), run }, has))
    });
    servers.collect()
}

/// Installs `server` for `agent`.
fn install(agent: Agent, server: &Server) -> Result<()> {
    run(agent, &adds(agent, server)?)
}

/// What `agent`'s program is given to install `server` for every folder.
fn adds(agent: Agent, server: &Server) -> Result<Vec<String>> {
    let Server { name, run } = server;
    let pairs = |flag: &str, pairs: &Pairs, between: &str| -> Vec<String> {
        let pair = |(name, value)| [flag.to_owned(), format!("{name}{between}{value}")];
        pairs.iter().flat_map(pair).collect()
    };
    let rest: Vec<String> = match (agent, run) {
        (Agent::Claude, Run::Program { program, args, env }) => {
            let entry = json!({ "type": "stdio", "command": program, "args": args, "env": env });
            vec![
                "add-json".into(),
                "--scope".into(),
                "user".into(),
                name.clone(),
                entry.to_string(),
            ]
        }
        (Agent::Claude, Run::Address { url, headers }) => {
            let entry = json!({ "type": "http", "url": url, "headers": headers });
            vec![
                "add-json".into(),
                "--scope".into(),
                "user".into(),
                name.clone(),
                entry.to_string(),
            ]
        }
        (Agent::Codex, Run::Program { program, args, env }) => {
            let command =
                ["--".to_owned(), program.clone()].into_iter().chain(args.iter().cloned());
            ["add".to_owned(), name.clone()]
                .into_iter()
                .chain(pairs("--env", env, "="))
                .chain(command)
                .collect()
        }
        (Agent::Codex, Run::Address { url, headers }) => {
            ensure!(headers.is_empty(), "Codex's `mcp add` takes no headers, which {name} is sent");
            vec!["add".into(), name.clone(), "--url".into(), url.clone()]
        }
        (Agent::Antigravity, Run::Program { program, args, env }) => {
            let command = [name.clone(), "--".to_owned(), program.clone()];
            ["add".to_owned()]
                .into_iter()
                .chain(pairs("--env", env, "="))
                .chain(command)
                .chain(args.iter().cloned())
                .collect()
        }
        (Agent::Antigravity, Run::Address { url, headers }) => ["add".to_owned()]
            .into_iter()
            .chain(pairs("--header", headers, ": "))
            .chain([name.clone(), url.clone()])
            .collect(),
        (Agent::Acp, _) => bail!("An agent named in Settings keeps its servers itself"),
    };
    Ok(std::iter::once("mcp".to_owned()).chain(rest).collect())
}

/// What `agent`'s program is given to remove the server `name`.
fn removes(agent: Agent, name: &str) -> Vec<String> {
    let scope: &[&str] = if agent == Agent::Claude { &["--scope", "user"] } else { &[] };
    ["mcp", "remove"].iter().chain(scope).chain([&name]).map(|&word| word.to_owned()).collect()
}

/// Runs `agent`'s own program with `args`, in the login shell's environment,
/// where a desktop app finds it. What it last printed as it failed is the
/// reason told.
fn run(agent: Agent, args: &[String]) -> Result<()> {
    let program = agent.behaviour().program();
    let program = program.context("An agent named in Settings keeps its servers itself")?;
    let mut command = Command::new(&program);
    command.args(args).stdin(Stdio::null());
    if let Some(environment) = login_environment() {
        command.env_clear().envs(environment.iter().map(|(name, value)| (name, value)));
    }
    let output = command.output().with_context(|| {
        format!("`{program}` is not installed, or not on the login shell's PATH")
    })?;
    if output.status.success() {
        return Ok(());
    }
    let said =
        [output.stderr, output.stdout].map(|said| String::from_utf8_lossy(&said).into_owned());
    let reason =
        said.iter().find_map(|said| said.lines().rev().find(|line| !line.trim().is_empty()));
    bail!(
        "{}",
        reason.map_or_else(|| format!("`{program}` failed"), |reason| reason.trim().to_owned())
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(name: &str, line: &[&str], env: &[(&str, &str)]) -> Server {
        let mut words = line.iter().map(|&word| word.to_owned());
        let env = env.iter().map(|&(name, value)| (name.to_owned(), value.to_owned())).collect();
        let run =
            Run::Program { program: words.next().unwrap_or_default(), args: words.collect(), env };
        Server { name: name.into(), run }
    }

    fn address(name: &str, url: &str, headers: &[(&str, &str)]) -> Server {
        let headers =
            headers.iter().map(|&(name, value)| (name.to_owned(), value.to_owned())).collect();
        Server { name: name.into(), run: Run::Address { url: url.into(), headers } }
    }

    /// How an agent has a server it keeps nothing more for, turned off or not.
    fn has(off: bool) -> Has {
        Has { off, own: Vec::new() }
    }

    #[test]
    fn each_agents_settings_are_read_alike_with_what_it_turned_off_and_keeps_of_its_own()
    -> Result<()> {
        let docs = program("docs", &["npx", "-y", "docs mcp"], &[("KEY", "secret")]);
        let far = address("far", "https://example.com/mcp", &[("X-Key", "secret")]);

        // As `claude mcp add-json`, `codex mcp add` and `agy mcp add` each wrote them.
        let claude = json!({ "mcpServers": {
            "docs": { "type": "stdio", "command": "npx", "args": ["-y", "docs mcp"], "env": { "KEY": "secret" } },
            "far": { "type": "http", "url": "https://example.com/mcp", "headers": { "X-Key": "secret" } },
            "bare": {},
        } });
        assert_eq!(
            read(&claude, "mcpServers"),
            [(docs.clone(), has(false)), (far.clone(), has(false))]
        );

        let codex: Value = toml::from_str(
            "model = \"x\"\n[mcp_servers.docs]\ncommand = \"npx\"\nargs = [\"-y\", \"docs mcp\"]\n\
             enabled = false\ncwd = \"/tmp\"\n[mcp_servers.docs.env]\nKEY = \"secret\"\n\
             [mcp_servers.docs.tools.search]\napproval_mode = \"approve\"\n\
             [mcp_servers.far]\nurl = \"https://example.com/mcp\"\n\
             [mcp_servers.far.http_headers]\nX-Key = \"secret\"\n",
        )?;
        // What its command does not write is told by its keys: the folder a
        // server starts in, its tools' approvals, and the headers of an address.
        let own = |keys: &[&str]| keys.iter().map(|&key| key.to_owned()).collect();
        assert_eq!(
            read(&codex, "mcp_servers"),
            [
                (docs.clone(), Has { off: true, own: own(&["cwd", "tools"]) }),
                (far.clone(), Has { off: false, own: own(&["http_headers"]) })
            ]
        );

        let agy = json!({ "mcpServers": {
            "docs": { "command": "npx", "args": ["-y", "docs mcp"], "env": { "KEY": "secret" }, "disabled": false },
            "far": { "serverUrl": "https://example.com/mcp", "headers": { "X-Key": "secret" }, "disabled": true },
        } });
        assert_eq!(read(&agy, "mcpServers"), [(docs, has(false)), (far, has(true))]);
        assert_eq!(read(&json!({}), "mcpServers"), []);
        Ok(())
    }

    #[test]
    fn a_server_is_installed_and_removed_by_each_agents_own_command() -> Result<()> {
        let docs = program("docs", &["npx", "-y", "docs mcp"], &[("KEY", "secret")]);
        let far = address("far", "https://example.com/mcp", &[("X-Key", "secret")]);
        let words = |args: Vec<String>| args.join(" ");

        let entry =
            r#"{"args":["-y","docs mcp"],"command":"npx","env":{"KEY":"secret"},"type":"stdio"}"#;
        assert_eq!(
            adds(Agent::Claude, &docs)?,
            ["mcp", "add-json", "--scope", "user", "docs", entry]
        );
        let entry =
            r#"{"headers":{"X-Key":"secret"},"type":"http","url":"https://example.com/mcp"}"#;
        assert_eq!(adds(Agent::Claude, &far)?[5], entry);
        assert_eq!(
            adds(Agent::Codex, &docs)?,
            ["mcp", "add", "docs", "--env", "KEY=secret", "--", "npx", "-y", "docs mcp"]
        );
        // Codex's command has no way to say a header.
        assert!(adds(Agent::Codex, &far).is_err());
        let open = address("open", "https://example.com/mcp", &[]);
        assert_eq!(words(adds(Agent::Codex, &open)?), "mcp add open --url https://example.com/mcp");
        assert_eq!(
            adds(Agent::Antigravity, &docs)?,
            ["mcp", "add", "--env", "KEY=secret", "docs", "--", "npx", "-y", "docs mcp"]
        );
        assert_eq!(
            adds(Agent::Antigravity, &far)?,
            ["mcp", "add", "--header", "X-Key: secret", "far", "https://example.com/mcp"]
        );
        assert!(adds(Agent::Acp, &docs).is_err());

        assert_eq!(words(removes(Agent::Claude, "docs")), "mcp remove --scope user docs");
        assert_eq!(words(removes(Agent::Codex, "docs")), "mcp remove docs");
        assert_eq!(words(removes(Agent::Antigravity, "docs")), "mcp remove docs");
        Ok(())
    }

    #[test]
    fn a_server_typed_is_an_address_or_a_command_after_its_variables() -> Result<()> {
        assert_eq!(
            typed(" docs ", " KEY=secret OTHER= npx -y 'docs mcp' A=b ")?,
            program("docs", &["npx", "-y", "docs mcp", "A=b"], &[("KEY", "secret"), ("OTHER", "")])
        );
        assert_eq!(
            typed("far", "https://example.com/mcp")?,
            address("far", "https://example.com/mcp", &[])
        );
        // A variable given twice is one variable, and still no part of the command.
        assert_eq!(
            typed("twice", "KEY=a KEY=b twice-mcp")?,
            program("twice", &["twice-mcp"], &[("KEY", "b")])
        );
        for (name, line) in [
            ("", "x"),
            ("a", ""),
            ("my server", "x"),
            ("a.b", "x"),
            ("ade", "x"),
            ("a", "KEY=only"),
            ("a", "'unclosed"),
        ] {
            assert!(typed(name, line).is_err(), "{name}: {line}");
        }
        Ok(())
    }

    #[test]
    fn the_table_has_a_row_for_each_name_and_keeps_one_no_agent_has_any_more() {
        let docs = program("docs", &["npx", "-y", "docs mcp"], &[("KEY", "secret")]);
        let far = address("far", "https://example.com/mcp?key=secret", &[("X-Key", "secret")]);
        let other = program("docs", &["other"], &[]);
        let found = [
            (Agent::Claude, docs.clone(), has(false)),
            (Agent::Codex, other, has(true)),
            (Agent::Antigravity, far.clone(), has(false)),
        ];
        let gone = program("gone", &["gone-mcp"], &[]);
        let rows = listed(found.into_iter(), &[far, gone]);
        let told: Vec<_> = rows
            .iter()
            .map(|row| {
                (row.name.as_str(), row.runs.as_str(), row.agents.iter().collect::<Vec<_>>())
            })
            .collect();
        // What runs a server is told without the values that may be keys.
        assert_eq!(
            told,
            [
                (
                    "docs",
                    "npx -y 'docs mcp'",
                    vec![(&Agent::Claude, &has(false)), (&Agent::Codex, &has(true))]
                ),
                ("far", "https://example.com/mcp", vec![(&Agent::Antigravity, &has(false))]),
                ("gone", "gone-mcp", vec![]),
            ]
        );
        let page = serde_json::to_string(&rows).unwrap_or_default();
        let agents = r#""agents":{"claude":{"off":false,"own":[]},"codex":{"off":true,"own":[]}}"#;
        assert!(page.contains(agents), "{page}");
        assert!(!page.contains("secret"), "{page}");
    }
}
