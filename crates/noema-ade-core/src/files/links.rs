//! A note's links as Obsidian shows them: the notes that link to it and the
//! links it makes, each resolved to its file or not yet created.
//!
//! A link is a wiki link, `[[name#heading|words]]`, or a Markdown one,
//! `[words](path)`, either embedded with `!`, outside code. They resolve as
//! the Markdown view follows them: a wiki link by name, first beside the note
//! and at the top folder, then the shortest path that ends in it; a Markdown
//! link by its path from the note's folder.

use std::{
    collections::HashSet,
    fs,
    path::{Component, Path},
};

use anyhow::Result;
use serde::Serialize;

use super::git;

/// The most backlinks listed.
const BACKLINKS_MOST: usize = 200;
/// How much of a line a backlink shows around its link.
const BEFORE: usize = 24;
const SHOWN: usize = 180;
/// The largest note read.
const NOTE_MOST: u64 = 2 << 20;

/// A note's links, from the folder they were found in.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Links {
    /// The links the note makes, each target once, in the order they come.
    pub outgoing: Vec<Outgoing>,
    /// The places in other notes that link to it.
    pub backlinks: Vec<Mention>,
}

/// A link a note makes.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Outgoing {
    /// What it names, as written.
    pub target: String,
    /// The file it leads to, from the folder, or `None` when none is there.
    pub path: Option<String>,
    /// The heading or block it names, after `#`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
    /// The first line that makes it, and how many times it is made.
    pub line: u64,
    pub count: u32,
    /// Whether it shows the file rather than leading to it.
    pub embed: bool,
}

/// A place in a note: the note, from the folder, its line counted from one,
/// and the line's text around what was found, which runs from `from` to `to`
/// in UTF-16 units, as the page counts.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Mention {
    pub path: String,
    pub line: u64,
    pub text: String,
    pub from: usize,
    pub to: usize,
}

/// A link found in a note's text.
#[derive(Debug, PartialEq, Eq)]
struct Found<'a> {
    target: &'a str,
    heading: Option<&'a str>,
    wiki: bool,
    embed: bool,
    /// The line counted from one, its text, and where the link runs in it,
    /// in bytes.
    line: u64,
    text: &'a str,
    start: usize,
    end: usize,
}

/// Whether a file is a note, whose links count.
fn is_note(path: &str) -> bool {
    Path::new(path).extension().is_some_and(|ending| {
        ending.eq_ignore_ascii_case("md") || ending.eq_ignore_ascii_case("markdown")
    })
}

/// A note's name as a wiki link writes it: its file's name without the ending.
fn stem(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    let lower = name.to_ascii_lowercase();
    [".md", ".markdown"]
        .iter()
        .find(|ending| lower.ends_with(**ending))
        .map_or(name, |ending| &name[..name.len() - ending.len()])
}

/// The lines of `text` outside fenced code, each with its number from one.
fn prose(text: &str) -> impl Iterator<Item = (u64, &str)> {
    let mut fence: Option<&str> = None;
    text.lines().zip(1..).filter_map(move |(line, number)| {
        let trimmed = line.trim_start();
        let mark = ["```", "~~~"].into_iter().find(|mark| trimmed.starts_with(mark));
        match (fence, mark) {
            (None, Some(mark)) => fence = Some(mark),
            (Some(open), Some(mark)) if open == mark => fence = None,
            (None, None) => return Some((number, line)),
            _ => {}
        }
        None
    })
}

/// The links in `text`, outside fenced code and code spans.
fn links_in(text: &str) -> Vec<Found<'_>> {
    let mut found = Vec::new();
    for (number, line) in prose(text) {
        scan(line, number, &mut found);
    }
    found
}

