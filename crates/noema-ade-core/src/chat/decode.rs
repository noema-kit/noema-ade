//! What the agents' decoders and drivers share: lines of JSON read into the
//! chat's terms, and the few rules every agent's rows follow.

use std::{
    cmp::Ordering,
    time::{SystemTime, UNIX_EPOCH},
};

use chrono::DateTime;
use serde_json::Value;

use super::{Asked, Choice, Hunk, Question, Row, State, Step, Task};
#[cfg(test)]
use super::{Event, Item};
use crate::control;
#[cfg(test)]
use anyhow::Result;

/// The most of a step's output that is passed on, in characters.
const OUTPUT: usize = 4000;

/// The whole lines `rest` holds once `printed` joins it, each with its end,
/// leaving a line not yet finished in `rest`. The rest moves once, however
/// many lines there are, as an agent's replay can hold thousands.
pub(crate) fn whole_lines(rest: &mut String, printed: &str) -> Vec<String> {
    rest.push_str(printed);
    let Some(end) = rest.rfind('\n') else { return Vec::new() };
    let lines = rest[..=end].split_inclusive('\n').map(str::to_owned).collect();
    rest.drain(..=end);
    lines
}

/// The lines of `bytes` that are text.
pub(crate) fn lines(bytes: &[u8]) -> impl Iterator<Item = &str> {
    bytes.split(|byte| *byte == b'\n').filter_map(|line| std::str::from_utf8(line).ok())
}

/// The text `value` holds under `key`, or none.
pub(crate) fn word(value: &Value, key: &str) -> String {
    value[key].as_str().unwrap_or_default().to_owned()
}

/// A time written as RFC 3339, in milliseconds since 1970.
pub(crate) fn millis(at: &Value) -> Option<u64> {
    let at = DateTime::parse_from_rfc3339(at.as_str()?).ok()?;
    u64::try_from(at.timestamp_millis()).ok()
}

/// Now, in milliseconds since 1970.
pub(crate) fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
}

/// `value` as a line to an agent.
pub(crate) fn line(value: &Value) -> String {
    format!("{value}\n")
}

/// A request's ID as an ask names it: JSON-RPC allows a number or a string.
pub(crate) fn request_id(id: &Value) -> String {
    id.as_str().map_or_else(|| id.to_string(), str::to_owned)
}

/// One of the agent's questions, with its choices, of which `many` may be
/// taken, and whether the person may answer in words of their own (`other`).
/// Agents call a question's fields alike, and name an option by itself or by
/// `label`.
pub(crate) fn question(asked: &Value, many: bool, other: bool) -> Question {
    let options = asked["options"].as_array().into_iter().flatten();
    Question {
        text: word(asked, "question"),
        choices: options
            .map(|option| Choice {
                label: option.as_str().map_or_else(|| word(option, "label"), str::to_owned),
                detail: word(option, "description"),
            })
            .collect(),
        many,
        other,
    }
}

/// The questions a call that asks the person puts, none of them answered yet.
pub(crate) fn asked(questions: &Value) -> Vec<Asked> {
    let questions = questions.as_array().into_iter().flatten();
    questions.map(|asked| Asked { question: word(asked, "question"), answer: Vec::new() }).collect()
}

/// The task list a call of ADE's `plan` gives, whichever agent made it: the
/// steps above the one in hand are done, and those below are to come.
pub(crate) fn planned(name: &str, input: &Value) -> Option<Row> {
    let (_, given) = control::called(name, input).filter(|(tool, _)| *tool == "plan")?;
    let now = given["now"].as_u64().unwrap_or(1);
    let steps = given["steps"].as_array()?.iter().filter_map(Value::as_str);
    let task = |(nth, step): (u64, &str)| Task {
        text: step.to_owned(),
        state: match nth.cmp(&now) {
            Ordering::Less => State::Done,
            Ordering::Equal => State::Running,
            Ordering::Greater => State::Pending,
        },
    };
    Some(Row::Tasks { tasks: (1..).zip(steps).map(task).collect() })
}

/// A call of one of ADE's tools as a step, told alike whichever agent made
/// it, as the page draws some of them: under the name `mcp__ade__show`, with
/// what the tool itself was given, and the agent's own words for it if any.
pub(crate) fn own(name: &str, input: &Value) -> Option<Step> {
    let (tool, given) = control::called(name, input)?;
    let title = input["toolSummary"].as_str().map(str::to_owned);
    Some(Step {
        title: title.unwrap_or_else(|| format!("{} · {tool}", control::SERVER)),
        input: given.to_string(),
        ..Step::running(&format!("mcp__{}__{tool}", control::SERVER))
    })
}

/// An answer as an agent keeps it: a choice or what was typed, or several.
pub(crate) fn answers(kept: &Value) -> Vec<String> {
    match kept {
        Value::String(one) if !one.is_empty() => vec![one.clone()],
        Value::Array(many) => many.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
        _ => Vec::new(),
    }
}

/// What an agent said of trouble: the last few lines of it, the oldest first.
#[derive(Default)]
pub(crate) struct Said(Vec<String>);

