//! Running routines. While ADE runs it looks once a minute for routines that
//! are due or were asked for, and starts each as a new chat in its domain:
//! the agent is told the prompt, and the run is followed until its turn
//! ends, when the agent is stopped. An agent that asks the person is left to
//! its keeper, which keeps it waiting to be answered in a tab.

use std::{
    thread,
    time::{Duration, SystemTime},
};

use anyhow::{Context, Result};

use super::Ade;
use crate::{
    chat::{By, Event, Item, Noted, Row},
    model::{SessionKey, session::unix_seconds},
    pane::{self, PaneId},
    routine::{Outcome, Routine, Run},
};

/// The size of a run's pane, which no terminal shows.
const SIZE: (u16, u16) = (24, 80);
/// How many characters of the agent's last reply a run notes.
const GIST: usize = 200;

fn now() -> i64 {
    unix_seconds(SystemTime::now())
}

impl Ade {
    /// Looks for routines to run now, and then each minute, while ADE runs.
    pub fn schedule(&self) {
        let me = self.me.clone();
        thread::spawn(move || {
            while let Some(ade) = me.upgrade() {
                if let Err(error) = ade.run_due() {
                    eprintln!("Run routines: {error:#}");
                }
                drop(ade);
                // Just past the next minute, so a time on the minute has come.
                let wait = 61 - now().rem_euclid(60);
                thread::sleep(Duration::from_secs(wait.unsigned_abs()));
            }
        });
    }

    /// Starts every routine that is due or was asked for, once the runs no
    /// ADE follows any more are settled.
    pub fn run_due(&self) -> Result<()> {
        let _looking = self.looking.lock();
        self.settle_runs()?;
        let now = now();
        let timings = self.map.lock().store().timings()?;
        for (routine, timing) in timings {
            if let Some(due) = routine.due(timing, now) {
                self.begin(&routine, due)?;
            }
        }
        Ok(())
    }

    /// Ends the runs whose keepers have gone while nothing here followed
    /// them: they ended while ADE was away, or after the person took them
    /// over in a tab.
    fn settle_runs(&self) -> Result<()> {
        let going = self.map.lock().store().going_runs()?;
        for (_, mut run) in going {
            let followed = self.following.lock().contains(&run.id);
            if followed || run.keeper.as_deref().is_some_and(|keeper| self.panes.keeps(keeper)) {
                continue;
            }
            run.end(Outcome::Left, None, now());
            self.map.lock().store().update_run(&run)?;
        }
        Ok(())
    }

    /// Starts a run of `routine` due at `due`, or records it as skipped while
    /// the last run still goes. One another ADE recorded first is its own.
    fn begin(&self, routine: &Routine, due: i64) -> Result<()> {
        let mut run = Run::starting(due, now());
        let going = self.map.lock().store().routine_going(routine.id)?.unwrap_or(false);
        if going {
            let note = "The last run was still going".to_owned();
            run.end(Outcome::Skipped, Some(note), run.started);
        }
        let Some(id) = self.map.lock().store().add_run(routine.id, &run)? else { return Ok(()) };
        if going {
            return Ok(());
        }
        run.id = id;
        self.following.lock().insert(id);
        match self.launch(routine) {
            Ok((pane, keeper, session)) => {
                (run.keeper, run.session) = (Some(keeper), Some(session));
                self.map.lock().store().update_run(&run)?;
                let me = self.me.clone();
                thread::spawn(move || {
                    if let Some(ade) = me.upgrade() {
                        ade.follow(pane, run);
                    }
                });
            }
            Err(error) => {
                self.following.lock().remove(&id);
                run.end(Outcome::Failed, Some(format!("{error:#}")), now());
                self.map.lock().store().update_run(&run)?;
            }
        }
        Ok(())
    }

    /// Starts a routine's new session as a chat and tells its agent the
    /// prompt. Answers the pane, its keeper's name and the session.
    fn launch(&self, routine: &Routine) -> Result<(PaneId, String, SessionKey)> {
        let start = pane::Start {
            domain: routine.domain,
            agent: routine.agent,
            folder: routine.folder.clone(),
            name: Some(routine.name.clone()),
            host: None,
            acp: routine.acp.clone(),
            rows: SIZE.0,
            cols: SIZE.1,
            light: false,
            chat: true,
            fork: None,
        };
        let mut reply = pane::Reply::default();
        self.start(start, &mut reply)?;
        let pane = reply.pane.context("The routine's session opened no pane")?;
        let text = routine.prompt.clone();
        let sent = self.pane(pane::Request::Send { pane, text, pictures: Vec::new() });
        let started = sent.and_then(|_| {
            let keeper = reply.keeper.context("The routine's pane has no keeper")?;
            Ok((pane, keeper, reply.session.context("The routine's session has no key")?))
        });
        if started.is_err() {
            let _ = self.close(pane);
        }
        started
    }

    /// Follows a run's chat until its turn ends, its agent asks the person,
    /// or the agent ends, and records how it went.
    fn follow(&self, pane: PaneId, mut run: Run) {
        let outcome = self.watch(pane, &mut run);
        let settled = match outcome {
            // The keeper keeps it waiting until the person opens it.
            Outcome::Asks => {
                run.outcome = Outcome::Asks;
                self.let_go(pane);
                Ok(())
            }
            // Opened in a tab, which now runs it.
            Outcome::Left => {
                self.chats.lock().remove(&pane);
                run.end(outcome, None, now());
                Ok(())
            }
            outcome => {
                run.end(outcome, None, now());
                self.close(pane)
            }
        };
        self.following.lock().remove(&run.id);
        let recorded = settled.and_then(|()| self.map.lock().store().update_run(&run));
        if let Err(error) = recorded {
            eprintln!("Follow a routine's run: {error:#}");
        }
    }

    /// Reads what a run's agent tells until there is an outcome, noting the
    /// start of its last reply, and the session's ID once the agent chose it.
    fn watch(&self, pane: PaneId, run: &mut Run) -> Outcome {
        loop {
            // A pane taken over by a tab is no longer this one.
            let Ok(reply) = self.pane(pane::Request::Read { pane }) else { return Outcome::Left };
            if let Some(session) = reply.session {
                run.session = Some(session);
            }
            for event in reply.events.unwrap_or_default() {
                match event {
                    // The agent's last reply, or why it could not go on.
                    Event::Item(Item {
                        row:
                            Row::Said { by: By::Agent, text, .. }
                            | Row::Note { note: Noted::Failed, text },
                        ..
                    }) => run.note = gist(&text),
                    Event::Ask(_) => return Outcome::Asks,
                    Event::Turn(turn) if turn.failed => return Outcome::Failed,
                    Event::Turn(_) => return Outcome::Done,
                    _ => {}
                }
            }
            if reply.exited == Some(true) {
                // A pane let go for a tab ends here too, with its agent at work there.
                if !self.panes.holds(pane) {
                    return Outcome::Left;
                }
                run.note = reply.note.unwrap_or_else(|| "The agent ended".into());
                return Outcome::Failed;
            }
        }
    }

    /// Leaves a run's agent to its keeper, which keeps it while it waits. Its
    /// session stays started, so a tab can open it before its agent stores it.
    fn let_go(&self, pane: PaneId) {
        self.chats.lock().remove(&pane);
        self.kept.lock().remove(&pane);
        self.panes.release(pane);
    }
}

/// The start of a reply, on one line.
fn gist(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(GIST) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line,
    }
}