/// The links in one line, skipping code spans.
fn scan<'a>(line: &'a str, number: u64, found: &mut Vec<Found<'a>>) {
    let bytes = line.as_bytes();
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'`' => {
                let run = bytes[at..].iter().take_while(|&&byte| byte == b'`').count();
                let fence = &line[at..at + run];
                at = line[at + run..].find(fence).map_or(bytes.len(), |end| at + run + end + run);
            }
            b'[' => {
                let embed = at > 0 && bytes[at - 1] == b'!';
                let start = if embed { at - 1 } else { at };
                if let Some(link) = wiki_at(line, at).or_else(|| markdown_at(line, at)) {
                    let (target, heading, wiki, end) = link;
                    found.push(Found {
                        target,
                        heading,
                        wiki,
                        embed,
                        line: number,
                        text: line,
                        start,
                        end,
                    });
                    at = end;
                } else {
                    at += 1;
                }
            }
            _ => at += 1,
        }
    }
}

/// A wiki link starting at `at`: its name, heading, and where it ends.
fn wiki_at(line: &str, at: usize) -> Option<(&str, Option<&str>, bool, usize)> {
    let rest = line[at..].strip_prefix("[[")?;
    let close = rest.find("]]")?;
    let inner = &rest[..close];
    let named = inner.split('|').next()?;
    let (name, heading) = match named.split_once('#') {
        Some((name, heading)) => (name, Some(heading.trim())),
        None => (named, None),
    };
    let name = name.trim();
    // A link to a heading of the note itself names no note.
    if name.is_empty() && heading.is_none() {
        return None;
    }
    Some((name, heading, true, at + 2 + close + 2))
}

/// A Markdown link starting at `at`: where it leads, its heading, and where
/// it ends. A web address or another scheme is no file's link.
fn markdown_at(line: &str, at: usize) -> Option<(&str, Option<&str>, bool, usize)> {
    let rest = &line[at + 1..];
    // The words may hold brackets of their own, as `[a [b]](c)`.
    let mut depth = 0;
    let close = rest.char_indices().find_map(|(index, c)| match c {
        '[' => {
            depth += 1;
            None
        }
        ']' if depth == 0 => Some(index),
        ']' => {
            depth -= 1;
            None
        }
        _ => None,
    })?;
    let after = rest[close + 1..].strip_prefix('(')?;
    let (href, length) = if let Some(angled) = after.strip_prefix('<') {
        let end = angled.find('>')?;
        (&angled[..end], end + 2 + after[end + 2..].find(')')? + 1)
    } else {
        let end = after.find(')')?;
        let href = after[..end].split_whitespace().next().unwrap_or("");
        (href, end + 1)
    };
    let end = at + 1 + close + 2 + length;
    let href = href.strip_prefix("file://").unwrap_or(href);
    let scheme = href.split_once(':').is_some_and(|(scheme, after)| {
        !scheme.is_empty()
            && scheme.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
            && !after.chars().next().is_some_and(|c| c.is_ascii_digit())
    });
    if href.is_empty() || href.starts_with('#') || scheme {
        return None;
    }
    let (path, heading) = match href.split_once('#') {
        Some((path, heading)) => (path, Some(heading)),
        None => (href, None),
    };
    Some((path, heading, false, end))
}

/// `%20` and the like as the characters they stand for.
fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = |at: usize| bytes.get(at).and_then(|&byte| char::from(byte).to_digit(16));
        match (bytes[at], hex(at + 1), hex(at + 2)) {
            (b'%', Some(high), Some(low)) => {
                out.push(u8::try_from(high * 16 + low).unwrap_or(b'?'));
                at += 3;
            }
            (byte, ..) => {
                out.push(byte);
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// `path` with `.` and `..` worked out, or `None` when it leaves the top.
fn normal(path: &Path) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.components() {
        match part {
            Component::Normal(name) => parts.push(name.to_str()?),
            Component::ParentDir => {
                parts.pop()?;
            }
            _ => {}
        }
    }
    Some(parts.join("/"))
}

/// Where links lead under a folder: its files, from there.
struct Resolver<'a> {
    top: &'a Path,
    names: &'a [String],
    known: HashSet<&'a str>,
}

impl<'a> Resolver<'a> {
    fn new(top: &'a Path, names: &'a [String]) -> Self {
        Self { top, names, known: names.iter().map(String::as_str).collect() }
    }