impl Said {
    pub(crate) fn keep(&mut self, said: &str) {
        if said.trim().is_empty() {
            return;
        }
        self.0.push(said.trim().to_owned());
        let over = self.0.len().saturating_sub(4);
        self.0.drain(..over);
    }

    pub(crate) fn told(&self) -> Option<String> {
        (!self.0.is_empty()).then(|| self.0.join("\n"))
    }
}

/// An effort level as a person reads it.
pub(crate) fn effort_label(level: &str) -> String {
    let mut letters = level.chars();
    match (level, letters.next()) {
        ("xhigh", _) => "Extra high".into(),
        (_, Some(first)) => first.to_uppercase().chain(letters).collect(),
        _ => String::new(),
    }
}

/// What an edit told as the text before and after it changed, as one hunk
/// from the first line that differs to the last, with a few lines around.
pub(crate) fn diff(old: &str, new: &str) -> Vec<Hunk> {
    const AROUND: usize = 3;
    let (old, new): (Vec<&str>, Vec<&str>) = (old.lines().collect(), new.lines().collect());
    let head = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
    let tail = (old[head..].iter().rev().zip(new[head..].iter().rev()))
        .take_while(|(a, b)| a == b)
        .count();
    let (gone, came) = (&old[head..old.len() - tail], &new[head..new.len() - tail]);
    if gone.is_empty() && came.is_empty() {
        return Vec::new();
    }
    let from = head.saturating_sub(AROUND);
    let after = &old[old.len() - tail..][..tail.min(AROUND)];
    let lines = (old[from..head].iter().map(|line| format!(" {line}")))
        .chain(gone.iter().map(|line| format!("-{line}")))
        .chain(came.iter().map(|line| format!("+{line}")))
        .chain(after.iter().map(|line| format!(" {line}")))
        .collect();
    let start = from as u64 + 1;
    vec![Hunk { old: start, new: start, lines }]
}

/// `text` cut at the most a step's output passes on, and whether it was cut.
pub(crate) fn clipped(text: &str) -> (String, bool) {
    match text.char_indices().nth(OUTPUT) {
        Some((end, _)) => (text[..end].to_owned(), true),
        None => (text.to_owned(), false),
    }
}

/// The rows `events` leave on screen: each as last told, where first told,
/// with the text added to it since.
#[cfg(test)]
pub(crate) fn rows(events: &[Event]) -> Vec<Item> {
    let mut rows: Vec<Item> = Vec::new();
    for event in events {
        match event {
            Event::Item(item) => match rows.iter_mut().find(|row| row.id == item.id) {
                Some(row) => *row = item.clone(),
                None => rows.push(item.clone()),
            },
            Event::More { id, text } => {
                let row = rows.iter_mut().find(|row| &row.id == id).expect("more of a row told");
                if let Row::Said { text: told, .. } | Row::Thought { text: told, .. } = &mut row.row
                {
                    told.push_str(text);
                }
            }
            _ => {}
        }
    }
    rows
}

/// The lines kept in `frames` that went `way`: "in" to the agent or "out" of it.
#[cfg(test)]
pub(crate) fn kept(frames: &str, way: &str) -> Result<Vec<Value>> {
    let mut kept = Vec::new();
    for line in frames.lines() {
        let frame: Value = serde_json::from_str(line)?;
        if frame["way"] == way {
            kept.push(frame["line"].clone());
        }
    }
    Ok(kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_output_is_cut_between_characters() {
        let long = "é".repeat(OUTPUT + 1);
        let (kept, cut) = clipped(&long);
        assert!(cut);
        assert_eq!(kept.chars().count(), OUTPUT);
        assert_eq!(clipped("short"), ("short".to_owned(), false));
    }

    #[test]
    fn ades_plan_is_the_list_whole_and_its_other_tools_steps_whichever_agent_calls_them() {
        let list = |now: Value| {
            let given = serde_json::json!({ "steps": ["Look", "Fix", "Test"], "now": now });
            let Some(Row::Tasks { tasks }) = planned("mcp_ade_plan", &given) else {
                panic!("{now}")
            };
            tasks.into_iter().map(|task| task.state).collect::<Vec<_>>()
        };
        let (done, running, pending) = (State::Done, State::Running, State::Pending);
        assert_eq!(list(Value::Null), [running, pending, pending]);
        assert_eq!(list(3.into()), [done, done, running]);
        // Until its steps are told it is a step like any other.
        assert_eq!(planned("mcp_ade_plan", &serde_json::json!({})), None);
        let given = serde_json::json!({ "path": "a.md", "toolSummary": "Show the notes" });
        let Some(shown) = own("mcp_ade_show", &given) else { panic!("a step") };
        assert_eq!(
            (shown.tool.as_str(), shown.title.as_str(), shown.input),
            ("mcp__ade__show", "Show the notes", given.to_string())
        );
        assert_eq!(planned("mcp_ade_show", &given), None);
        assert_eq!(own("mcp_docs_show", &given), None);
    }
}
