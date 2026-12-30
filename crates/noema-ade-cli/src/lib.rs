//! Noema ADE from the command line: list sessions, edit domains, assign sessions
//! on them, keep routines, count the tokens used, show what the machine is
//! doing, and serve the map to a browser.
//!
//! The desktop app parses the same [`Cli`] and hands any command to [`run`], so
//! one program is both the window and the command-line tool.

mod cli;
mod commands;
mod find;
mod page;
mod print;
pub mod testing;
pub mod tools;

use std::path::Path;

use anyhow::Result;
use noema_ade_core::{Ade, Map, control, files::Target};

pub use self::cli::{Cli, Command, DomainCommand, RoutineCommand};
use self::commands::{domains, mcp, monitor, routines, serve, sessions, usage};
pub use self::commands::{door, serve::Files};

/// Carries out one command against the store at `store`, or the per-user one.
/// A tool prints what it answers, as JSON where `json` asks.
pub fn run(store: Option<&Path>, command: Command, json: bool) -> Result<()> {
    let map = || Map::at(store);
    match command {
        tool @ (Command::Guide { .. }
        | Command::Context
        | Command::Show(_)
        | Command::Page(_)
        | Command::Visual(_)
        | Command::Plan(_)
        | Command::Recap(_)
        | Command::Preview(_)
        | Command::Pane(_)
        | Command::Session(_)) => {
            let answer = tools::answer(store, control::pane().as_deref(), tool)?;
            let text =
                if json { serde_json::to_string_pretty(&answer)? } else { tools::text(&answer) };
            println!("{}", text.trim_end());
            // A wait that ran out fails, so `pane wait … && …` goes no further.
            if answer["done"] == false {
                std::process::exit(1);
            }
            Ok(())
        }
        Command::Sessions { unassigned, query } => {
            sessions::list(&map()?, unassigned, query.as_deref())
        }
        Command::Search { text } => {
            run(store, Command::Session(tools::SessionCommand::Search { text, limit: 20 }), json)
        }
        Command::Open { what } => match Target::from_typed(&what, &std::env::current_dir()?) {
            Some(target) => target.show(),
            None => sessions::open(&map()?, &what),
        },
        Command::Rename { session, title } => sessions::rename(&mut map()?, &session, &title),
        Command::Assign { session, domain } => sessions::assign(&mut map()?, &session, &domain),
        Command::Unassign { session, domain } => sessions::unassign(&mut map()?, &session, &domain),
        Command::Usage { limits: true, .. } => usage::limits(),
        Command::Usage { days, .. } => usage::print(days),
        Command::Monitor { processes, host: None } => monitor::print(processes, None),
        Command::Monitor { processes, host: Some(host) } => {
            monitor::print(processes, Some(&map()?.host(&host)?))
        }
        Command::Domain(command) => domains::run(&mut map()?, command),
        Command::Routine(command) => routines::run(&mut map()?, command),
        Command::Serve { port, ui } => serve::run(Ade::open(store)?, &ui, port),
        Command::Mcp { pane, chat } => {
            mcp::run(store, pane.or_else(control::pane).as_deref(), chat)
        }
    }
}