    /// The file `found`, in the note at `from`, leads to, from the top.
    fn resolve(&self, found: &Found, from: &str) -> Option<String> {
        let here = from.rsplit_once('/').map_or("", |(folder, _)| folder);
        if found.wiki {
            let name = found.target.trim_start_matches('/');
            let has_ending = name.rsplit_once('.').is_some_and(|(_, ending)| {
                !ending.is_empty() && ending.chars().all(|c| c.is_alphanumeric() || c == '_')
            });
            let file = if has_ending { name.to_owned() } else { format!("{name}.md") };
            let beside = if here.is_empty() { file.clone() } else { format!("{here}/{file}") };
            for path in [&beside, &file] {
                if self.known.contains(path.as_str()) {
                    return Some(path.clone());
                }
            }
            let tail = format!("/{}", file.to_lowercase());
            return self
                .names
                .iter()
                .filter(|path| format!("/{}", path.to_lowercase()).ends_with(&tail))
                .min_by_key(|path| path.len())
                .cloned();
        }
        let target = decode(found.target);
        // A file's name with a line after it, as `notes.md:3`.
        let target = match target.rsplit_once(':') {
            Some((path, line)) if line.chars().all(|c| c.is_ascii_digit()) => path.to_owned(),
            _ => target,
        };
        let path = if let Some(full) = target.strip_prefix('/') {
            Path::new("/").join(full).strip_prefix(self.top).ok()?.to_owned()
        } else {
            Path::new(here).join(&target)
        };
        let path = normal(&path)?;
        (self.known.contains(path.as_str()) || self.top.join(&path).is_file()).then_some(path)
    }
}

/// A line's text around bytes `start` to `end`, and where they run in it.
fn mention(path: &str, line: u64, text: &str, start: usize, end: usize) -> Mention {
    let mut from = text[..start].char_indices().rev().nth(BEFORE).map_or(0, |(at, _)| at);
    let cut = from > 0;
    // Leading space adds nothing.
    while text[from..start].starts_with(char::is_whitespace) {
        from += text[from..].chars().next().map_or(1, char::len_utf8);
    }
    let to = text[start..].char_indices().nth(SHOWN).map_or(text.len(), |(at, _)| start + at);
    let shown = &text[from..to.max(end).min(text.len())];
    let units = |part: &str| part.encode_utf16().count();
    let lead = usize::from(cut);
    let text =
        format!("{}{shown}{}", if cut { "…" } else { "" }, if to < text.len() { "…" } else { "" });
    let at = lead + units(&shown[..start - from]);
    Mention {
        path: path.to_owned(),
        line,
        text,
        from: at,
        to: at + units(&shown[start - from..end.min(from + shown.len()) - from]),
    }
}

/// The text of the note at `path`, unless it is large or not text.
fn read(path: &Path) -> Option<String> {
    if fs::metadata(path).ok()?.len() > NOTE_MOST {
        return None;
    }
    fs::read_to_string(path).ok()
}

