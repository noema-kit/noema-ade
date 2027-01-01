//! The commands and their arguments.

use std::path::PathBuf;

use clap::{Parser, Subcommand};
use noema_ade_core::map::import;

use crate::tools::{Page, PaneCommand, Plan, PreviewCommand, Recap, SessionCommand, Show, Visual};

#[derive(Parser)]
#[command(
    name = "noema-ade",
    version,
    about = "The agent-centric development environment: the sessions of Claude Code, Codex, Antigravity and other agents by domain"
)]
pub struct Cli {
    /// Store file. Defaults to the per-user application data directory.
    #[arg(long, global = true, value_name = "PATH")]
    pub store: Option<PathBuf>,
    /// Print what a tool answers as JSON.
    #[arg(long, global = true)]
    pub json: bool,
    #[command(subcommand)]
    pub command: Option<Command>,
}

#[derive(Subcommand)]
pub enum Command {
    /// The pane this runs in: its name, the agent and session it runs, its
    /// folder, the ports it serves, the servers its `.claude/launch.json`
    /// names, and whether the person is looking at it. Call it once, before
    /// the first tool that takes a pane's or a server's name.
    Context,
    Show(Show),
    Page(Page),
    #[command(hide = true)]
    Visual(Visual),
    #[command(hide = true)]
    Plan(Plan),
    #[command(hide = true)]
    Recap(Recap),
    /// Run, stop and read the servers a folder's `.claude/launch.json` names.
    #[command(subcommand)]
    Preview(PreviewCommand),
    /// List ADE's panes, read their terminals, type into a shell, and wait on one.
    #[command(subcommand)]
    Pane(PaneCommand),
    /// List, search, read, start, tell and wait on the sessions of every agent.
    #[command(subcommand)]
    Session(SessionCommand),
    /// How an agent uses these tools with the person: the guide to read
    /// first, or the one of its pages a job needs.
    ///
    /// Read a job's page before the job's first call: `preview` to run a
    /// project's dev server and look at a page you changed, `panes` for
    /// shells and terminals, `sessions` to find, read, start, tell and wait
    /// on other sessions, `workers` to split a job over several sessions,
    /// `visual` to draw in the chat, and `organize` for names, domains,
    /// routines and usage. A page holds what a tool's description cannot: the
    /// order of the calls, what each answer means, and whole examples.
    Guide {
        /// A page of the guide: `preview`, `panes`, `sessions`, `workers`, `visual` or `organize`. Without one, the guide itself.
        page: Option<String>,
    },
    /// Serve ADE's tools to an agent over MCP, on standard input and output.
    Mcp {
        /// The pane the agent runs in, by its keeper's name. Defaults to `$NOEMA_ADE_PANE`.
        #[arg(long)]
        pane: Option<String>,
        /// The agent runs as a chat, which draws the task list `plan` keeps, so offer that too.
        #[arg(long)]
        chat: bool,
    },
    /// List sessions, most recent first. `session list` does as much.
    #[command(hide = true)]
    Sessions {
        /// Only sessions assigned to no domain.
        #[arg(long)]
        unassigned: bool,
        /// Only sessions whose title or folder contains this text.
        #[arg(long, value_name = "TEXT")]
        query: Option<String>,
    },
    /// Find the sessions in which a phrase was said. `session search` does as much.
    #[command(hide = true)]
    Search {
        /// The phrase, in any case.
        text: String,
    },
    /// Open a session in its agent, or show a file or folder in ADE's window.
    Open {
        /// A session's ID or the start of it, or a path, maybe followed by a
        /// line and a column, as `src/main.rs:12:5`.
        what: String,
    },
    /// Name a session where its agent keeps names.
    Rename {
        /// The session's ID, or the start of it.
        session: String,
        title: String,
    },
    /// Assign a session to a domain.
    Assign {
        /// The session's ID, or the start of it.
        session: String,
        /// The domain's ID or name.
        domain: String,
    },
    /// Remove a session from a domain.
    Unassign {
        /// The session's ID, or the start of it.
        session: String,
        /// The domain's ID or name.
        domain: String,
    },
    /// Show the tokens each agent used, by model.
    Usage {
        /// How many days to count, today included.
        #[arg(long, default_value_t = 7)]
        days: u64,
        /// Ask each agent how much of its plan is used instead.
        #[arg(long)]
        limits: bool,
    },
    /// Show what the machine is doing, and its busiest processes.
    Monitor {
        /// How many processes to list.
        #[arg(long, default_value_t = 10)]
        processes: usize,
        /// A host to read over SSH instead: one ADE knows by name, or an address.
        #[arg(long)]
        host: Option<String>,
    },
    /// Edit and inspect domains.
    #[command(subcommand)]
    Domain(DomainCommand),
    /// Give an agent a prompt on a schedule, each time in the same session.
    #[command(subcommand)]
    Routine(RoutineCommand),
    /// Serve the interface to a browser on this machine.
    Serve {
        /// Port to listen on, or 0 for any free one.
        #[arg(long, default_value_t = 4270)]
        port: u16,
        /// Folder holding the interface files.
        #[arg(long, default_value = "ui/dist", value_name = "DIR")]
        ui: PathBuf,
    },
}

#[derive(Subcommand)]
pub enum RoutineCommand {
    /// List the routines, when each runs next and how its last run went.
    List,
    /// Add a routine.
    Add {
        name: String,
        /// The domain each run's session joins.
        #[arg(long, value_name = "DOMAIN")]
        domain: String,
        /// The folder the agent works in.
        #[arg(long, value_name = "PATH")]
        folder: String,
        /// What the agent is told.
        #[arg(long, value_name = "TEXT")]
        prompt: String,
        /// When it runs: five fields of cron in local time, such as
        /// "15 0 * * *". Without one it runs only when asked.
        #[arg(long, value_name = "CRON", default_value = "")]
        schedule: String,
        /// claude, codex, antigravity, or the name of an agent in Settings.
        #[arg(long, default_value = "claude")]
        agent: String,
        /// Add it paused.
        #[arg(long)]
        paused: bool,
    },
    /// Show a routine and its latest runs.
    Show { routine: String },
    /// Run a routine now. ADE starts it within a minute while it is open.
    Run { routine: String },
    /// Stop running a routine on its schedule.
    Pause { routine: String },
    /// Run a paused routine on its schedule again, from now.
    Resume { routine: String },
    /// Remove a routine and its runs. Their sessions stay with their agents.
    Remove { routine: String },
}

#[derive(Subcommand)]
pub enum DomainCommand {
    /// Show the domain tree with session counts.
    List,
    /// Add a root domain, or a subdomain under another.
    Add {
        name: String,
        /// The parent domain.
        #[arg(long, value_name = "DOMAIN")]
        under: Option<String>,
    },
    /// Add a folder, and the folders inside it, as a tree of domains.
    Import {
        /// The folder whose own domain heads the tree.
        folder: PathBuf,
        /// The parent domain.
        #[arg(long, value_name = "DOMAIN")]
        under: Option<String>,
        /// How many levels of folders inside it to add.
        #[arg(long, default_value_t = import::DEPTH)]
        depth: usize,
    },
    /// Rename a domain.
    Rename { domain: String, name: String },
    /// Delete a domain. Its sessions stay with their agents.
    Delete { domain: String },
    /// Make one domain a subdomain of another.
    Link { parent: String, child: String },
    /// Remove the link between a parent and a subdomain.
    Unlink { parent: String, child: String },
    /// List the sessions in a domain.
    Show {
        domain: String,
        /// Include the subdomains.
        #[arg(long)]
        all: bool,
    },
}
