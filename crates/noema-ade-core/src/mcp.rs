//! The MCP servers a person lists in Settings. ADE hands those that are on to
//! every agent it starts on this Mac, beside its own tools ([`crate::control`])
//! and the servers the agent has of its own. It writes no agent's settings.
//!
//! | Agent | Handed as |
//! | --- | --- |
//! | Claude Code | An entry of `--mcp-config` |
//! | Codex | `-c mcp_servers.NAME.…`, unless its own settings name the server |
//! | Antigravity as a chat, agents named in Settings | An entry of ACP's `mcpServers` |
//!
//! An agent asks before it uses their tools as it does for its own servers.

use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::control;

/// A server as listed in Settings.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Server {
    /// What the agents call it, in the names of its tools.
    pub name: String,
    /// What runs it: a command, as a shell reads it, or the address of one
    /// reached over HTTP.
    pub run: String,
    /// Whether agents are handed it.
    pub on: bool,
}

impl Server {
    /// Its address, for one reached over HTTP.
    pub(crate) fn url(&self) -> Option<&str> {
        ["http://", "https://"]
            .iter()
            .any(|scheme| self.run.starts_with(scheme))
            .then_some(&self.run)
    }

    /// The program and arguments that run one that is a command: a shell,
    /// so that it is written as the person would type it.
    pub(crate) fn command(&self) -> (&'static str, [&str; 2]) {
        ("/bin/sh", ["-c", &self.run])
    }

    /// As Claude Code's `--mcp-config` and a project's `.mcp.json` have it.
    pub(crate) fn for_claude(&self) -> Value {
        if let Some(url) = self.url() {
            return json!({ "type": "http", "url": url });
        }
        let (command, args) = self.command();
        json!({ "type": "stdio", "command": command, "args": args })
    }

    /// As ACP's `mcpServers` has it. One over HTTP is for an agent that says
    /// it takes those.
    pub(crate) fn for_acp(&self) -> Value {
        if let Some(url) = self.url() {
            return json!({ "type": "http", "name": self.name, "url": url, "headers": [] });
        }
        let (command, args) = self.command();
        json!({ "name": self.name, "command": command, "args": args, "env": [] })
    }
}

/// Those of `servers` that agents are handed.
pub(crate) fn on(servers: &[Server]) -> impl Iterator<Item = &Server> {
    servers.iter().filter(|server| server.on)
}

/// The servers of `listed`, each with a name and what runs it, and no two of
/// one name. A name is letters, digits, `-` and `_`, as it becomes part of
/// each tool's name and of a key in Codex's settings.
pub fn clean(listed: Vec<Server>) -> Result<Vec<Server>> {
    let mut kept: Vec<Server> = Vec::new();
    for Server { name, run, on } in listed {
        let (name, run) = (name.trim().to_owned(), run.trim().to_owned());
        if name.is_empty() && run.is_empty() {
            continue;
        }
        ensure!(!name.is_empty(), "Name the server that `{run}` runs");
        ensure!(!run.is_empty(), "Give {name} a command or an address");
        let plain =
            name.chars().all(|letter| letter.is_ascii_alphanumeric() || "-_".contains(letter));
        ensure!(plain, "A server's name takes letters, digits, - and _: {name}");
        ensure!(name != control::SERVER, "`{name}` is the name of ADE's own tools");
        ensure!(!kept.iter().any(|other| other.name == name), "Two servers are called {name}");
        kept.push(Server { name, run, on });
    }
    Ok(kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server(name: &str, run: &str) -> Server {
        Server { name: name.into(), run: run.into(), on: true }
    }

    #[test]
    fn a_server_is_a_command_for_a_shell_or_an_address_and_names_are_plain_and_kept_once()
    -> Result<()> {
        let docs = server("docs", "FOO=1 npx -y docs-mcp ~/notes");
        assert_eq!(
            docs.for_claude(),
            json!({ "type": "stdio", "command": "/bin/sh", "args": ["-c", "FOO=1 npx -y docs-mcp ~/notes"] })
        );
        assert_eq!(docs.for_acp()["name"], "docs");
        let far = server("far", "https://mcp.example.com/mcp");
        assert_eq!(
            far.for_claude(),
            json!({ "type": "http", "url": "https://mcp.example.com/mcp" })
        );
        assert_eq!(far.for_acp()["type"], "http");

        let kept = clean(vec![
            server(" docs ", " run "),
            server("", ""),
            Server { on: false, ..far.clone() },
        ])?;
        assert_eq!(kept, [server("docs", "run"), Server { on: false, ..far }]);
        assert_eq!(on(&kept).map(|server| server.name.as_str()).collect::<Vec<_>>(), ["docs"]);
        for refused in [
            vec![server("a", "x"), server("a", "y")],
            vec![server("a", "")],
            vec![server("", "x")],
            vec![server("my server", "x")],
            vec![server("a.b", "x")],
            vec![server("ade", "x")],
        ] {
            assert!(clean(refused).is_err());
        }
        Ok(())
    }
}
