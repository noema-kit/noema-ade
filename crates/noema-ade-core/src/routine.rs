//! Routines: prompts ADE gives an agent on a schedule. A routine has one
//! session of its agent, a chat in its domain, which the first run starts and
//! each later run goes on in, and ADE follows each run until its turn ends.
//! The session stays with its agent, as any other does; ADE keeps the routine
//! and the outcome of each run.
//!
//! The schedule is read in `schedule`, and the runs are started by
//! [`Ade`](crate::Ade) while it runs.

mod schedule;

use std::{str::FromStr, time::SystemTime};

use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};

pub use self::schedule::Schedule;
use crate::{
    agent::Agent,
    model::{DomainId, SessionKey, session::unix_seconds},
};

/// How far back a time missed while ADE was away still runs, once.
pub const CATCH_UP: i64 = 7 * 24 * 60 * 60;
/// What a routine without a schedule says of when it runs.
const WHEN_ASKED: &str = "Only when asked";

/// A prompt ADE gives an agent on a schedule, or when asked.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Routine {
    /// 0 for one not yet saved.
    #[serde(default)]
    pub id: i64,
    pub name: String,
    #[serde(default)]
    pub agent: Agent,
    /// For an agent named in Settings, its name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acp: Option<String>,
    /// Where its session is assigned.
    pub domain: DomainId,
    pub folder: String,
    pub prompt: String,
    /// When it runs: five fields of `cron` in local time, or empty to run
    /// only when asked.
    #[serde(default)]
    pub schedule: String,
    #[serde(default)]
    pub paused: bool,
}

impl Routine {
    /// The routine, checked and trimmed, as the store keeps it.
    pub fn checked(mut self) -> Result<Self> {
        self.name = self.name.trim().to_owned();
        self.folder = self.folder.trim().to_owned();
        self.schedule = self.schedule.split_whitespace().collect::<Vec<_>>().join(" ");
        ensure!(!self.name.is_empty(), "Give the routine a name");
        ensure!(!self.folder.is_empty(), "Give the routine a folder");
        ensure!(!self.prompt.trim().is_empty(), "Give the routine a prompt");
        ensure!(
            self.agent != Agent::Acp || self.acp.as_deref().is_some_and(|acp| !acp.is_empty()),
            "Choose an agent named in Settings"
        );
        if self.agent != Agent::Acp {
            self.acp = None;
        }
        self.schedule()?;
        Ok(self)
    }

    /// Its schedule, or none for a routine that runs only when asked.
    pub fn schedule(&self) -> Result<Option<Schedule>> {
        if self.schedule.is_empty() {
            return Ok(None);
        }
        self.schedule.parse().map(Some)
    }

    /// The time a run is due at `now`, if one is: when it was asked for, or
    /// the latest time of its schedule since `timing` says it last counted,
    /// and within [`CATCH_UP`]. Times missed before that one are not run.
    #[must_use]
    pub fn due(&self, timing: Timing, now: i64) -> Option<i64> {
        if let Some(asked) = timing.asked {
            return Some(asked);
        }
        if self.paused {
            return None;
        }
        let after = timing.last.unwrap_or(timing.since).max(timing.since).max(now - CATCH_UP);
        self.schedule().ok()??.last(after, now)
    }

    /// Its schedule in a few words.
    #[must_use]
    pub fn said(&self) -> String {
        self.schedule().ok().flatten().map_or_else(|| WHEN_ASKED.into(), |schedule| schedule.said())
    }

    /// When it next runs on its schedule after `now`, if it does.
    #[must_use]
    pub fn next(&self, now: i64) -> Option<i64> {
        if self.paused {
            return None;
        }
        self.schedule().ok()??.next(now)
    }
}

/// A schedule as it reads before it is saved: in a few words, and the next
/// time it runs.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Preview {
    pub said: String,
    /// In Unix seconds, within a year.
    pub next: Option<i64>,
}

impl Preview {
    /// Reads `schedule`, which is empty for a routine that runs only when asked.
    pub fn of(schedule: &str) -> Result<Self> {
        Self::at(schedule, unix_seconds(SystemTime::now()))
    }

    fn at(schedule: &str, now: i64) -> Result<Self> {
        Ok(match schedule.trim() {
            "" => Self { said: WHEN_ASKED.into(), next: None },
            text => {
                let schedule: Schedule = text.parse()?;
                Self { said: schedule.said(), next: schedule.next(now) }
            }
        })
    }
}

/// What the store knows of when a routine last counted, in Unix seconds.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Timing {
    /// When it was saved or resumed: no time of its schedule before counts.
    pub since: i64,
    /// When the latest run was due.
    pub last: Option<i64>,
    /// When a run was asked for that has not started.
    pub asked: Option<i64>,
}

/// One run of a routine, or a time it was due and did not run.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Run {
    pub id: i64,
    /// When it was due, in Unix seconds: when it was asked for, for a run
    /// asked for.
    pub due: i64,
    pub started: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<SessionKey>,
    /// The keeper that runs its agent, while that runs or waits.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keeper: Option<String>,
    pub outcome: Outcome,
    /// Why it was skipped or failed, or the start of the agent's last reply.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub note: String,
}

