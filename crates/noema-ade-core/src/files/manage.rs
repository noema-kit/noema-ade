//! What a person does to files and folders in the tree: making one, renaming
//! or moving it, copying it, and moving it to the Trash.
//!
//! None writes over what is there, and none deletes: a name already taken is
//! refused, or for a copy numbered, and what is removed can be put back.

use std::{
    env, fs, io,
    os::unix::fs::MetadataExt,
    path::{Component, Path, PathBuf},
};

use anyhow::{Context, Result, bail};

/// Names a folder that stands in for the Trash, as the tests' does.
const STAND_IN: &str = "NOEMA_ADE_TRASH";

/// Makes an empty file at `path`, or a folder with `dir`, and the folders
/// above it that are not there yet.
pub(super) fn create(path: &Path, dir: bool) -> Result<()> {
    ready(path)?;
    if dir { fs::create_dir(path) } else { fs::File::create_new(path).map(drop) }
        .with_context(|| format!("Make {}", path.display()))
}

/// Moves what is at `from` to `to`, which renames it within its folder.
pub(super) fn relocate(from: &Path, to: &Path) -> Result<()> {
    let meta = there(from)?;
    if to != from && to.starts_with(from) {
        bail!("{} cannot go into itself", name(from));
    }
    // Where names are told apart in either case, a change of case alone finds the file itself.
    let recased = from.parent() == to.parent()
        && name(from).to_lowercase() == name(to).to_lowercase()
        && fs::symlink_metadata(to)
            .is_ok_and(|now| (now.dev(), now.ino()) == (meta.dev(), meta.ino()));
    if !recased {
        ready(to)?;
    }
    fs::rename(from, to).with_context(|| format!("Move {} to {}", from.display(), to.display()))
}

/// Copies what is at `from` into `folder`, under its own name or, where that
/// is taken, the first free of `name copy`, `name copy 2` and so on. Answers
/// where. A link is copied as a link.
pub(super) fn copy(from: &Path, folder: &Path) -> Result<PathBuf> {
    let meta = there(from)?;
    if meta.is_dir() && folder.starts_with(from) {
        bail!("{} cannot go into itself", name(from));
    }
    let to = free(folder, &name(from), meta.is_dir());
    if let Err(error) = copy_all(from, &to) {
        // Half a copy is worth nothing, and all of it was made here.
        let _ = if meta.is_dir() { fs::remove_dir_all(&to) } else { fs::remove_file(&to) };
        return Err(error).with_context(|| format!("Copy {}", from.display()));
    }
    Ok(to)
}

/// Moves what is at `path` to the Trash, and answers where it lies there, to
/// put it back from, where the system tells.
pub(crate) fn trash(path: &Path) -> Result<Option<PathBuf>> {
    there(path)?;
    match env::var_os(STAND_IN) {
        Some(folder) => {
            let to = free(Path::new(&folder), &name(path), path.is_dir());
            relocate(path, &to)?;
            Ok(Some(to))
        }
        None => system_trash(path),
    }
}

#[cfg(target_os = "macos")]
fn system_trash(path: &Path) -> Result<Option<PathBuf>> {
    use objc2_foundation::{NSFileManager, NSURL};

    let url = NSURL::from_file_path(path).context("Name the file to the system")?;
    let mut trashed = None;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, Some(&mut trashed))
        .map_err(|error| anyhow::anyhow!("{}", error.localizedDescription()))?;
    Ok(trashed.and_then(|url| url.to_file_path()))
}

#[cfg(not(target_os = "macos"))]
fn system_trash(path: &Path) -> Result<Option<PathBuf>> {
    let output = std::process::Command::new("gio")
        .args(["trash", "--"])
        .arg(path)
        .output()
        .context("Run gio")?;
    if !output.status.success() {
        bail!("{}", String::from_utf8_lossy(&output.stderr).trim());
    }
    Ok(None)
}

/// What lies at `path`: a link itself, not what it leads to.
fn there(path: &Path) -> Result<fs::Metadata> {
    fs::symlink_metadata(path).with_context(|| format!("Nothing is at {}", path.display()))
}

/// Checks that `path` is whole and free, and makes the folders above it.
fn ready(path: &Path) -> Result<()> {
    if !path.is_absolute() || path.components().any(|part| part == Component::ParentDir) {
        bail!("{} is not a name for a file", path.display());
    }
    if fs::symlink_metadata(path).is_ok() {
        bail!("{} is already there", name(path));
    }
    let parent = path.parent().context("The top folder is already there")?;
    fs::create_dir_all(parent).with_context(|| format!("Make {}", parent.display()))
}

