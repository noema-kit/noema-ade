//! Files the page loads by address: the pictures, PDFs, sound and film it
//! shows. They may be of any size, and a player asks for one a part at a time.
//!
//! An address is `KEY/MODIFIED-SIZE/path`. A browser lets any page ask this
//! machine for a picture, so the key, made anew each run and told to ADE's
//! own page alone, is what lets a file be read. The time and length are those
//! the file was opened at, so no address gives parts of two versions of it.

use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    ops::Range,
    path::Path,
    sync::LazyLock,
};

use serde::Serialize;
use uuid::Uuid;

use super::{Stamp, stamp, target::encode};
use crate::pane::link::decode;

/// The most bytes given of a part asked for. A player asks on from where it ends.
const PART_MOST: u64 = 4 << 20;
/// The largest file given whole, as the page asks for a picture.
const WHOLE_MOST: u64 = 256 << 20;

/// What is asked for with every address of this run.
static KEY: LazyLock<String> = LazyLock::new(|| Uuid::new_v4().simple().to_string());

/// What the page shows a file as, when not as text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Shows {
    Picture,
    Audio,
    Video,
    Pdf,
}

/// The answer to a request for a file by its address, as HTTP has it.
#[derive(Debug, PartialEq, Eq)]
pub struct Answer {
    pub status: u16,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

impl Answer {
    fn refused(status: u16) -> Self {
        Self { status, headers: Vec::new(), body: Vec::new() }
    }
}

/// What the file at `path` is shown as, by its name's ending, and its media
/// type, or `None` for one that is read as text.
pub(super) fn kind(path: &Path) -> Option<(Shows, &'static str)> {
    use Shows::{Audio, Pdf, Picture, Video};
    let ending = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ending.as_str() {
        "png" => (Picture, "image/png"),
        "jpg" | "jpeg" => (Picture, "image/jpeg"),
        "gif" => (Picture, "image/gif"),
        "webp" => (Picture, "image/webp"),
        "avif" => (Picture, "image/avif"),
        "bmp" => (Picture, "image/bmp"),
        "ico" => (Picture, "image/x-icon"),
        "svg" => (Picture, "image/svg+xml"),
        "heic" | "heif" => (Picture, "image/heic"),
        "tif" | "tiff" => (Picture, "image/tiff"),
        "jxl" => (Picture, "image/jxl"),
        "mp3" => (Audio, "audio/mpeg"),
        "m4a" => (Audio, "audio/mp4"),
        "aac" => (Audio, "audio/aac"),
        "wav" => (Audio, "audio/wav"),
        "aif" | "aiff" => (Audio, "audio/aiff"),
        "flac" => (Audio, "audio/flac"),
        "ogg" | "oga" | "opus" => (Audio, "audio/ogg"),
        "mp4" | "m4v" => (Video, "video/mp4"),
        "mov" => (Video, "video/quicktime"),
        "webm" => (Video, "video/webm"),
        "ogv" => (Video, "video/ogg"),
        "mkv" => (Video, "video/x-matroska"),
        "3gp" => (Video, "video/3gpp"),
        "pdf" => (Pdf, "application/pdf"),
        _ => return None,
    })
}

/// The address the page loads the file at `path` by, as it was when `opened`.
pub(super) fn address(path: &Path, opened: Stamp) -> String {
    let path = encode(&path.display().to_string());
    format!("{}/{}-{}{path}", *KEY, opened.modified, opened.size)
}

/// Answers a request for the file at `address`: the part `range` names, as
/// HTTP's `bytes=0-99`, or the whole. Nothing is said of a file under an
/// address this run did not give, or one changed since it was given.
#[must_use]
pub fn answer(address: &str, range: Option<&str>) -> Answer {
    let Some((path, size)) = given(address) else {
        return Answer::refused(404);
    };
    let path = Path::new(&path);
    let Some((_, kind)) = kind(path) else {
        return Answer::refused(404);
    };
    let (status, part) = match range.map(|range| part(range, size)) {
        Some(Some(part)) => (206, part),
        Some(None) => {
            let headers = vec![("Content-Range", format!("bytes */{size}"))];
            return Answer { headers, ..Answer::refused(416) };
        }
        None if size > WHOLE_MOST => return Answer::refused(413),
        None => (200, 0..size),
    };
    let Some(body) = read(path, &part) else {
        return Answer::refused(404);
    };
    let mut headers = vec![
        ("Content-Type", kind.to_owned()),
        ("Accept-Ranges", "bytes".to_owned()),
        // A picture may be a document with scripts of its own, as an SVG is: opened by itself, it runs none.
        ("Content-Security-Policy", "sandbox".to_owned()),
        ("X-Content-Type-Options", "nosniff".to_owned()),
    ];
    if status == 206 {
        headers.push(("Content-Range", format!("bytes {}-{}/{size}", part.start, part.end - 1)));
    }
    Answer { status, headers, body }
}