impl Run {
    /// A run due at `due` that starts at `now`.
    #[must_use]
    pub fn starting(due: i64, now: i64) -> Self {
        Self {
            id: 0,
            due,
            started: now,
            ended: None,
            session: None,
            keeper: None,
            outcome: Outcome::Running,
            note: String::new(),
        }
    }

    /// Ends the run at `now` as `outcome`, with `note` if it says anything.
    pub fn end(&mut self, outcome: Outcome, note: Option<String>, now: i64) {
        self.outcome = outcome;
        self.ended = Some(now);
        self.keeper = None;
        if let Some(note) = note {
            self.note = note;
        }
    }
}

/// How a run went.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// Its agent is at work.
    Running,
    /// Its agent waits for the person, kept by its keeper.
    Asks,
    /// Its turn ended.
    Done,
    /// Its turn failed, its agent ended without one, or it could not start.
    Failed,
    /// It did not start; the note says why.
    Skipped,
    /// It ended where ADE did not follow it: while ADE was away, or in a tab.
    Left,
}

impl Outcome {
    const ALL: [Self; 6] =
        [Self::Running, Self::Asks, Self::Done, Self::Failed, Self::Skipped, Self::Left];

    /// The name the store and the interface know it by.
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Self::Running => "running",
            Self::Asks => "asks",
            Self::Done => "done",
            Self::Failed => "failed",
            Self::Skipped => "skipped",
            Self::Left => "left",
        }
    }

    /// Whether its agent still runs, at work or waiting.
    #[must_use]
    pub fn going(self) -> bool {
        matches!(self, Self::Running | Self::Asks)
    }
}

impl FromStr for Outcome {
    type Err = anyhow::Error;

    fn from_str(name: &str) -> Result<Self> {
        match Self::ALL.into_iter().find(|outcome| outcome.name() == name) {
            Some(outcome) => Ok(outcome),
            None => bail!("No outcome is called {name}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn routine(schedule: &str) -> Routine {
        Routine {
            id: 1,
            name: "Journal".into(),
            agent: Agent::Claude,
            acp: None,
            domain: DomainId::new(1),
            folder: "~/notes".into(),
            prompt: "Review today".into(),
            schedule: schedule.into(),
            paused: false,
        }
    }

    // Every minute, which reads the same in any time zone.
    const EVERY: &str = "* * * * *";

    #[test]
    fn a_preview_says_the_schedule_and_its_next_time() {
        let preview = Preview::at(EVERY, 90).unwrap_or_else(|error| panic!("{error:#}"));
        assert_eq!(preview, Preview { said: "Every minute".into(), next: Some(120) });
        let asked = Preview::at(" ", 90).map(|preview| preview.said).ok();
        assert_eq!(asked.as_deref(), Some(WHEN_ASKED));
        assert!(Preview::at("61 * * * *", 90).is_err());
    }

    #[test]
    fn only_the_latest_missed_time_runs() {
        // Last run at the first minute, and looked at again at 5:30.
        let timing = Timing { since: 0, last: Some(60), asked: None };
        assert_eq!(routine(EVERY).due(timing, 330), Some(300));
        // Once that ran, nothing more is due until the next minute.
        let timing = Timing { last: Some(300), ..timing };
        assert_eq!(routine(EVERY).due(timing, 330), None);
    }

    #[test]
    fn a_time_before_it_was_saved_is_not_run() {
        let timing = Timing { since: 301, last: None, asked: None };
        assert_eq!(routine(EVERY).due(timing, 330), None);
        assert_eq!(routine(EVERY).due(timing, 360), Some(360));
    }

    #[test]
    fn a_paused_routine_runs_only_when_asked() {
        let paused = Routine { paused: true, ..routine(EVERY) };
        assert_eq!(paused.due(Timing::default(), 330), None);
        assert_eq!(paused.next(330), None);
        let asked = Timing { asked: Some(42), ..Timing::default() };
        assert_eq!(paused.due(asked, 330), Some(42));
        assert_eq!(routine("").due(Timing::default(), 330), None);
        assert_eq!(routine(EVERY).next(330), Some(360));
    }

    #[test]
    fn a_routine_is_refused_without_a_name_prompt_or_valid_schedule() {
        assert!(Routine { name: " ".into(), ..routine("") }.checked().is_err());
        assert!(Routine { prompt: "\n".into(), ..routine("") }.checked().is_err());
        assert!(routine("61 * * * *").checked().is_err());
        assert!(Routine { agent: Agent::Acp, ..routine("") }.checked().is_err());
        let checked = routine(" 15   0 * * * ").checked();
        assert_eq!(checked.ok().map(|routine| routine.schedule), Some("15 0 * * *".into()));
    }

    #[test]
    fn outcomes_keep_their_names() {
        for outcome in Outcome::ALL {
            assert_eq!(outcome.name().parse::<Outcome>().ok(), Some(outcome));
        }
    }
}