fn name(path: &Path) -> String {
    path.file_name().unwrap_or(path.as_os_str()).to_string_lossy().into_owned()
}

/// The first place free in `folder` for `name`, numbered as the Finder
/// numbers copies: before a file's ending, and after a folder's whole name.
fn free(folder: &Path, name: &str, dir: bool) -> PathBuf {
    let (stem, ending) = match name.rfind('.') {
        Some(at) if at > 0 && !dir => name.split_at(at),
        _ => (name, ""),
    };
    let names = (1..).map(|count| match count {
        1 => format!("{stem} copy{ending}"),
        _ => format!("{stem} copy {count}{ending}"),
    });
    std::iter::once(name.to_owned())
        .chain(names)
        .map(|name| folder.join(name))
        .find(|path| fs::symlink_metadata(path).is_err())
        .unwrap_or_else(|| folder.join(name))
}

fn copy_all(from: &Path, to: &Path) -> io::Result<()> {
    let kind = fs::symlink_metadata(from)?.file_type();
    if kind.is_symlink() {
        return std::os::unix::fs::symlink(fs::read_link(from)?, to);
    }
    if kind.is_file() {
        return fs::copy(from, to).map(drop);
    }
    // A socket or a pipe holds nothing to copy.
    if !kind.is_dir() {
        return Ok(());
    }
    fs::create_dir(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        copy_all(&entry.path(), &to.join(entry.file_name()))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_file_or_folder_never_replaces_one() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let base = folder.path();
        create(&base.join("notes/deep/a.md"), false)?;
        create(&base.join("drafts"), true)?;
        assert!(base.join("notes/deep/a.md").is_file() && base.join("drafts").is_dir());
        fs::write(base.join("notes/deep/a.md"), "kept")?;
        let refused = create(&base.join("notes/deep/a.md"), false).map_err(|e| e.to_string());
        assert_eq!(refused, Err("a.md is already there".into()));
        assert_eq!(fs::read_to_string(base.join("notes/deep/a.md"))?, "kept");
        assert!(create(&base.join("notes/../b.md"), false).is_err());
        assert!(create(Path::new("b.md"), false).is_err());
        Ok(())
    }

    #[test]
    fn a_move_keeps_what_is_there_and_may_change_only_the_case() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let base = folder.path();
        fs::write(base.join("one.md"), "one")?;
        fs::write(base.join("two.md"), "two")?;
        assert!(relocate(&base.join("one.md"), &base.join("two.md")).is_err());
        assert_eq!(fs::read_to_string(base.join("two.md"))?, "two");
        relocate(&base.join("one.md"), &base.join("One.md"))?;
        let names: Vec<_> =
            fs::read_dir(base)?.filter_map(|e| e.ok()?.file_name().into_string().ok()).collect();
        assert!(names.contains(&"One.md".to_owned()), "{names:?}");
        relocate(&base.join("One.md"), &base.join("in/one.md"))?;
        assert_eq!(fs::read_to_string(base.join("in/one.md"))?, "one");
        let inward = relocate(&base.join("in"), &base.join("in/in")).map_err(|e| e.to_string());
        assert_eq!(inward, Err("in cannot go into itself".into()));
        // Two names of one file are two files to a person.
        fs::hard_link(base.join("two.md"), base.join("three.md"))?;
        assert!(relocate(&base.join("two.md"), &base.join("three.md")).is_err());
        Ok(())
    }

    #[test]
    fn a_copy_takes_the_first_free_name() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let base = folder.path();
        fs::create_dir(base.join("v1.2"))?;
        fs::write(base.join("v1.2/a.tar"), "a")?;
        std::os::unix::fs::symlink("a.tar", base.join("v1.2/link"))?;
        fs::write(base.join(".env"), "")?;
        let copied = |from: &str, to: &Path| copy(&base.join(from), to).map(|path| name(&path));
        assert_eq!(copied("v1.2/a.tar", base)?, "a.tar");
        assert_eq!(copied("v1.2/a.tar", base)?, "a copy.tar");
        assert_eq!(copied("v1.2/a.tar", base)?, "a copy 2.tar");
        assert_eq!(copied(".env", base)?, ".env copy");
        assert_eq!(copied("v1.2", base)?, "v1.2 copy");
        assert_eq!(fs::read_to_string(base.join("v1.2 copy/a.tar"))?, "a");
        assert_eq!(fs::read_link(base.join("v1.2 copy/link"))?, Path::new("a.tar"));
        assert!(copy(&base.join("v1.2"), &base.join("v1.2")).is_err(), "a folder went into itself");
        Ok(())
    }
}
