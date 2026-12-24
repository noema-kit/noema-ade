//! A repository as VS Code's Source Control shows it, and what it does there:
//! the branch, how far it is ahead of or behind its upstream, what is staged,
//! what is not and what is left unmerged; the branches to switch to; and
//! staging, putting back, committing, switching and adding a worktree.
//!
//! Each is one Git command the person could have typed. Nothing is pushed or
//! pulled, and no worktree or branch is removed.

use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};

use super::{
    git::{self, CHANGES_MOST, Change, Kind},
    stamp,
};

/// The most branches listed, the latest first.
const BRANCHES_MOST: usize = 200;

/// A repository's state, as one `git status` tells it.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Status {
    /// The top folder, or `None` for a folder in no repository.
    pub root: Option<String>,
    pub name: Option<String>,
    /// The branch checked out, or `None` when detached.
    pub branch: Option<String>,
    /// The branch it tracks, as `origin/main`.
    pub upstream: Option<String>,
    /// Commits on the branch its upstream lacks, and the other way round.
    pub ahead: u32,
    pub behind: u32,
    /// What the next commit takes.
    pub staged: Vec<Change>,
    /// What changed in the work tree since, with files Git does not track yet.
    pub unstaged: Vec<Change>,
    /// What a merge or a rebase left unmerged.
    pub conflicted: Vec<Change>,
    /// How many changes were left out.
    pub more: usize,
}

/// A branch to switch to.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Branch {
    /// As Git writes it short: `main`, or `origin/main` for a remote's.
    pub name: String,
    /// For a remote's branch, the name a local one takes, as `main`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local: Option<String>,
    pub remote: bool,
    /// Whether it is checked out here.
    pub current: bool,
    /// The worktree it is checked out in, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worktree: Option<String>,
}

/// What to do in a repository. Paths are from its top folder.
#[derive(Debug, Deserialize)]
#[serde(tag = "act", rename_all = "snake_case")]
pub enum Act {
    /// Takes the files as they are in the work tree into the index.
    Stage { paths: Vec<String> },
    /// Takes the files out of the index, leaving the work tree.
    Unstage { paths: Vec<String> },
    /// Puts the files in the work tree back as the index has them, and
    /// deletes those Git does not track.
    Discard { paths: Vec<String> },
    /// Commits what is staged, or with `all`, everything first staged.
    Commit {
        message: String,
        #[serde(default)]
        all: bool,
    },
    /// Switches to `branch`, or with `create`, to a new one from `start`.
    Switch {
        branch: String,
        #[serde(default)]
        create: bool,
        start: Option<String>,
    },
    /// Adds a worktree for `branch`, or with `create`, for a new one from
    /// `start`, beside the repository; answers where.
    Worktree {
        branch: String,
        #[serde(default)]
        create: bool,
        start: Option<String>,
    },
}

/// The state of the repository holding `folder`.
pub(super) fn status(folder: &Path) -> Result<Status> {
    let Some(top) = git::root(folder) else { return Ok(Status::default()) };
    let args = ["status", "--porcelain=v2", "--branch", "--untracked-files=all", "-z"];
    let mut status = parse_status(&git::run(&top, &args)?);
    status.root = Some(top.display().to_string());
    status.name = Some(git::name(&top));
    for change in status.staged.iter_mut().chain(&mut status.unstaged).chain(&mut status.conflicted)
    {
        change.stamp = stamp(&top.join(&change.path));
    }
    Ok(status)
}

