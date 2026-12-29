//! Files and folders as the side panel shows them: a folder's entries, a file
//! to read and save, every file's name and where text occurs, the changes of
//! the repository a pane works in against a base, each with its text before,
//! the repositories and worktrees to compare in, and the files a session's
//! agent wrote; a repository's state and branches, and what Source Control
//! does there; and a note's links both ways. A picture, a PDF, sound and film
//! are loaded by the page itself, from an address given for each. The
//! system's own panel chooses a folder or a file.
//!
//! ADE keeps none of it. A file is read when asked for and written only when
//! the person saves it, and only if nothing else changed it since it was read;
//! files are made, moved, copied and put in the Trash, and Git changes a
//! repository, only when the person asks.

mod choose;
mod git;
mod links;
mod manage;
mod scm;
mod shown;
mod target;
pub(crate) mod written;

use std::{
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};

pub use self::{
    choose::{Panel, choose},
    git::{Base, Change, Changes, Commit, Kind, Match, Repo},
    links::{Links, Mention, Outgoing},
    scm::{Act, Branch, Status},
    shown::{Answer, Shows, answer},
    target::Target,
};
pub(crate) use self::{git::to_top, manage::trash, written::Written};
use crate::model::{SessionKey, folder::from_label};

/// The most text an editor opens. A larger file opens in its own app.
const TEXT_MOST: u64 = 4 << 20;
/// The most text a table is drawn from, of which only the rows in view are.
const TABLE_MOST: u64 = 64 << 20;
/// The most entries a folder lists. A folder of more says how many it left out.
const ENTRIES_MOST: usize = 2000;
/// How far into a file a zero byte marks it as not text, as Git looks.
const SNIFF: usize = 8000;
/// Entries a tree never shows: Git's own folder, and the Finder's notes.
const HIDDEN: [&str; 2] = [".git", ".DS_Store"];

/// A request about files.
#[derive(Debug, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    /// The entries of each folder, folders first.
    List { folders: Vec<String> },
    /// A file's text, or the address the page loads it by.
    Read { path: String },
    /// When each file last changed, to notice a change made elsewhere. A file
    /// that is gone answers null.
    Stat { paths: Vec<String> },
    /// Saves `text` to the file at `path`, which must be there. Refused, and
    /// answered with `conflict`, when the file changed since `opened`, unless
    /// `force` says to write over it.
    Write {
        path: String,
        text: String,
        opened: Option<Stamp>,
        #[serde(default)]
        force: bool,
    },
    /// The changes of the repository that holds `folder` against `base`, a
    /// branch's since it left `against` and a commit's being those of the
    /// commit `against`, and with `session`, the files that session's agent
    /// wrote.
    Changes {
        folder: String,
        session: Option<SessionKey>,
        #[serde(default)]
        base: Base,
        against: Option<String>,
    },
    /// A changed file's text before, against `base` and under its old name
    /// `from` if it was renamed, and the file after.
    Diff {
        path: String,
        from: Option<String>,
        #[serde(default)]
        base: Base,
        against: Option<String>,
    },
    /// The state of the repository that holds `folder`: its branch, and what
    /// is staged, what is not and what is unmerged.
    Status { folder: String },
    /// The branches of the repository that holds `folder`.
    Branches { folder: String },
    /// The commits of the branch checked out in the repository that holds
    /// `folder`, the latest first.
    Log { folder: String },
    /// Does `act` in the repository that holds `folder`.
    Git { folder: String, act: Act },
    /// The links of the note at `path` both ways, among the files under `folder`.
    Links { folder: String, path: String },
    /// The repositories and worktrees to compare in: the one holding
    /// `folder`, and those a session's agent worked in, the latest first.
    Repos { folder: String, session: Option<SessionKey> },
    /// Every file's name under `folder`, from there.
    Names { folder: String },
    /// Where `text` occurs under `folder`, in either case.
    Grep { folder: String, text: String },
    /// Each path as the system names it, with `~` and links followed, so
    /// that two spellings of one folder compare equal; as given where
    /// nothing is there.
    Real { paths: Vec<String> },
    /// Makes an empty file at `path`, or a folder with `dir`.
    Create {
        path: String,
        #[serde(default)]
        dir: bool,
    },
    /// Moves a file or folder, which renames it within its folder.
    Move { from: String, to: String },
    /// Copies a file or folder into `folder`, under a free name.
    Copy { from: String, folder: String },
    /// Moves a file or folder to the Trash.
    Trash { path: String },
    /// Opens a file or folder in its own app, as the Finder would. An app or
    /// a program is shown in its folder rather than run, as anything is with
    /// `reveal`.
    Outside {
        path: String,
        #[serde(default)]
        reveal: bool,
    },
    /// Asks the person to choose a folder, or a file, in the system's panel,
    /// starting in `start`. The desktop window shows its own; see [`choose`].
    Choose {
        #[serde(default)]
        folder: bool,
        start: String,
    },
}

