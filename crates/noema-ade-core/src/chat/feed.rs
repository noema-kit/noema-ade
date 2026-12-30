//! What a chat's agent told in the turn under way, for readers besides the
//! one that reads its pane.
//!
//! A pane's output goes to one reader, the window's page, and the events made
//! of it go back with that read. A second reader, as a phone is, cannot take
//! them from the pane, so each batch is kept here too, by number, until the
//! turn after it begins: the agent's record tells a turn that ended. Nothing
//! is written anywhere.

use std::time::Duration;

use parking_lot::{Condvar, Mutex};
use serde::Serialize;

use super::{Event, Facts};

/// The most a feed keeps, in bytes of its events as JSON, as a pane's backlog.
const MOST: usize = 4 << 20;

pub(crate) struct Feed {
    state: Mutex<Told>,
    came: Condvar,
    most: usize,
}

#[derive(Default)]
struct Told {
    /// How many events were let go before those kept.
    gone: u64,
    /// The events kept, each with its size as JSON.
    events: Vec<(Event, usize)>,
    size: usize,
    /// Whether the last event ended a turn, so the next begins another.
    over: bool,
    /// What the agent said of itself, the latest of each thing, for a reader
    /// that missed the telling.
    facts: Facts,
    /// The pane closed, so nothing more comes.
    ended: bool,
}

/// What a reader of a feed is given.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Heard {
    pub events: Vec<Event>,
    /// The number of the last event there is: what to ask after next.
    pub to: u64,
    /// Whether events after the one asked after were let go unread. The
    /// record tells what they told.
    pub missed: bool,
}

impl Default for Feed {
    fn default() -> Self {
        Self::holding(MOST)
    }
}

impl Feed {
    fn holding(most: usize) -> Self {
        Self { state: Mutex::default(), came: Condvar::new(), most }
    }

    /// Adds what the agent told. The turn before goes once another begins,
    /// and a turn too long to keep whole loses its start.
    pub fn push(&self, events: &[Event]) {
        if events.is_empty() {
            return;
        }
        let mut told = self.state.lock();
        for event in events {
            if told.over {
                told.gone += told.events.len() as u64;
                told.events.clear();
                (told.size, told.over) = (0, false);
            }
            if let Event::Facts(facts) = event {
                merge(&mut told.facts, facts);
            }
            let size = serde_json::to_vec(event).map_or(0, |json| json.len());
            told.size += size;
            told.over = matches!(event, Event::Turn(_));
            told.events.push((event.clone(), size));
        }
        let mut let_go = 0;
        while told.size > self.most && let_go + 1 < told.events.len() {
            told.size -= told.events[let_go].1;
            let_go += 1;
        }
        told.events.drain(..let_go);
        told.gone += let_go as u64;
        self.came.notify_all();
    }

    /// Marks that nothing more comes, and lets every waiting reader go.
    pub fn end(&self) {
        self.state.lock().ended = true;
        self.came.notify_all();
    }

    /// Waits up to `wait` for events after the one numbered `after`, where 0
    /// asks for all there is. A reader that missed some is first told what
    /// the agent said of itself.
    pub fn after(&self, after: u64, wait: Duration) -> Heard {
        let mut told = self.state.lock();
        let nothing =
            |told: &mut Told| told.gone + told.events.len() as u64 <= after && !told.ended;
        self.came.wait_while_for(&mut told, nothing, wait);
        let missed = after < told.gone;
        let skip = usize::try_from(after.saturating_sub(told.gone)).unwrap_or(usize::MAX);
        let said =
            (missed && told.facts != Facts::default()).then(|| Event::Facts(told.facts.clone()));
        let kept = told.events.iter().skip(skip).map(|(event, _)| event.clone());
        Heard {
            events: said.into_iter().chain(kept).collect(),
            to: told.gone + told.events.len() as u64,
            missed,
        }
    }
}

/// Takes into `known` what `told` says anew: each setting whole, and the
/// latest commands, context and background work.
fn merge(known: &mut Facts, told: &Facts) {
    for setting in &told.settings {
        match known.settings.iter_mut().find(|known| known.name == setting.name) {
            Some(known) => known.clone_from(setting),
            None => known.settings.push(setting.clone()),
        }
    }
    if told.commands.is_some() {
        known.commands.clone_from(&told.commands);
    }
    if told.context.is_some() {
        known.context.clone_from(&told.context);
    }
    if told.jobs.is_some() {
        known.jobs.clone_from(&told.jobs);
    }
}

#[cfg(test)]
mod tests {
    use std::{sync::Arc, thread, time::Instant};

    use anyhow::{Context, Result, anyhow};

    use super::*;
    use crate::chat::{Fill, Setting, Turn};

    fn more(text: &str) -> Event {
        Event::More { id: "row".into(), text: text.into() }
    }