/// The state in `status --porcelain=v2 --branch -z` output: headers naming
/// the branch, its upstream and how far apart they are, then a record for
/// each file, its index's letter and its work tree's, `.` for unchanged; a
/// rename's old name follows it.
fn parse_status(output: &[u8]) -> Status {
    let mut status = Status::default();
    let mut fields = git::fields(output);
    let mut count = 0;
    // Each change goes to its group, until there are more than are listed.
    let mut push = |status: &mut Status, group: fn(&mut Status) -> &mut Vec<Change>, change| {
        count += 1;
        if count > CHANGES_MOST {
            status.more += 1;
        } else {
            group(status).push(change);
        }
    };
    while let Some(field) = fields.next() {
        if let Some(header) = field.strip_prefix("# ") {
            let (key, value) = header.split_once(' ').unwrap_or((header, ""));
            match key {
                "branch.head" if value != "(detached)" => status.branch = Some(value.into()),
                "branch.upstream" => status.upstream = Some(value.into()),
                "branch.ab" => {
                    let mut counts = value.split(' ').map(|count| count[1..].parse().unwrap_or(0));
                    (status.ahead, status.behind) =
                        (counts.next().unwrap_or(0), counts.next().unwrap_or(0));
                }
                _ => {}
            }
            continue;
        }
        let kind = field.chars().next();
        if kind == Some('?') {
            push(
                &mut status,
                |status| &mut status.unstaged,
                git::change(field[2..].into(), None, Kind::Untracked),
            );
            continue;
        }
        // Ordinary, renamed and unmerged records: their path is the last of a fixed number of fields.
        let parts = match kind {
            Some('1') => 9,
            Some('2') => 10,
            Some('u') => 11,
            _ => continue,
        };
        let mut split = field.splitn(parts, ' ');
        let letters: Vec<char> = split.nth(1).unwrap_or("..").chars().collect();
        let Some(path) = split.last().map(str::to_owned) else { continue };
        if kind == Some('u') {
            push(
                &mut status,
                |status| &mut status.conflicted,
                git::change(path, None, Kind::Conflicted),
            );
            continue;
        }
        let from =
            if kind == Some('2') { fields.next().map(std::borrow::Cow::into_owned) } else { None };
        let of = |letter: char| match letter {
            'A' => Kind::Added,
            'D' => Kind::Deleted,
            'R' | 'C' => Kind::Renamed,
            _ => Kind::Modified,
        };
        if let Some(&index) = letters.first().filter(|&&letter| letter != '.') {
            push(
                &mut status,
                |status| &mut status.staged,
                git::change(path.clone(), from, of(index)),
            );
        }
        if let Some(&tree) = letters.get(1).filter(|&&letter| letter != '.') {
            push(&mut status, |status| &mut status.unstaged, git::change(path, None, of(tree)));
        }
    }
    status
}

/// The branches of the repository holding `folder`, the latest committed to
/// first, local ones before a remote's.
pub(super) fn branches(folder: &Path) -> Result<Vec<Branch>> {
    let top = git::root(folder).context("Not in a Git repository")?;
    let format =
        "--format=%(HEAD)%00%(refname)%00%(refname:short)%00%(refname:lstrip=3)%00%(worktreepath)";
    let output = git::run(
        &top,
        &["for-each-ref", "--sort=-committerdate", format, "refs/heads", "refs/remotes"],
    )?;
    let mut branches: Vec<Branch> = String::from_utf8_lossy(&output)
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('\0');
            let (head, full, name, rest, worktree) =
                (parts.next()?, parts.next()?, parts.next()?, parts.next()?, parts.next()?);
            let remote = full.starts_with("refs/remotes/");
            // A remote's `HEAD` only names its default branch.
            if remote && rest == "HEAD" {
                return None;
            }
            Some(Branch {
                name: name.to_owned(),
                local: remote.then(|| rest.to_owned()),
                remote,
                current: head == "*",
                worktree: Some(worktree.to_owned()).filter(|path| !path.is_empty() && head != "*"),
            })
        })
        .collect();
    branches.sort_by_key(|branch| branch.remote);
    branches.truncate(BRANCHES_MOST);
    Ok(branches)
}