/// The answer to a [`Request`], holding only what that request asks for.
#[derive(Debug, Default, Serialize)]
pub struct Reply {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folders: Option<Vec<Listing>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<File>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stamps: Option<Vec<Option<Stamp>>>,
    /// Whether a save was refused because the file changed since it was opened.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conflict: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changes: Option<Changes>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diff: Option<Diff>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repos: Option<Vec<Repo>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<Status>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branches: Option<Vec<Branch>>,
    /// A repository's commits, or nothing for a folder in none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commits: Option<Vec<Commit>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub links: Option<Links>,
    /// Where a new worktree or a copy was made, or where in the Trash a file
    /// went, if the system tells.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub names: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matches: Option<Vec<Match>>,
    /// How many names were left out, or whether more places or commits were found.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<usize>,
    /// The folder or file chosen, unless the person cancelled.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chosen: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paths: Option<Vec<String>>,
}

/// When a file last changed, to the millisecond, and its length. A file that
/// differs in either changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stamp {
    pub modified: u64,
    pub size: u64,
}

/// A folder's entries.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Listing {
    pub folder: String,
    pub entries: Vec<Entry>,
    /// How many entries were left out of a long folder.
    pub more: usize,
    /// Whether the folder is gone.
    pub missing: bool,
}

/// A file or a folder in a listing.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub name: String,
    pub dir: bool,
    /// Whether the repository ignores it.
    pub ignored: bool,
}

/// A file as the page opens it: its text, or what it is shown as and the
/// address to load it by, both for a picture that is text, or neither when it
/// is too large or not text.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct File {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shows: Option<Shows>,
    /// Where the page loads it, which [`answer`] answers.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    pub stamp: Option<Stamp>,
    /// Whether it is neither text nor shown as anything else.
    pub binary: bool,
    /// Whether it is too large to edit. A table's text comes all the same.
    pub large: bool,
    /// Whether the person may save it: text that reads back as it was, in a
    /// file they can write.
    pub writable: bool,
}

/// A changed file before and after.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Diff {
    /// The text before, or `None` for a file that is new.
    pub before: Option<String>,
    /// Whether the version before is not text.
    pub binary: bool,
    /// The file after, or `None` when it was deleted: the work tree's, or the
    /// index's or a commit's when that is what is compared, which cannot be
    /// saved.
    pub file: Option<File>,
}