    fn turn() -> Event {
        Event::Turn(Turn { failed: false })
    }

    /// What the agent said of itself, which a reader that missed events is told first.
    fn facts_first(heard: &Heard) -> Result<&Facts> {
        match heard.events.first() {
            Some(Event::Facts(said)) => Ok(said),
            other => Err(anyhow!("facts come first, not {other:?}")),
        }
    }

    fn joined(reader: thread::JoinHandle<Heard>) -> Result<Heard> {
        reader.join().ok().context("the reader ran to its end")
    }

    fn text(event: &Event) -> Option<&str> {
        match event {
            Event::More { text, .. } => Some(text),
            Event::Turn(_) => Some("turn"),
            Event::Facts(_) => Some("facts"),
            _ => None,
        }
    }

    fn texts(heard: &Heard) -> Vec<&str> {
        heard.events.iter().filter_map(text).collect()
    }

    #[test]
    fn events_come_by_number_to_every_reader() {
        let feed = Feed::default();
        feed.push(&[more("one"), more("two")]);

        let first = feed.after(0, Duration::ZERO);
        assert_eq!((texts(&first), first.to, first.missed), (vec!["one", "two"], 2, false));
        // Another reader takes the same, and one that has them waits for more.
        assert_eq!(texts(&feed.after(1, Duration::ZERO)), ["two"]);
        assert_eq!(
            feed.after(2, Duration::ZERO),
            Heard { events: Vec::new(), to: 2, missed: false }
        );
        feed.push(&[more("three")]);
        assert_eq!(texts(&feed.after(2, Duration::ZERO)), ["three"]);
    }

    #[test]
    fn a_turn_that_ended_goes_when_the_next_begins() -> Result<()> {
        let feed = Feed::default();
        let context =
            Facts { context: Some(Fill { used: 7, ..Fill::default() }), ..Facts::default() };
        feed.push(&[Event::Facts(context), more("one"), turn()]);
        // The turn stays until something follows it, so a reader sees it end.
        assert_eq!(texts(&feed.after(1, Duration::ZERO)), ["one", "turn"]);
        feed.push(&[more("two")]);

        // A reader that kept up misses nothing.
        let kept_up = feed.after(3, Duration::ZERO);
        assert_eq!((texts(&kept_up), kept_up.to, kept_up.missed), (vec!["two"], 4, false));
        // One that did not is told so, with what the agent said of itself.
        let late = feed.after(0, Duration::ZERO);
        assert_eq!((texts(&late), late.to, late.missed), (vec!["facts", "two"], 4, true));
        let said = facts_first(&late)?;
        assert_eq!(said.context.as_ref().map(|fill| fill.used), Some(7));
        Ok(())
    }

    #[test]
    fn a_setting_told_again_replaces_what_was_known_of_it() -> Result<()> {
        let setting = |now: &str| Setting::new("model", "Model", Some(now.into()), Vec::new());
        let told =
            |now: &str| Event::Facts(Facts { settings: vec![setting(now)], ..Facts::default() });
        let feed = Feed::default();
        feed.push(&[told("one"), turn(), told("two"), turn(), more("next")]);

        let late = feed.after(0, Duration::ZERO);
        assert_eq!(facts_first(&late)?.settings, [setting("two")]);
        Ok(())
    }

    #[test]
    fn a_turn_too_long_to_keep_loses_its_start() {
        let feed = Feed::holding(200);
        let long = "x".repeat(80);
        feed.push(&[more(&long), more(&long), more("end")]);

        let heard = feed.after(0, Duration::ZERO);
        assert_eq!((texts(&heard).last().copied(), heard.to, heard.missed), (Some("end"), 3, true));
        assert!(heard.events.len() < 3);
    }

    #[test]
    fn a_reader_waits_for_what_comes_and_is_let_go_at_the_end() -> Result<()> {
        let feed = Arc::new(Feed::default());
        let reader = {
            let feed = Arc::clone(&feed);
            thread::spawn(move || feed.after(0, Duration::from_secs(10)))
        };
        // Each reader is given time to begin its wait, so what lets it go is what came.
        thread::sleep(Duration::from_millis(100));
        let began = Instant::now();
        feed.push(&[more("late")]);
        assert_eq!(texts(&joined(reader)?), ["late"]);
        assert!(began.elapsed() < Duration::from_secs(5));

        let reader = {
            let feed = Arc::clone(&feed);
            thread::spawn(move || feed.after(1, Duration::from_secs(10)))
        };
        thread::sleep(Duration::from_millis(100));
        let began = Instant::now();
        feed.end();
        assert_eq!(joined(reader)?.events, Vec::new());
        // It did not wait its time out.
        assert!(began.elapsed() < Duration::from_secs(5));
        Ok(())
    }
}
