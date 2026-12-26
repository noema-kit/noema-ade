//! Routines, and the record of their runs.

use std::collections::HashMap;

use anyhow::{Context, Result, ensure};
use rusqlite::{OptionalExtension, Row};

use super::Store;
use crate::{
    model::SessionKey,
    routine::{Routine, Run, Timing},
};

/// How many runs of each routine are kept, the latest.
const KEPT_RUNS: i64 = 100;

const ROUTINE: &str =
    "SELECT id, name, agent, acp, domain, folder, prompt, schedule, paused FROM routine";
const RUN: &str = "SELECT id, due, started, ended, agent, session, keeper, outcome, note FROM run";

impl Store {
    /// Every routine, by name.
    pub fn routines(&self) -> Result<Vec<Routine>> {
        let mut statement = self.connection.prepare(&format!("{ROUTINE} ORDER BY name, id"))?;
        let mut rows = statement.query([])?;
        let mut routines = Vec::new();
        while let Some(row) = rows.next()? {
            routines.push(routine(row)?);
        }
        Ok(routines)
    }

    pub fn routine(&self, id: i64) -> Result<Routine> {
        let mut statement = self.connection.prepare(&format!("{ROUTINE} WHERE id = ?1"))?;
        let found = statement.query_map([id], |row| Ok(routine(row)))?.next().transpose()?;
        found.with_context(|| format!("No routine {id}"))?
    }

    /// Keeps `routine`, as a new one when its ID is 0, and answers with its
    /// ID. Its schedule counts from `now`, so a change runs no missed time.
    /// Given another domain, its session moves there from the one it had.
    pub fn save_routine(&self, routine: Routine, now: i64) -> Result<i64> {
        let routine = routine.checked()?;
        self.require(routine.domain)?;
        if routine.id != 0 {
            let had = self.routine(routine.id)?.domain;
            if had != routine.domain
                && let Some(session) = self.routine_session(routine.id)?
                && self.unassign(had, &session).is_ok()
            {
                self.assign(routine.domain, &session)?;
            }
        }
        let Routine { id, name, agent, acp, domain, folder, prompt, schedule, paused } = routine;
        let values = (name, agent.name(), acp, domain, folder, prompt, schedule, paused, now, id);
        if id == 0 {
            self.connection.execute(
                "INSERT INTO routine (name, agent, acp, domain, folder, prompt, schedule, paused, since)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                (values.0, values.1, values.2, values.3, values.4, values.5, values.6, values.7, values.8),
            )?;
            return Ok(self.connection.last_insert_rowid());
        }
        let changed = self.connection.execute(
            "UPDATE routine SET name = ?1, agent = ?2, acp = ?3, domain = ?4, folder = ?5,
                 prompt = ?6, schedule = ?7, paused = ?8, since = ?9 WHERE id = ?10",
            values,
        )?;
        ensure!(changed == 1, "No routine {id}");
        Ok(id)
    }

    /// Forgets a routine and its runs. Their sessions stay with their agents.
    pub fn remove_routine(&self, id: i64) -> Result<()> {
        let changed = self.connection.execute("DELETE FROM routine WHERE id = ?1", [id])?;
        ensure!(changed == 1, "No routine {id}");
        Ok(())
    }

    /// Pauses a routine, or resumes it with its schedule counting from `now`.
    pub fn pause_routine(&self, id: i64, paused: bool, now: i64) -> Result<()> {
        let changed = self.connection.execute(
            "UPDATE routine SET paused = ?2, since = CASE WHEN ?2 THEN since ELSE ?3 END WHERE id = ?1",
            (id, paused, now),
        )?;
        ensure!(changed == 1, "No routine {id}");
        Ok(())
    }

    /// Asks for a run of a routine, which ADE starts once it next looks.
    pub fn ask_routine(&self, id: i64, now: i64) -> Result<()> {
        let changed = self
            .connection
            .execute("UPDATE routine SET asked = coalesce(asked, ?2) WHERE id = ?1", (id, now))?;
        ensure!(changed == 1, "No routine {id}");
        Ok(())
    }