/// Answers a request. `written` finds the files a session wrote, and `worked`
/// the folders it worked in, the latest first. Each reads the session's
/// records, so is asked only where the request names a session.
pub fn handle(
    request: Request,
    written: impl FnOnce(&SessionKey) -> Result<Vec<PathBuf>>,
    worked: impl FnOnce(&SessionKey) -> Result<Vec<PathBuf>>,
) -> Result<Reply> {
    let mut reply = Reply::default();
    match request {
        Request::List { folders } => {
            let mut listings: Vec<_> =
                folders.iter().map(|folder| list(&from_label(folder))).collect();
            git::mark_ignored(&mut listings);
            reply.folders = Some(listings);
        }
        // A file's path comes whole from the page, so a name ending in a space keeps it.
        Request::Read { path } => reply.file = Some(read(Path::new(&path))?),
        Request::Stat { paths } => {
            reply.stamps = Some(paths.iter().map(|path| stamp(Path::new(path))).collect());
        }
        Request::Write { path, text, opened, force } => {
            let path = Path::new(&path);
            let now = stamp(path);
            if !force && opened.is_some() && now != opened {
                reply.conflict = Some(true);
            } else {
                write(path, &text)?;
                reply.conflict = Some(false);
            }
            reply.file = Some(File {
                path: path.display().to_string(),
                stamp: stamp(path),
                writable: true,
                ..File::default()
            });
        }
        Request::Changes { folder, session, base, against } => {
            let mut changes = git::changes(&from_label(&folder), base, against.as_deref())?;
            if let (Some(session), Some(root)) = (session, changes.root.clone()) {
                let root = PathBuf::from(root);
                let mut wrote: Vec<_> = written(&session)?
                    .iter()
                    .filter_map(|path| path.strip_prefix(&root).ok())
                    .map(|path| path.display().to_string())
                    .collect();
                wrote.sort();
                wrote.dedup();
                changes.written = Some(wrote);
            }
            reply.changes = Some(changes);
        }
        Request::Diff { path, from, base, against } => {
            reply.diff = Some(diff(Path::new(&path), from.as_deref(), base, against.as_deref())?);
        }
        Request::Status { folder } => reply.status = Some(scm::status(&from_label(&folder))?),
        Request::Branches { folder } => reply.branches = Some(scm::branches(&from_label(&folder))?),
        Request::Log { folder } => {
            if let Some((commits, more)) = git::log(&from_label(&folder))? {
                (reply.commits, reply.more) = (Some(commits), Some(usize::from(more)));
            }
        }
        Request::Git { folder, act } => reply.place = scm::act(&from_label(&folder), act)?,
        Request::Links { folder, path } => {
            reply.links = Some(links::links(&from_label(&folder), Path::new(&path))?);
        }
        Request::Repos { folder, session } => {
            let mut folders = Vec::new();
            if let Some(session) = session {
                folders = worked(&session)?;
                let wrote = written(&session)?;
                folders.extend(wrote.iter().filter_map(|path| path.parent()).map(Path::to_owned));
            }
            reply.repos = Some(git::repos(&from_label(&folder), &folders));
        }
        Request::Names { folder } => {
            let (names, more) = git::names(&from_label(&folder));
            (reply.names, reply.more) = (Some(names), Some(more));
        }
        Request::Real { paths } => {
            let real = |path: &String| {
                let path = from_label(path);
                fs::canonicalize(&path).unwrap_or(path).display().to_string()
            };
            reply.paths = Some(paths.iter().map(real).collect());
        }
        Request::Grep { folder, text } => {
            let (matches, more) = git::grep(&from_label(&folder), &text)?;
            (reply.matches, reply.more) = (Some(matches), Some(usize::from(more)));
        }
        Request::Create { path, dir } => manage::create(Path::new(&path), dir)?,
        Request::Move { from, to } => manage::relocate(Path::new(&from), Path::new(&to))?,
        Request::Copy { from, folder } => {
            let copied = manage::copy(Path::new(&from), Path::new(&folder))?;
            reply.place = Some(copied.display().to_string());
        }
        Request::Trash { path } => {
            reply.place = manage::trash(Path::new(&path))?.map(|path| path.display().to_string());
        }
        Request::Outside { path, reveal: true } => crate::pane::link::reveal(Path::new(&path))?,
        Request::Outside { path, .. } => crate::pane::link::open(&path, &from_label("~"))?,
        Request::Choose { folder, start } => reply.chosen = choose(folder, &start, None)?,
    }
    Ok(reply)
}

/// A folder's entries, folders first, then by name in either case, without
/// Git's own folder. [`git::mark_ignored`] marks those its repository ignores.
fn list(folder: &Path) -> Listing {
    let label = folder.display().to_string();
    let Ok(read) = fs::read_dir(folder) else {
        return Listing { folder: label, entries: Vec::new(), more: 0, missing: true };
    };
    let mut entries: Vec<Entry> = read
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            // A link counts as what it leads to, so a linked folder unfolds.
            let dir = fs::metadata(entry.path()).is_ok_and(|meta| meta.is_dir());
            Some(Entry { name, dir, ignored: false })
        })
        .filter(|entry| !HIDDEN.contains(&entry.name.as_str()))
        .collect();
    entries.sort_by_cached_key(|entry| (!entry.dir, entry.name.to_lowercase()));
    let more = entries.len().saturating_sub(ENTRIES_MOST);
    entries.truncate(ENTRIES_MOST);
    Listing { folder: label, entries, more, missing: false }
}

/// When the file at `path` last changed, and its length, or `None` when
/// nothing is there.
fn stamp(path: &Path) -> Option<Stamp> {
    let meta = fs::metadata(path).ok()?;
    let since = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(Stamp { modified: u64::try_from(since.as_millis()).ok()?, size: meta.len() })
}

