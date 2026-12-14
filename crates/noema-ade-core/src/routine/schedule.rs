//! When a routine runs: the five fields of `cron`, read in local time.
//!
//! The fields are the minute, the hour, the day of the month, the month and
//! the weekday, Sunday as 0 or 7. Each takes `*`, a number, a range `a-b`,
//! any of those with a step `/n`, and lists of them; months and weekdays
//! also go by their first three letters. As in `cron`, a day runs when it
//! matches either the day of the month or the weekday, if both are given.
//! `@hourly`, `@daily`, `@weekly`, `@monthly` and `@yearly` stand for theirs.

use std::str::FromStr;

use anyhow::{Context, Result, bail, ensure};
use chrono::{DateTime, Datelike, Local, TimeZone, Timelike};

/// How far ahead the next time is looked for.
const AHEAD: i64 = 366 * 24 * 60 * 60;

const MONTHS: [&str; 12] =
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS: [&str; 7] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/// A schedule, as the set of each field's values.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Schedule {
    minutes: u64,
    hours: u64,
    days: u64,
    months: u64,
    weekdays: u64,
    /// Whether both the day of the month and the weekday were given, so a
    /// day matching either runs.
    either: bool,
}

impl FromStr for Schedule {
    type Err = anyhow::Error;

    fn from_str(text: &str) -> Result<Self> {
        let text = match text.trim() {
            "@hourly" => "0 * * * *",
            "@daily" | "@midnight" => "0 0 * * *",
            "@weekly" => "0 0 * * 0",
            "@monthly" => "0 0 1 * *",
            "@yearly" | "@annually" => "0 0 1 1 *",
            text => text,
        };
        let fields: Vec<&str> = text.split_whitespace().collect();
        let [minute, hour, day, month, weekday] = fields.as_slice() else {
            bail!("A schedule has five fields: minute, hour, day, month and weekday");
        };
        let weekdays = field(weekday, 0, 7, &WEEKDAYS).context("In the weekday")?;
        Ok(Self {
            minutes: field(minute, 0, 59, &[]).context("In the minute")?,
            hours: field(hour, 0, 23, &[]).context("In the hour")?,
            days: field(day, 1, 31, &[]).context("In the day of the month")?,
            months: field(month, 1, 12, &MONTHS).context("In the month")?,
            // Sunday is both 0 and 7.
            weekdays: (weekdays | weekdays >> 7) & 0x7f,
            either: !day.starts_with('*') && !weekday.starts_with('*'),
        })
    }
}

/// The values a field names, each as a bit, from `low` to `high`. The
/// first of `names` stands for `low`.
fn field(text: &str, low: u32, high: u32, names: &[&str]) -> Result<u64> {
    let value = |word: &str| -> Result<u32> {
        let lower = word.to_ascii_lowercase();
        let value = match names.iter().position(|name| *name == lower) {
            Some(index) => low + u32::try_from(index)?,
            None => word.parse().with_context(|| format!("{word:?} is no number"))?,
        };
        ensure!((low..=high).contains(&value), "{value} is not from {low} to {high}");
        Ok(value)
    };
    let mut bits = 0;
    for part in text.split(',') {
        let (range, step) = match part.split_once('/') {
            Some((range, step)) => {
                (range, step.parse().with_context(|| format!("{step:?} is no step"))?)
            }
            None => (part, 1),
        };
        ensure!(step > 0, "A step is at least 1");
        let (first, last) = match range {
            "*" => (low, high),
            range => match range.split_once('-') {
                Some((first, last)) => (value(first)?, value(last)?),
                // A single value with a step runs from it to the end.
                None if part.contains('/') => (value(range)?, high),
                None => (value(range)?, value(range)?),
            },
        };
        ensure!(first <= last, "{range} runs backwards");
        for value in (first..=last).step_by(step) {
            bits |= 1 << value;
        }
    }
    Ok(bits)
}

impl Schedule {
    /// The latest time it runs after `after` and at or before `until`, both
    /// in Unix seconds.
    #[must_use]
    pub fn last(&self, after: i64, until: i64) -> Option<i64> {
        self.last_in(&Local, after, until)
    }

    /// The first time it runs after `after`, within a year.
    #[must_use]
    pub fn next(&self, after: i64) -> Option<i64> {
        self.next_in(&Local, after)
    }

    // Both walk whole minutes, an hour at a time through hours that do not
    // run, so a day of a change to or from summer time is read as the clock
    // shows it.

