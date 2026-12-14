//! Commands about routines.

use std::{env, path::Path};

use anyhow::{Result, bail};
use chrono::{DateTime, Local};
use noema_ade_core::{
    Agent, Map, Snapshot,
    map::{Request, RoutineView},
    routine::Routine,
};

use crate::{RoutineCommand, find};

pub fn run(map: &mut Map, command: RoutineCommand) -> Result<()> {
    let snapshot = map.snapshot()?;
    let request = match command {
        RoutineCommand::List => {
            list(&snapshot);
            return Ok(());
        }
        RoutineCommand::Show { routine } => {
            show(&snapshot, find(&snapshot, &routine)?);
            return Ok(());
        }
        RoutineCommand::Add { name, domain, folder, prompt, schedule, agent, paused } => {
            let domain = find::domain(&snapshot, &domain)?;
            let (agent, acp) = match agent.parse() {
                Ok(Agent::Acp) | Err(_) => (Agent::Acp, Some(agent)),
                Ok(agent) => (agent, None),
            };
            // A folder given from here, unless from the home folder.
            let folder = if folder.starts_with('~') || Path::new(&folder).is_absolute() {
                folder
            } else {
                env::current_dir()?.join(folder).display().to_string()
            };
            let routine =
                Routine { id: 0, name, agent, acp, domain, folder, prompt, schedule, paused };
            Request::SaveRoutine { routine }
        }
        RoutineCommand::Run { routine } => {
            let routine = find(&snapshot, &routine)?.routine.id;
            map.handle(Request::RunRoutine { routine })?;
            println!("Asked. ADE runs it within a minute while it is open.");
            return Ok(());
        }
        RoutineCommand::Pause { routine } => {
            Request::PauseRoutine { routine: find(&snapshot, &routine)?.routine.id, paused: true }
        }
        RoutineCommand::Resume { routine } => {
            Request::PauseRoutine { routine: find(&snapshot, &routine)?.routine.id, paused: false }
        }
        RoutineCommand::Remove { routine } => {
            Request::RemoveRoutine { routine: find(&snapshot, &routine)?.routine.id }
        }
    };
    let snapshot = map.handle(request)?;
    list(&snapshot);
    Ok(())
}

/// A routine given by its ID, or by a name only one routine has.
fn find<'a>(snapshot: &'a Snapshot, text: &str) -> Result<&'a RoutineView> {
    let routines = &snapshot.routines;
    if let Ok(id) = text.parse::<i64>()
        && let Some(view) = routines.iter().find(|view| view.routine.id == id)
    {
        return Ok(view);
    }
    let named: Vec<_> =
        routines.iter().filter(|view| view.routine.name.eq_ignore_ascii_case(text)).collect();
    match named[..] {
        [view] => Ok(view),
        [] => bail!("No routine `{text}`"),
        _ => bail!("Several routines are named `{text}`. Use an ID"),
    }
}

/// Prints one line per routine: its ID, name, schedule, next run and last outcome.
fn list(snapshot: &Snapshot) {
    if snapshot.routines.is_empty() {
        println!("No routines yet. Add one with `noema-ade routine add`.");
        return;
    }
    for view in &snapshot.routines {
        let routine = &view.routine;
        let when = match (routine.paused, routine.schedule.as_str()) {
            (true, _) => "paused".to_owned(),
            (false, "") => "when asked".to_owned(),
            (false, schedule) => schedule.to_owned(),
        };
        let next = view.next.map_or_else(String::new, |next| format!("  next {}", time(next)));
        let last = view.runs.first().map_or_else(String::new, |run| {
            format!("  last {} {}", run.outcome.name(), time(run.due))
        });
        println!("[{}] {}  {when}{next}{last}", routine.id, routine.name);
    }
}

/// Prints a routine, then its latest runs with their sessions and notes.
fn show(snapshot: &Snapshot, view: &RoutineView) {
    let routine = &view.routine;
    let domain = snapshot.domains.iter().find(|domain| domain.id == routine.domain);
    let agent = routine.acp.clone().unwrap_or_else(|| routine.agent.to_string());
    println!("[{}] {}", routine.id, routine.name);
    println!("agent     {agent}");
    println!("domain    {}", domain.map_or("-", |domain| domain.name.as_str()));
    println!("folder    {}", routine.folder);
    let schedule = if routine.schedule.is_empty() { "when asked" } else { &routine.schedule };
    let paused = if routine.paused { ", paused" } else { "" };
    println!("schedule  {schedule}{paused}");
    if let Some(next) = view.next {
        println!("next      {}", time(next));
    }
    println!("\n{}\n", routine.prompt.trim_end());
    for run in &view.runs {
        let session = run.session.as_ref().map_or("-", |key| key.id.as_str());
        println!("{}  {:8}  {session}  {}", time(run.due), run.outcome.name(), run.note);
    }
}

/// A time in Unix seconds, as the local clock shows it.
fn time(seconds: i64) -> String {
    DateTime::from_timestamp(seconds, 0)
        .map(|time| time.with_timezone(&Local).format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_default()
}