    /// Every routine, with when it last counted.
    pub fn timings(&self) -> Result<Vec<(Routine, Timing)>> {
        let mut statement = self.connection.prepare(
            "SELECT routine.id, name, routine.agent, acp, domain, folder, prompt, schedule, paused,
                 since, (SELECT max(due) FROM run WHERE run.routine = routine.id), asked
             FROM routine ORDER BY routine.id",
        )?;
        let mut rows = statement.query([])?;
        let mut timings = Vec::new();
        while let Some(row) = rows.next()? {
            let timing = Timing { since: row.get(9)?, last: row.get(10)?, asked: row.get(11)? };
            timings.push((routine(row)?, timing));
        }
        Ok(timings)
    }

    /// Records a run of `routine`, unless one due at the same time is
    /// recorded already, as another ADE may have: answers its ID, or none.
    /// Either way the routine is no longer asked for, up to the run's time.
    pub fn add_run(&self, routine: i64, run: &Run) -> Result<Option<i64>> {
        let (agent, session) = key_of(run.session.as_ref());
        let added = self.connection.execute(
            "INSERT OR IGNORE INTO run (routine, due, started, ended, agent, session, keeper, outcome, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            (
                routine,
                run.due,
                run.started,
                run.ended,
                agent,
                session,
                &run.keeper,
                run.outcome.name(),
                &run.note,
            ),
        )?;
        let id = self.connection.last_insert_rowid();
        self.connection.execute(
            "UPDATE routine SET asked = NULL WHERE id = ?1 AND asked <= ?2",
            (routine, run.due),
        )?;
        if added == 0 {
            return Ok(None);
        }
        self.connection.execute(
            "DELETE FROM run WHERE routine = ?1 AND id NOT IN
                 (SELECT id FROM run WHERE routine = ?1 ORDER BY due DESC LIMIT ?2)",
            (routine, KEPT_RUNS),
        )?;
        Ok(Some(id))
    }

    /// Records how a run went so far.
    pub fn update_run(&self, run: &Run) -> Result<()> {
        let (agent, session) = key_of(run.session.as_ref());
        self.connection.execute(
            "UPDATE run SET ended = ?2, agent = ?3, session = ?4, keeper = ?5, outcome = ?6, note = ?7
             WHERE id = ?1",
            (run.id, run.ended, agent, session, &run.keeper, run.outcome.name(), &run.note),
        )?;
        Ok(())
    }

    /// The latest runs of `routine`, at most `limit`, the latest first.
    pub fn runs(&self, routine: i64, limit: usize) -> Result<Vec<Run>> {
        let mut statement = self
            .connection
            .prepare(&format!("{RUN} WHERE routine = ?1 ORDER BY due DESC LIMIT ?2"))?;
        let mut rows = statement.query((routine, i64::try_from(limit)?))?;
        let mut runs = Vec::new();
        while let Some(row) = rows.next()? {
            runs.push(run(row)?);
        }
        Ok(runs)
    }

    /// The session `routine`'s latest run went on in, which the next one continues.
    pub fn routine_session(&self, routine: i64) -> Result<Option<SessionKey>> {
        let found: Option<(String, String)> = self
            .connection
            .query_row(
                "SELECT agent, session FROM run WHERE routine = ?1 AND agent IS NOT NULL
                     AND session IS NOT NULL ORDER BY due DESC LIMIT 1",
                [routine],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        found.map(|(agent, id)| Ok(SessionKey { agent: agent.parse()?, id })).transpose()
    }

    /// Whether a run of the routine `id` was asked for and has not started.
    pub fn routine_asked(&self, id: i64) -> Result<bool> {
        let asked = self.connection.query_row(
            "SELECT asked IS NOT NULL FROM routine WHERE id = ?1",
            [id],
            |row| row.get(0),
        );
        Ok(asked.optional()?.unwrap_or(false))
    }

    /// The runs whose agents may still run, at work or waiting, each with
    /// its routine.
    pub fn going_runs(&self) -> Result<Vec<(i64, Run)>> {
        let mut statement = self.connection.prepare(
            "SELECT id, due, started, ended, agent, session, keeper, outcome, note, routine
             FROM run WHERE outcome IN ('running', 'asks') ORDER BY id",
        )?;
        let mut rows = statement.query([])?;
        let mut runs = Vec::new();
        while let Some(row) = rows.next()? {
            runs.push((row.get(9)?, run(row)?));
        }
        Ok(runs)
    }

    /// The sessions routines' runs started, each with its routine's name.
    pub fn routine_sessions(&self) -> Result<HashMap<SessionKey, String>> {
        let mut statement = self.connection.prepare(
            "SELECT run.agent, run.session, routine.name FROM run JOIN routine ON routine.id = run.routine
             WHERE run.agent IS NOT NULL AND run.session IS NOT NULL",
        )?;
        let mut rows = statement.query([])?;
        let mut sessions = HashMap::new();
        while let Some(row) = rows.next()? {
            let agent: String = row.get(0)?;
            sessions.insert(SessionKey { agent: agent.parse()?, id: row.get(1)? }, row.get(2)?);
        }
        Ok(sessions)
    }

    /// The routine `id`, if it is kept, and whether it has a run going.
    pub fn routine_going(&self, id: i64) -> Result<Option<bool>> {
        let going: Option<bool> = self
            .connection
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM run WHERE routine = ?1 AND outcome IN ('running', 'asks'))
                 FROM routine WHERE id = ?1",
                [id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(going)
    }
}