/// Does `act` in the repository holding `folder`. A new worktree answers
/// where it is.
pub(super) fn act(folder: &Path, act: Act) -> Result<Option<String>> {
    let top = git::root(folder).context("Not in a Git repository")?;
    match act {
        Act::Stage { paths } => with_paths(&top, &["add", "--all"], &paths)?,
        Act::Unstage { paths } => {
            // Before the first commit, nothing is there to restore from.
            if git::said(&top, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_some() {
                with_paths(&top, &["restore", "--staged"], &paths)?;
            } else {
                with_paths(&top, &["rm", "--cached", "-r", "-q"], &paths)?;
            }
        }
        Act::Discard { paths } => discard(&top, &paths)?,
        Act::Commit { message, all } => {
            if message.trim().is_empty() {
                bail!("A commit needs a message");
            }
            if all {
                git::run(&top, &["add", "--all"])?;
            }
            checked(
                &git::git(&top, &["commit", "-q", "-F", "-"], Some(message.as_bytes()))?,
                "commit",
            )?;
        }
        Act::Switch { branch, create, start } => {
            let mut args = vec!["switch"];
            if create {
                args.push("-c");
            }
            args.push(&branch);
            args.extend(start.as_deref().filter(|_| create));
            git::run(&top, &args)?;
        }
        Act::Worktree { branch, create, start } => {
            let place = beside(&top, &branch);
            let place_text = place.display().to_string();
            let mut args = vec!["worktree", "add"];
            if create {
                args.extend(["-b", &branch, &place_text]);
                args.extend(start.as_deref());
            } else {
                args.extend([place_text.as_str(), &branch]);
            }
            git::run(&top, &args)?;
            return Ok(Some(place_text));
        }
    }
    Ok(None)
}

/// Runs `git` with `args` on `paths`, given on its input so that no name is
/// read as an option or a pattern. With none, nothing is done.
fn with_paths(top: &Path, args: &[&str], paths: &[String]) -> Result<()> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut args = args.to_vec();
    args.extend(["--pathspec-from-file=-", "--pathspec-file-nul"]);
    let input: Vec<u8> = paths.iter().flat_map(|path| path.bytes().chain([0])).collect();
    let mut literal = vec!["--literal-pathspecs"];
    literal.extend(args);
    checked(&git::git(top, &literal, Some(&input))?, literal[1])
}

/// Fails with what Git said when it failed.
fn checked(output: &std::process::Output, what: &str) -> Result<()> {
    if output.status.success() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&output.stderr);
    let said = if said.trim().is_empty() { String::from_utf8_lossy(&output.stdout) } else { said };
    bail!("git {what}: {}", said.trim().trim_start_matches("fatal: ").trim_start_matches("error: "))
}

/// Puts back what changed in the work tree of `paths`: a tracked file as the
/// index has it, and one Git does not track deleted, as `git clean` would.
fn discard(top: &Path, paths: &[String]) -> Result<()> {
    let status =
        parse_status(&git::run(top, &["status", "--porcelain=v2", "--untracked-files=all", "-z"])?);
    let untracked: Vec<&String> = status
        .unstaged
        .iter()
        .filter(|change| change.kind == Kind::Untracked)
        .map(|change| &change.path)
        .collect();
    let (new, tracked): (Vec<String>, Vec<String>) =
        paths.iter().cloned().partition(|path| untracked.contains(&path));
    with_paths(top, &["restore", "--worktree"], &tracked)?;
    for path in new {
        fs::remove_file(top.join(&path)).with_context(|| format!("Delete {path}"))?;
    }
    Ok(())
}