/// The file at `path` as the page opens it.
fn read(path: &Path) -> Result<File> {
    let meta = fs::metadata(path).with_context(|| format!("Nothing is at {}", path.display()))?;
    if meta.is_dir() {
        bail!("{} is a folder", path.display());
    }
    // Reading a pipe or a device would wait for ever.
    if !meta.is_file() {
        bail!("{} is not a file", path.display());
    }
    let mut file = File { path: path.display().to_string(), stamp: stamp(path), ..File::default() };
    if let (Some((shows, _)), Some(stamp)) = (shown::kind(path), file.stamp) {
        file.shows = Some(shows);
        file.address = Some(shown::address(path, stamp));
        // An SVG is text as well, to read and edit as such.
        if !ends(path, &["svg"]) {
            return Ok(file);
        }
    }
    file.large = meta.len() > TEXT_MOST;
    if file.large && (!ends(path, &["csv", "tsv"]) || meta.len() > TABLE_MOST) {
        return Ok(file);
    }
    let bytes = fs::read(path).with_context(|| format!("Read {}", path.display()))?;
    match text_of(bytes) {
        Some((text, exact)) => {
            file.writable = exact && !file.large && !meta.permissions().readonly();
            file.text = Some(text);
        }
        None => file.binary = true,
    }
    Ok(file)
}

/// Whether the name of the file at `path` ends in one of `endings`, in either case.
fn ends(path: &Path, endings: &[&str]) -> bool {
    path.extension()
        .and_then(|ending| ending.to_str())
        .is_some_and(|ending| endings.iter().any(|one| one.eq_ignore_ascii_case(ending)))
}

/// `bytes` as text, and whether it reads back as the same bytes, or `None`
/// for what is not text: a zero byte near the start, as Git judges it.
fn text_of(bytes: Vec<u8>) -> Option<(String, bool)> {
    if bytes[..bytes.len().min(SNIFF)].contains(&0) {
        return None;
    }
    Some(match String::from_utf8(bytes) {
        Ok(text) => (text, true),
        // Text in another encoding shows, but saving it would change it.
        Err(error) => (String::from_utf8_lossy(error.as_bytes()).into_owned(), false),
    })
}

/// Saves `text` over the file at `path`, in place, so the file keeps its
/// permissions and whatever links lead to it.
fn write(path: &Path, text: &str) -> Result<()> {
    if !path.is_file() {
        bail!("Nothing is at {}", path.display());
    }
    fs::write(path, text).with_context(|| format!("Save {}", path.display()))
}

/// The file at `path` before, as `base` compares it, under `from` if it was
/// renamed, and after: in the work tree, or in the index when what is staged
/// is compared.
fn diff(path: &Path, from: Option<&str>, base: Base, against: Option<&str>) -> Result<Diff> {
    // A submodule is a folder, compared in its own repository.
    if path.is_dir() {
        return Ok(Diff { before: None, binary: true, file: None });
    }
    let (before, staged) = git::versions(path, from, base, against)?;
    let file = match staged {
        Some(bytes) => Some(File {
            path: path.display().to_string(),
            text: text_of(bytes).map(|(text, _)| text),
            ..File::default()
        }),
        None if matches!(base, Base::Staged | Base::Commit) => None,
        None => path.exists().then(|| read(path)).transpose()?,
    };
    let (before, binary) = match before.map(text_of) {
        Some(Some((text, _))) => (Some(text), false),
        Some(None) => (None, true),
        None => (None, false),
    };
    Ok(Diff { before, binary, file })
}

/// The media type of the picture at `path`, by its name's ending, if it is one.
pub(crate) fn picture_kind(path: &Path) -> Option<&'static str> {
    shown::kind(path).filter(|(shows, _)| *shows == Shows::Picture).map(|(_, kind)| kind)
}

