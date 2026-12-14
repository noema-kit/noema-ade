//! Choosing a folder or a file in the system's own panel: the desktop
//! window's, which opens at once on the window, or else one `osascript`
//! shows, as for a browser.

use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

use anyhow::{Context, Result, bail};

use crate::{
    agent,
    model::folder::{from_label, label},
};

/// Names a program that stands in for every panel, as the self-test's does.
const STAND_IN: &str = "NOEMA_ADE_CHOOSE";

/// A panel that asks for a folder, or a file, starting in a folder, and
/// answers the one chosen, or nothing when the person cancels.
pub type Panel<'a> = &'a dyn Fn(bool, &Path) -> Result<Option<PathBuf>>;

/// The panel `osascript` shows, given what to choose and where to start.
/// Cancelled, it answers nothing.
const SCRIPT: &str = r#"on run {kind, start}
    activate
    try
        if kind is "folder" then
            set chosen to choose folder default location (POSIX file start)
        else
            set chosen to choose file default location (POSIX file start)
        end if
    on error number -128
        return ""
    end try
    return POSIX path of chosen
end run"#;

/// Asks the person to choose a folder, or a file, in `panel`, or in
/// `osascript`'s without one, starting in `start` or the nearest folder above
/// it that is there. Answers a folder as a label, as folders are typed, a
/// file by its whole path, as files are read, and nothing when the person
/// cancels.
pub fn choose(folder: bool, start: &str, panel: Option<Panel>) -> Result<Option<String>> {
    let (start, home) = (from_label(start), from_label("~"));
    let start = start.ancestors().find(|path| path.is_dir()).unwrap_or(&home);
    let chosen = match panel {
        Some(panel) if env::var_os(STAND_IN).is_none() => panel(folder, start)?,
        _ => script(folder, start)?,
    };
    Ok(chosen.map(|path| if folder { label(&path) } else { path.display().to_string() }))
}

/// The panel through `osascript`, or the program `NOEMA_ADE_CHOOSE` names.
fn script(folder: bool, start: &Path) -> Result<Option<PathBuf>> {
    let output = Command::new(agent::program(STAND_IN, "/usr/bin/osascript"))
        .args(["-e", SCRIPT, if folder { "folder" } else { "file" }])
        .arg(start)
        .output()
        .context("Show the panel to choose in")?;
    if !output.status.success() {
        bail!("{}", String::from_utf8_lossy(&output.stderr).trim());
    }
    let chosen = String::from_utf8_lossy(&output.stdout);
    // `osascript` ends its answer with a line break, and a folder's path with a slash.
    let chosen = chosen.strip_suffix('\n').unwrap_or(&chosen);
    let chosen = if chosen.len() > 1 { chosen.strip_suffix('/').unwrap_or(chosen) } else { chosen };
    Ok((!chosen.is_empty()).then(|| chosen.into()))
}