/// The links of the note at `path` under `folder`, both ways.
pub(super) fn links(folder: &Path, path: &Path) -> Result<Links> {
    let top = folder.canonicalize()?;
    let real = path.canonicalize()?;
    let Ok(within) = real.strip_prefix(&top) else { return Ok(Links::default()) };
    let me = within.display().to_string();
    let (names, _) = git::names(&top);
    let resolver = Resolver::new(&top, &names);
    let mut links = Links::default();

    // Out: the note's own links.
    if is_note(&me)
        && let Some(text) = read(&real)
    {
        let found = links_in(&text);
        // A link to a heading of the note itself leads nowhere else.
        for link in found.iter().filter(|link| !link.target.is_empty()) {
            let path = resolver.resolve(link, &me);
            let same = |out: &Outgoing| {
                out.path.is_some() && out.path == path
                    || out.path.is_none() && path.is_none() && out.target == link.target
            };
            if let Some(out) = links.outgoing.iter_mut().find(|out| same(out)) {
                out.count += 1;
                continue;
            }
            links.outgoing.push(Outgoing {
                target: link.target.to_owned(),
                path,
                heading: link.heading.filter(|heading| !heading.is_empty()).map(str::to_owned),
                line: link.line,
                count: 1,
                embed: link.embed,
            });
        }
    }

    // In: the notes that link here, among those that hold its name.
    let name = stem(&me);
    let file = me.rsplit('/').next().unwrap_or(&me);
    let holding = git::holding(&top, &[name, file, &file.replace(' ', "%20")])?;
    for note in holding.iter().filter(|note| is_note(note) && **note != me) {
        let Some(text) = read(&top.join(note)) else { continue };
        for link in links_in(&text) {
            if links.backlinks.len() < BACKLINKS_MOST
                && resolver.resolve(&link, note).as_deref() == Some(me.as_str())
            {
                links.backlinks.push(mention(note, link.line, link.text, link.start, link.end));
            }
        }
    }
    Ok(links)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_found_outside_code() {
        let text = "See [[notes#Two|the notes]] and ![](pics/a%20b.png).\n\
            `[[not a link]]` [web](https://example.com) [here](#top)\n\
            ```\n[[fenced]]\n```\n\
            [[#Heading]] [x](<with space.md>) [line](notes.md:3)";
        let found: Vec<_> = links_in(text)
            .iter()
            .map(|link| (link.target, link.heading, link.wiki, link.embed, link.line))
            .collect();
        assert_eq!(
            found,
            [
                ("notes", Some("Two"), true, false, 1),
                ("pics/a%20b.png", None, false, true, 1),
                ("", Some("Heading"), true, false, 6),
                ("with space.md", None, false, false, 6),
                ("notes.md:3", None, false, false, 6),
            ]
        );
        let first = &links_in(text)[0];
        assert_eq!(&text[first.start..first.end], "[[notes#Two|the notes]]");
    }

    #[test]
    fn a_mention_shows_its_place_in_the_page_s_units() {
        let shown = mention("a.md", 1, "  记 [[note]]", 6, 14);
        assert_eq!((shown.text.as_str(), shown.from, shown.to), ("记 [[note]]", 2, 10));
    }

    #[test]
    fn a_note_s_links_resolve_both_ways() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let top = folder.path();
        fs::create_dir_all(top.join("docs/deep"))?;
        fs::write(
            top.join("docs/routines.md"),
            "Runs as [[store]] says, and [chat](../chat.md#Turns).\nSee [[missing]]. The store again: [[store]].\n",
        )?;
        fs::write(top.join("docs/deep/store.md"), "Kept.\n")?;
        fs::write(top.join("chat.md"), "")?;
        fs::write(
            top.join("readme.md"),
            "The [[routines]] run nightly; routines also [here](docs/routines.md).\n```\n[[routines]]\n```\nPlain routines.\n",
        )?;

        let links = links(top, &top.join("docs/routines.md"))?;
        let out: Vec<_> = links
            .outgoing
            .iter()
            .map(|out| (out.target.as_str(), out.path.as_deref(), out.count))
            .collect();
        assert_eq!(
            out,
            [
                ("store", Some("docs/deep/store.md"), 2),
                ("../chat.md", Some("chat.md"), 1),
                ("missing", None, 1)
            ]
        );
        assert_eq!(links.outgoing[1].heading.as_deref(), Some("Turns"));
        // Offsets count UTF-16 units, as the page does, so the "…" a cut line starts with is one.
        let marked = |mention: &Mention| {
            let units: Vec<u16> = mention.text.encode_utf16().collect();
            String::from_utf16_lossy(&units[mention.from..mention.to])
        };
        let back: Vec<_> = links
            .backlinks
            .iter()
            .map(|mention| (mention.path.as_str(), mention.line, marked(mention)))
            .collect();
        assert_eq!(
            back,
            [
                ("readme.md", 1, "[[routines]]".into()),
                ("readme.md", 1, "[here](docs/routines.md)".into())
            ]
        );
        Ok(())
    }
}