/// A routine from a row whose first columns are those of [`ROUTINE`].
fn routine(row: &Row<'_>) -> Result<Routine> {
    let agent: String = row.get(2)?;
    Ok(Routine {
        id: row.get(0)?,
        name: row.get(1)?,
        agent: agent.parse()?,
        acp: row.get(3)?,
        domain: row.get(4)?,
        folder: row.get(5)?,
        prompt: row.get(6)?,
        schedule: row.get(7)?,
        paused: row.get(8)?,
    })
}

/// A run from a row whose first columns are those of [`RUN`].
fn run(row: &Row<'_>) -> Result<Run> {
    let (agent, id): (Option<String>, Option<String>) = (row.get(4)?, row.get(5)?);
    let session = match (agent, id) {
        (Some(agent), Some(id)) => Some(SessionKey { agent: agent.parse()?, id }),
        _ => None,
    };
    let outcome: String = row.get(7)?;
    Ok(Run {
        id: row.get(0)?,
        due: row.get(1)?,
        started: row.get(2)?,
        ended: row.get(3)?,
        session,
        keeper: row.get(6)?,
        outcome: outcome.parse()?,
        note: row.get(8)?,
    })
}

/// A session's agent and ID, as the store keeps them.
fn key_of(session: Option<&SessionKey>) -> (Option<&'static str>, Option<&str>) {
    (session.map(|key| key.agent.name()), session.map(|key| key.id.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{agent::Agent, routine::Outcome};

    fn journal(store: &mut Store) -> Result<Routine> {
        let domain = store.add_domain("Notes", None, None)?;
        Ok(Routine {
            id: 0,
            name: "Journal".into(),
            agent: Agent::Claude,
            acp: None,
            domain,
            folder: "~/notes".into(),
            prompt: "Review today".into(),
            schedule: "15 0 * * *".into(),
            paused: false,
        })
    }

    #[test]
    fn a_routine_is_kept_changed_and_removed() -> Result<()> {
        let mut store = Store::in_memory()?;
        let routine = journal(&mut store)?;
        let id = store.save_routine(routine.clone(), 100)?;
        assert_eq!(store.routine(id)?, Routine { id, ..routine.clone() });
        store.save_routine(Routine { id, name: "Daily".into(), ..routine.clone() }, 200)?;
        assert_eq!(store.routines()?[0].name, "Daily");
        assert_eq!(store.timings()?[0].1, Timing { since: 200, last: None, asked: None });
        store.remove_routine(id)?;
        assert!(store.routines()?.is_empty());
        assert!(store.save_routine(Routine { id, ..routine }, 300).is_err());
        Ok(())
    }

    #[test]
    fn a_run_is_recorded_once_for_each_time() -> Result<()> {
        let mut store = Store::in_memory()?;
        let routine = journal(&mut store)?;
        let id = store.save_routine(routine, 100)?;
        store.ask_routine(id, 150)?;
        let mut run = Run::starting(150, 160);
        run.id = store.add_run(id, &run)?.context("The run was not added")?;
        // Another ADE finds the same time taken, and a second ask is let go.
        store.ask_routine(id, 150)?;
        assert_eq!(store.add_run(id, &Run::starting(150, 161))?, None);
        assert_eq!(store.timings()?[0].1, Timing { since: 100, last: Some(150), asked: None });
        assert_eq!(store.routine_going(id)?, Some(true));
        // A Codex session takes the ID its agent chose, in the run too.
        let given = SessionKey { agent: Agent::Codex, id: "new-1".into() };
        run.session = Some(given.clone());
        store.update_run(&run)?;
        let chosen = SessionKey { agent: Agent::Codex, id: "thread".into() };
        store.rekey(&given, &chosen)?;
        run.end(Outcome::Done, Some("All quiet".into()), 170);
        run.session = Some(chosen);
        assert_eq!(store.going_runs()?.len(), 1);
        store.update_run(&run)?;
        assert_eq!(store.runs(id, 10)?, vec![run]);
        // The next run goes on in it, and one skipped meanwhile changes nothing.
        let mut skipped = Run::starting(180, 180);
        skipped.end(Outcome::Skipped, None, 180);
        store.add_run(id, &skipped)?;
        let thread = SessionKey { agent: Agent::Codex, id: "thread".into() };
        assert_eq!(store.routine_session(id)?, Some(thread));
        assert!(store.going_runs()?.is_empty());
        assert_eq!(store.routine_going(id)?, Some(false));
        assert_eq!(store.routine_going(id + 1)?, None);
        // Its session is known as the routine's, by the ID the agent chose.
        let thread = SessionKey { agent: Agent::Codex, id: "thread".into() };
        assert_eq!(store.routine_sessions()?, HashMap::from([(thread, "Journal".to_owned())]));
        Ok(())
    }

    #[test]
    fn a_routine_given_another_domain_takes_its_session_along() -> Result<()> {
        let mut store = Store::in_memory()?;
        let routine = journal(&mut store)?;
        let other = store.add_domain("Agent", None, None)?;
        let id = store.save_routine(routine.clone(), 100)?;
        let session = SessionKey { agent: Agent::Claude, id: "a".into() };
        let mut run = Run::starting(150, 150);
        run.session = Some(session.clone());
        store.add_run(id, &run)?;
        store.assign(routine.domain, &session)?;
        store.save_routine(Routine { id, domain: other, ..routine.clone() }, 200)?;
        assert_eq!(store.assignments()?, vec![(other, session.clone())]);
        // One the person moved elsewhere stays there.
        store.unassign(other, &session)?;
        store.save_routine(Routine { id, ..routine }, 300)?;
        assert!(store.assignments()?.is_empty());
        Ok(())
    }

    #[test]
    fn deleting_its_domain_takes_the_routine_with_it() -> Result<()> {
        let mut store = Store::in_memory()?;
        let routine = journal(&mut store)?;
        store.save_routine(routine.clone(), 100)?;
        store.delete_domain(routine.domain)?;
        assert!(store.routines()?.is_empty());
        Ok(())
    }
}