/// Where a worktree for `branch` goes: in a folder beside the repository's,
/// as `noema-ade.worktrees/feature-links`, under a name not yet taken.
fn beside(top: &Path, branch: &str) -> PathBuf {
    let called = top.file_name().map_or_else(|| "repo".into(), |name| name.to_string_lossy());
    let folder = top.with_file_name(format!("{called}.worktrees"));
    let slug: String = branch
        .chars()
        .map(|c| if c.is_alphanumeric() || "._-".contains(c) { c } else { '-' })
        .collect();
    let mut place = folder.join(&slug);
    let mut again = 1;
    while place.exists() {
        again += 1;
        place = folder.join(format!("{slug}-{again}"));
    }
    place
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(top: &Path, args: &[&str]) -> Result<()> {
        let mut all = vec!["-c", "user.name=ADE", "-c", "user.email=ade@example.com"];
        all.extend(["-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null"]);
        all.extend(args);
        anyhow::ensure!(git::git(top, &all, None)?.status.success(), "git {args:?} failed");
        Ok(())
    }

    #[test]
    fn status_reads_branch_groups_and_renames() {
        let output = b"# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0\
1 M. N... 100644 100644 100644 a a staged.md\0\
1 .M N... 100644 100644 100644 a a with space.md\0\
1 MD N... 100644 100644 100644 a a both.md\0\
2 R. N... 100644 100644 100644 a a R100 new.md\0old.md\0\
u UU N... 100644 100644 100644 100644 a b c clash.md\0\
? fresh.md\0";
        let status = parse_status(output);
        assert_eq!(
            (status.branch.as_deref(), status.upstream.as_deref(), status.ahead, status.behind),
            (Some("main"), Some("origin/main"), 2, 1)
        );
        let named = |changes: &[Change]| -> Vec<(String, Kind)> {
            changes.iter().map(|change| (change.path.clone(), change.kind)).collect()
        };
        assert_eq!(
            named(&status.staged),
            [
                ("staged.md".into(), Kind::Modified),
                ("both.md".into(), Kind::Modified),
                ("new.md".into(), Kind::Renamed)
            ]
        );
        assert_eq!(status.staged[2].from.as_deref(), Some("old.md"));
        assert_eq!(
            named(&status.unstaged),
            [
                ("with space.md".into(), Kind::Modified),
                ("both.md".into(), Kind::Deleted),
                ("fresh.md".into(), Kind::Untracked)
            ]
        );
        assert_eq!(named(&status.conflicted), [("clash.md".into(), Kind::Conflicted)]);
    }

    #[test]
    fn a_repository_stages_commits_switches_and_adds_a_worktree() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let top = folder.path().canonicalize()?.join("repo");
        fs::create_dir(&top)?;
        run(&top, &["init", "-q", "-b", "main"])?;
        fs::write(top.join("-a note.md"), "one\n")?;
        act(&top, Act::Stage { paths: vec!["-a note.md".into()] })?;
        assert_eq!(status(&top)?.staged.len(), 1, "a name like an option is staged");
        act(&top, Act::Unstage { paths: vec!["-a note.md".into()] })?;
        assert_eq!(status(&top)?.unstaged[0].kind, Kind::Untracked);
        run(&top, &["add", "--all"])?;
        run(&top, &["commit", "-q", "-m", "First"])?;

        fs::write(top.join("-a note.md"), "two\n")?;
        fs::write(top.join("new.md"), "new\n")?;
        act(&top, Act::Discard { paths: vec!["-a note.md".into(), "new.md".into()] })?;
        assert_eq!(fs::read_to_string(top.join("-a note.md"))?, "one\n");
        assert!(!top.join("new.md").exists() && status(&top)?.unstaged.is_empty());

        act(&top, Act::Switch { branch: "feature/links".into(), create: true, start: None })?;
        assert_eq!(status(&top)?.branch.as_deref(), Some("feature/links"));
        let place = act(
            &top,
            Act::Worktree { branch: "side".into(), create: true, start: Some("main".into()) },
        )?;
        assert_eq!(
            place,
            Some(top.with_file_name("repo.worktrees").join("side").display().to_string())
        );
        let branches = branches(&top)?;
        let side =
            branches.iter().find(|branch| branch.name == "side").context("no side branch")?;
        assert!(
            side.worktree.is_some()
                && branches.iter().any(|branch| branch.current && branch.name == "feature/links")
        );
        assert!(act(&top, Act::Commit { message: " ".into(), all: true }).is_err());
        Ok(())
    }
}