    fn last_in<Z: TimeZone>(&self, zone: &Z, after: i64, until: i64) -> Option<i64> {
        let mut at = until - until.rem_euclid(60);
        while at > after {
            let time = DateTime::from_timestamp(at, 0)?.with_timezone(zone);
            if !self.runs_in_hour(&time) {
                at -= i64::from(time.minute()) * 60 + 60;
            } else if self.minutes & (1 << time.minute()) == 0 {
                at -= 60;
            } else {
                return Some(at);
            }
        }
        None
    }

    fn next_in<Z: TimeZone>(&self, zone: &Z, after: i64) -> Option<i64> {
        let mut at = after - after.rem_euclid(60) + 60;
        while at <= after + AHEAD {
            let time = DateTime::from_timestamp(at, 0)?.with_timezone(zone);
            if !self.runs_in_hour(&time) {
                at += (60 - i64::from(time.minute())) * 60;
            } else if self.minutes & (1 << time.minute()) == 0 {
                at += 60;
            } else {
                return Some(at);
            }
        }
        None
    }

    /// Whether it runs on the day and in the hour of `time`.
    fn runs_in_hour<Z: TimeZone>(&self, time: &DateTime<Z>) -> bool {
        let day = self.days & (1 << time.day()) != 0;
        let weekday = self.weekdays & (1 << time.weekday().num_days_from_sunday()) != 0;
        let day = if self.either { day || weekday } else { day && weekday };
        day && self.months & (1 << time.month()) != 0 && self.hours & (1 << time.hour()) != 0
    }
}

#[cfg(test)]
mod tests {
    use chrono::{FixedOffset, Utc};

    use super::*;

    /// Unix seconds of a time in UTC.
    fn at(text: &str) -> i64 {
        DateTime::parse_from_rfc3339(text).map(|time| time.timestamp()).unwrap_or_default()
    }

    fn schedule(text: &str) -> Schedule {
        text.parse().unwrap_or_else(|error| panic!("{text}: {error:#}"))
    }

    #[test]
    fn the_latest_time_is_found_within_bounds() {
        let daily = schedule("15 0 * * *");
        let (from, to) = (at("2026-12-10T12:00:00Z"), at("2026-12-14T09:30:20Z"));
        assert_eq!(daily.last_in(&Utc, from, to), Some(at("2026-12-14T00:15:00Z")));
        // A bound at the time itself: after excludes it, until includes it.
        let time = at("2026-12-14T00:15:00Z");
        assert_eq!(daily.last_in(&Utc, time, to), None);
        assert_eq!(daily.last_in(&Utc, from, time), Some(time));
    }

    #[test]
    fn the_next_time_is_read_in_the_zone() {
        let weekdays = schedule("0 9 * * mon-fri");
        // Saturday 13 December 2026, 10:00 at UTC+8: next is Monday 09:00 there.
        let zone = FixedOffset::east_opt(8 * 3600).unwrap_or_else(|| unreachable!());
        let next = weekdays.next_in(&zone, at("2026-12-12T02:00:00Z"));
        assert_eq!(next, Some(at("2026-12-14T01:00:00Z")));
    }

    #[test]
    fn steps_lists_and_names_are_read() {
        let every = schedule("*/20 8-10,14 * jan,dec sun");
        let next = every.next_in(&Utc, at("2026-12-13T10:40:00Z"));
        assert_eq!(next, Some(at("2026-12-13T14:00:00Z")));
        // Sunday is 7 too.
        assert_eq!(schedule("0 0 * * 7"), schedule("@weekly"));
    }

    #[test]
    fn a_day_runs_by_its_date_or_its_weekday_when_both_are_given() {
        // The 1st, or any Monday.
        let either = schedule("0 0 1 * 1");
        let next = either.next_in(&Utc, at("2026-12-01T12:00:00Z"));
        assert_eq!(next, Some(at("2026-12-07T00:00:00Z")));
        let next = either.next_in(&Utc, at("2026-12-28T12:00:00Z"));
        assert_eq!(next, Some(at("2027-01-01T00:00:00Z")));
    }

    #[test]
    fn a_schedule_that_never_runs_has_no_next_time() {
        assert_eq!(schedule("0 0 31 2 *").next_in(&Utc, 0), None);
    }

    #[test]
    fn malformed_schedules_are_refused() {
        for text in [
            "",
            "* * * *",
            "60 * * * *",
            "* 24 * * *",
            "* * 0 * *",
            "5-1 * * * *",
            "*/0 * * * *",
            "* * * foo *",
        ] {
            assert!(text.parse::<Schedule>().is_err(), "{text:?} was taken");
        }
    }
}