/// The path that `address` was given for, and the file's length, if this run
/// gave it and the file is still as it was.
fn given(address: &str) -> Option<(String, u64)> {
    let (opened, path) = address.strip_prefix(KEY.as_str())?.strip_prefix('/')?.split_once('/')?;
    let (modified, size) = opened.split_once('-')?;
    let opened = Stamp { modified: modified.parse().ok()?, size: size.parse().ok()? };
    let path = decode(&format!("/{path}"));
    (stamp(Path::new(&path)) == Some(opened)).then_some((path, opened.size))
}

/// The bytes that `range` asks for of a file `size` long, as far as one
/// answer goes: `bytes=0-99`, `bytes=100-` or the last ones, `bytes=-100`.
/// `None` for any that are not there.
fn part(range: &str, size: u64) -> Option<Range<u64>> {
    let (from, to) = range.strip_prefix("bytes=")?.split_once('-')?;
    let (from, to) = match (from, to) {
        ("", last) => (size.saturating_sub(last.parse().ok()?), size),
        (from, "") => (from.parse().ok()?, size),
        (from, to) => (from.parse().ok()?, to.parse::<u64>().ok()?.saturating_add(1).min(size)),
    };
    (from < to).then(|| from..to.min(from + PART_MOST))
}

/// The bytes at `part` of the file at `path`, or `None` when they are no longer there.
fn read(path: &Path, part: &Range<u64>) -> Option<Vec<u8>> {
    let length = part.end - part.start;
    let mut file = fs::File::open(path).ok()?;
    file.seek(SeekFrom::Start(part.start)).ok()?;
    let mut body = Vec::with_capacity(usize::try_from(length).ok()?);
    file.take(length).read_to_end(&mut body).ok()?;
    (body.len() as u64 == length).then_some(body)
}

#[cfg(test)]
mod tests {
    use anyhow::{Context, Result};

    use super::*;

    /// The address of a file of `bytes` named `name` in `folder`.
    fn addressed(folder: &Path, name: &str, bytes: &[u8]) -> Result<String> {
        let path = folder.join(name);
        fs::write(&path, bytes)?;
        Ok(address(&path, stamp(&path).context("The file is there")?))
    }

    #[test]
    fn a_file_is_given_whole_or_in_parts() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let address = addressed(folder.path(), "a b#1?.pdf", b"0123456789")?;
        let said = |range| {
            let answer = answer(&address, range);
            let part = answer.headers.iter().find(|(name, _)| *name == "Content-Range");
            let part = part.map(|(_, value)| value.clone());
            (answer.status, part, String::from_utf8_lossy(&answer.body).into_owned())
        };
        assert_eq!(said(None), (200, None, "0123456789".into()));
        let part = |span: &str, body: &str| (206, Some(format!("bytes {span}/10")), body.into());
        assert_eq!(said(Some("bytes=0-1")), part("0-1", "01"));
        assert_eq!(said(Some("bytes=7-")), part("7-9", "789"));
        assert_eq!(said(Some("bytes=-3")), part("7-9", "789"));
        assert_eq!(said(Some("bytes=8-99")), part("8-9", "89"));
        let missed = (416, Some("bytes */10".into()), String::new());
        for range in ["bytes=10-", "bytes=4-2", "bytes=0-1,4-5", "lines=1-2"] {
            assert_eq!(said(Some(range)), missed, "{range}");
        }
        Ok(())
    }

    #[test]
    fn a_long_part_ends_early() {
        let size = 3 * PART_MOST;
        assert_eq!(part("bytes=0-", size), Some(0..PART_MOST));
        assert_eq!(part("bytes=5-", size), Some(5..PART_MOST + 5));
        assert_eq!(part(&format!("bytes={}-", size - 5), size), Some(size - 5..size));
    }

    #[test]
    fn only_an_address_given_this_run_is_answered() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let address = addressed(folder.path(), "dot.png", b"png")?;
        assert_eq!(answer(&address, None).status, 200);
        let (_, rest) = address.split_once('/').context("An address starts with its key")?;
        for other in [rest.to_owned(), format!("/{rest}"), format!("0000/{rest}")] {
            assert_eq!(answer(&other, None), Answer::refused(404), "{other}");
        }
        // What is not shown by address is not given under one, whoever makes it.
        let note = addressed(folder.path(), "note.html", b"<p>")?;
        assert_eq!(answer(&note, None).status, 404);
        // Nor is a file that is another now, as a PDF built again.
        fs::write(folder.path().join("dot.png"), b"other")?;
        assert_eq!(answer(&address, None).status, 404);
        Ok(())
    }
}