/// `bytes` in standard Base64, for a `data:` address.
#[must_use]
pub fn base64(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let group = chunk
            .iter()
            .enumerate()
            .fold(0u32, |group, (at, &byte)| group | u32::from(byte) << (16 - 8 * at));
        for at in 0..4 {
            if at <= chunk.len() {
                out.push(char::from(DIGITS[(group >> (18 - 6 * at)) as usize & 63]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_the_standard() {
        let cases: [(&[u8], &str); 4] =
            [(b"", ""), (b"f", "Zg=="), (b"fo", "Zm8="), (b"foobar", "Zm9vYmFy")];
        for (bytes, encoded) in cases {
            assert_eq!(base64(bytes), encoded);
        }
    }

    #[test]
    fn a_folder_lists_folders_first_without_gits_own() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let base = folder.path();
        for dir in [".git", "src", "Docs"] {
            fs::create_dir(base.join(dir))?;
        }
        for file in ["b.txt", "A.md", ".DS_Store"] {
            fs::write(base.join(file), "")?;
        }
        let listing = list(base);
        let names: Vec<_> =
            listing.entries.iter().map(|entry| (entry.name.as_str(), entry.dir)).collect();
        assert_eq!(names, [("Docs", true), ("src", true), ("A.md", false), ("b.txt", false)]);
        assert!(list(&base.join("gone")).missing);
        Ok(())
    }

    #[test]
    fn two_spellings_of_a_folder_name_one_real_path() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let real = fs::canonicalize(folder.path())?.join("site");
        fs::create_dir(&real)?;
        std::os::unix::fs::symlink(&real, folder.path().join("link"))?;
        let paths = [folder.path().join("link"), real.clone(), folder.path().join("gone")]
            .map(|path| path.display().to_string());
        let reply = handle(
            Request::Real { paths: paths.to_vec() },
            |_| Ok(Vec::new()),
            |_| Ok(Vec::new()),
        )?;
        let real = real.display().to_string();
        assert_eq!(reply.paths, Some(vec![real.clone(), real, paths[2].clone()]));
        Ok(())
    }

    #[test]
    fn a_file_opens_as_text_by_an_address_or_as_neither() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let base = folder.path();
        fs::write(base.join("note.md"), "# Note\n")?;
        fs::write(base.join("data.bin"), [1, 0, 2])?;
        fs::write(base.join("dot.png"), [0x89, b'P', b'N', b'G'])?;
        fs::write(base.join("latin.txt"), [b'c', 0xe9])?;

        let note = read(&base.join("note.md"))?;
        assert_eq!((note.text.as_deref(), note.writable), (Some("# Note\n"), true));
        assert!(read(&base.join("data.bin"))?.binary);
        let dot = read(&base.join("dot.png"))?;
        assert_eq!((dot.shows, dot.text, dot.binary), (Some(Shows::Picture), None, false));
        let given = answer(&dot.address.unwrap_or_default(), None);
        assert_eq!((given.status, given.body), (200, vec![0x89, b'P', b'N', b'G']));
        // A drawing written as text is both.
        fs::write(base.join("line.SVG"), "<svg/>")?;
        let line = read(&base.join("line.SVG"))?;
        assert_eq!((line.shows, line.text.as_deref()), (Some(Shows::Picture), Some("<svg/>")));
        assert!(line.writable);
        let latin = read(&base.join("latin.txt"))?;
        assert!(latin.text.is_some() && !latin.writable, "saving would change its bytes");
        assert!(read(base).is_err());
        Ok(())
    }

    #[test]
    fn a_table_is_read_past_what_an_editor_opens() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let long = "1,2\n".repeat(usize::try_from(TEXT_MOST)? / 4 + 1);
        for (name, text) in [("long.csv", Some(long.as_str())), ("long.log", None)] {
            let path = folder.path().join(name);
            fs::write(&path, &long)?;
            let file = read(&path)?;
            assert_eq!((file.text.as_deref(), file.large, file.writable), (text, true, false));
        }
        Ok(())
    }

    #[test]
    fn a_save_is_refused_after_a_change_made_elsewhere() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("note.md");
        fs::write(&path, "one")?;
        let opened = stamp(&path);
        let save = |text: &str, force| {
            let request = Request::Write {
                path: path.display().to_string(),
                text: text.into(),
                opened,
                force,
            };
            handle(request, |_| Ok(Vec::new()), |_| Ok(Vec::new())).map(|reply| reply.conflict)
        };
        assert_eq!(save("second", false)?, Some(false));
        // That save changed its length, as another program's change would.
        assert_eq!(save("three", false)?, Some(true));
        assert_eq!(fs::read_to_string(&path)?, "second");
        assert_eq!(save("three", true)?, Some(false));
        assert_eq!(fs::read_to_string(&path)?, "three");
        Ok(())
    }
}
