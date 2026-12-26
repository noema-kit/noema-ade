//! Running routines. While ADE runs it looks once a minute for routines that
//! are due or were asked for, and tells each one's agent the prompt in a
//! chat: in the session its last run left, or, with none, in a new one in its
//! domain. The run is followed until its turn ends, when the agent is
//! stopped. An agent that asks the person is left to its keeper, which keeps
//! it waiting to be answered in a tab. A session open in a tab already is
//! told the prompt there, and the tab keeps its agent.

use std::{
    mem,
    path::Path,
    thread,
    time::{Duration, SystemTime},
};

use anyhow::{Context, Result};

use super::Ade;
use crate::{
    chat::{By, Event, Item, Noted, Row},
    model::{SessionKey, folder, session::unix_seconds},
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

/// A run that goes on in a chat a tab holds, which reads what its agent tells.
pub(super) struct Joined {
    run: Run,
    /// What sending the prompt told, for the tab's next read.
    told: Vec<Event>,
}

/// Where a run was launched: in a pane of its own, with its keeper's name, or
/// in the pane of a tab that runs the session.
enum Launched {
    Own(PaneId, String),
    Joined,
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
    /// While a terminal here has its session, the run stays due.
    fn begin(&self, routine: &Routine, due: i64) -> Result<()> {
        let mut run = Run::starting(due, now());
        let going = self.map.lock().store().routine_going(routine.id)?.unwrap_or(false);
        let session = self.continued(routine)?;
        let open = session.as_ref().and_then(|session| self.pane_of(session));
        if !going && open.is_some_and(|pane| !self.chats.lock().contains_key(&pane)) {
            return Ok(());
        }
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
        let launched = match (session, open) {
            (Some(session), Some(pane)) => {
                run.session = Some(session);
                self.join(routine, pane, &run)
            }
            (session, _) => {
                self.launch(routine, session.as_ref()).map(|(pane, keeper, session)| {
                    run.session = Some(session);
                    Launched::Own(pane, keeper)
                })
            }
        };
        match launched {
            // The tab's own reading follows it.
            Ok(Launched::Joined) => {}
            Ok(Launched::Own(pane, keeper)) => {
                run.keeper = Some(keeper);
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

    /// The session a run of `routine` goes on in, that of its last run: none
    /// before the first, or once that session is gone or the routine has
    /// another agent or folder.
    fn continued(&self, routine: &Routine) -> Result<Option<SessionKey>> {
        let map = self.map.lock();
        let Some(key) = map.store().routine_session(routine.id)? else { return Ok(None) };
        let real = |path: &Path| path.canonicalize().unwrap_or_else(|_| path.to_owned());
        let folder = real(&folder::from_label(&routine.folder));
        let goes_on = map.session(&key).is_some_and(|session| {
            key.agent == routine.agent
                && session.acp == routine.acp
                && session.host.is_none()
                && session.folder.as_deref().is_some_and(|at| real(at) == folder)
        });
        Ok(goes_on.then_some(key))
    }

    /// The pane that runs `session` here, if one does.
    fn pane_of(&self, session: &SessionKey) -> Option<PaneId> {
        let running = self.running.lock();
        let mut panes = running.iter().filter(|(_, key)| *key == session).map(|(pane, _)| *pane);
        panes.find(|pane| self.panes.holds(*pane))
    }

    /// The run going on in `session` with an agent of its own, in no tab.
    pub(super) fn run_in(&self, session: &SessionKey) -> Result<Option<Run>> {
        let going = self.map.lock().store().going_runs()?;
        let mut runs = going.into_iter().map(|(_, run)| run);
        Ok(runs.find(|run| {
            run.session.as_ref() == Some(session)
                && run.keeper.as_deref().is_some_and(|keeper| self.panes.keeps(keeper))
        }))
    }

    /// Marks `run` as one a tab is about to take over, so that whatever
    /// follows it here lets go of it without ending it. Answers its ID.
    pub(super) fn taking(&self, run: &Run) -> i64 {
        if self.following.lock().contains(&run.id) {
            self.taken.lock().insert(run.id);
        }
        run.id
    }

    /// Has the run a tab took over with its agent, `taking`, go on in the
    /// tab's chat `pane`, or the one that went on there before the window
    /// loaded again.
    pub(super) fn take_over(
        &self,
        session: &SessionKey,
        pane: PaneId,
        taking: Option<i64>,
        reply: &mut pane::Reply,
    ) -> Result<()> {
        let Some(id) = taking else {
            let mut joined = self.joined.lock();
            let was = joined
                .iter()
                .find(|(was, on)| {
                    on.run.session.as_ref() == Some(session) && !self.panes.holds(**was)
                })
                .map(|(was, _)| *was);
            if let Some(on) = was.and_then(|was| joined.remove(&was)) {
                joined.insert(pane, on);
            }
            return Ok(());
        };
        let going = self.map.lock().store().going_runs()?;
        // It may have ended as the tab opened.
        let Some((_, mut run)) = going.into_iter().find(|(_, run)| run.id == id) else {
            return Ok(());
        };
        run.keeper = None;
        self.following.lock().insert(id);
        self.map.lock().store().update_run(&run)?;
        self.joined.lock().insert(pane, Joined { run, told: Vec::new() });
        // Its agent ran for this run alone, so what it told so far is the run's.
        reply.events = reply.events.take().map(|events| self.overhear(pane, events, false));
        Ok(())
    }

    /// Tells a routine's prompt to the chat `pane`, which a tab holds.
    fn join(&self, routine: &Routine, pane: PaneId, run: &Run) -> Result<Launched> {
        self.map.lock().store().update_run(run)?;
        self.joined.lock().insert(pane, Joined { run: run.clone(), told: Vec::new() });
        let text = routine.prompt.clone();
        let sent = self.pane(pane::Request::Send { pane, text, pictures: Vec::new() });
        match sent {
            Ok(reply) => {
                if let Some(joined) = self.joined.lock().get_mut(&pane) {
                    joined.told = reply.events.unwrap_or_default();
                }
                Ok(Launched::Joined)
            }
            Err(error) => {
                self.joined.lock().remove(&pane);
                Err(error)
            }
        }
    }

    /// What a tab reads of its chat `pane`, after what a routine's prompt
    /// told there, while the run that goes on in it follows how it goes.
    pub(super) fn overhear(&self, pane: PaneId, events: Vec<Event>, exited: bool) -> Vec<Event> {
        let (told, run) = {
            let mut joined = self.joined.lock();
            let Some(Joined { run, told }) = joined.get_mut(&pane) else { return events };
            let mut told = mem::take(told);
            told.extend(events);
            let before = run.outcome;
            for event in &told {
                match heard(run, event) {
                    Some(outcome @ (Outcome::Done | Outcome::Failed)) => {
                        run.end(outcome, None, now());
                        break;
                    }
                    Some(outcome) => run.outcome = outcome,
                    None => {}
                }
            }
            if exited && run.ended.is_none() {
                run.end(Outcome::Failed, Some("The agent ended".into()), now());
            }
            let run = run.clone();
            if run.ended.is_some() {
                joined.remove(&pane);
            }
            (told, (run.outcome != before).then_some(run))
        };
        if let Some(run) = run {
            self.record(&run);
        }
        told
    }

    /// Ends the run that went on in the chat `pane`, which its tab closes.
    pub(super) fn part(&self, pane: PaneId) -> Result<()> {
        let Some(Joined { mut run, .. }) = self.joined.lock().remove(&pane) else { return Ok(()) };
        run.end(Outcome::Left, None, now());
        self.following.lock().remove(&run.id);
        self.map.lock().store().update_run(&run)
    }

    /// Records how a run that ADE followed went so far.
    fn record(&self, run: &Run) {
        if run.ended.is_some() || run.outcome == Outcome::Asks && run.keeper.is_some() {
            self.following.lock().remove(&run.id);
        }
        if let Err(error) = self.map.lock().store().update_run(run) {
            eprintln!("Follow a routine's run: {error:#}");
        }
    }

    /// Runs a routine's session as a chat, going on in `session` or in a new
    /// one, and tells its agent the prompt. Answers the pane, its keeper's
    /// name and the session.
    fn launch(
        &self,
        routine: &Routine,
        session: Option<&SessionKey>,
    ) -> Result<(PaneId, String, SessionKey)> {
        let mut reply = pane::Reply::default();
        if let Some(session) = session {
            self.converse(session, SIZE, None, &mut reply)?;
            reply.session = Some(session.clone());
        } else {
            self.start(first(routine), &mut reply)?;
        }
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
            // Opened in a tab, which now runs it, and follows it from here.
            Outcome::Left if self.taken.lock().remove(&run.id) => return self.forget(pane),
            Outcome::Left => {
                self.forget(pane);
                run.end(outcome, None, now());
                Ok(())
            }
            outcome => {
                run.end(outcome, None, now());
                self.close(pane)
            }
        };
        if let Err(error) = settled {
            eprintln!("Follow a routine's run: {error:#}");
        }
        self.record(&run);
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
                if let Some(outcome) = heard(run, &event).filter(|to| *to != Outcome::Running) {
                    return outcome;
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
        self.forget(pane);
        self.kept.lock().remove(&pane);
        self.panes.release(pane);
    }

    /// Forgets the chat of a pane a run no longer holds.
    fn forget(&self, pane: PaneId) {
        self.chats.lock().remove(&pane);
        self.running.lock().remove(&pane);
    }
}

/// How the run stands after `event`, where that tells, noting the start of
/// its agent's last reply, or why it could not go on.
fn heard(run: &mut Run, event: &Event) -> Option<Outcome> {
    match event {
        Event::Ask(_) => return Some(Outcome::Asks),
        Event::Turn(turn) if turn.failed => return Some(Outcome::Failed),
        Event::Turn(_) => return Some(Outcome::Done),
        Event::Item(Item {
            row: Row::Said { by: By::Agent, text, .. } | Row::Note { note: Noted::Failed, text },
            ..
        }) => run.note = gist(text),
        Event::Item(_) | Event::More { .. } | Event::Settled { .. } => {}
        Event::Facts(_) => return None,
    }
    // Once answered, it is at work again.
    Some(Outcome::Running)
}

/// How a routine's first session starts: as a chat in its domain, under its name.
fn first(routine: &Routine) -> pane::Start {
    pane::Start {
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
