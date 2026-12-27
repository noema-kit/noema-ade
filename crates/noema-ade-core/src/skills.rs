//! The skills on this Mac: ADE's own, and those each agent finds in its own
//! folder, every one a folder that holds a `SKILL.md`. Settings lists them,
//! and lends one agent's skill to another by a link in that agent's folder,
//! so one copy serves both. ADE writes nothing else there.
//!
//! | Agent | Its folder of skills |
//! | --- | --- |
//! | Claude Code | `$CLAUDE_CONFIG_DIR/skills`, else `~/.claude/skills` |
//! | Codex | `$CODEX_HOME/skills`, else `~/.codex/skills` |
//! | Antigravity | `~/.gemini/config/skills` |

use std::{
    fs,
    os::unix::fs::symlink,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};

use crate::{
    agent::{Agent, antigravity, claude, codex},
    control,
};

/// A skill as Settings lists it.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Skill {
    /// The agent whose folder holds it. None for ADE's own.
    pub agent: Option<Agent>,
    /// Its folder's name, by which agents call it.
    pub name: String,
    /// What its `SKILL.md` says it is for.
    pub description: String,
    /// Its folder, and for one that is a link, the folder the link leads to.
    pub folder: PathBuf,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<PathBuf>,
}

/// What Settings asks about skills. Every request is answered with the
/// skills as they then are.
#[derive(Debug, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    List,
    /// Lend the skill in `folder` to `agent`, by a link in its folder of
    /// skills.
    Share {
        folder: PathBuf,
        agent: Agent,
    },
    /// Take back a skill lent: the link at `folder`.
    Unshare {
        folder: PathBuf,
    },
}

/// Answers `request`, with ADE's own skill beside the store at `store`.
pub fn answer(request: Request, store: Option<&Path>) -> Result<Vec<Skill>> {
    let listed = list(store);
    match request {
        Request::List => return Ok(listed),
        Request::Share { folder, agent } => {
            let home = home(agent)?.context("That agent keeps no skills ADE knows of")?;
            share(&listed, &folder, &home)?;
        }
        Request::Unshare { folder } => unshare(&listed, &folder)?,
    }
    Ok(list(store))
}

/// Lends the skill of `listed` in `folder` to the agent whose skills are in
/// `home`, unless it has one of that name.
fn share(listed: &[Skill], folder: &Path, home: &Path) -> Result<()> {
    let skill = listed.iter().find(|skill| skill.folder == folder);
    let skill = skill.context("That skill is no longer there")?;
    let link = home.join(&skill.name);
    ensure!(link.symlink_metadata().is_err(), "{} is there already", link.display());
    fs::create_dir_all(home).with_context(|| format!("Make {}", home.display()))?;
    // To where the skill is kept, so that a link to a link does not break with the first.
    let kept = skill.link.as_deref().unwrap_or(&skill.folder);
    symlink(kept, &link).with_context(|| format!("Link {}", link.display()))
}

/// Takes back the skill of `listed` at `folder`, which is a link: the folder
/// it leads to stays.
fn unshare(listed: &[Skill], folder: &Path) -> Result<()> {
    let lent = listed.iter().any(|skill| skill.folder == folder && skill.link.is_some());
    ensure!(lent, "Only a skill that is a link is taken back");
    fs::remove_file(folder).with_context(|| format!("Remove {}", folder.display()))
}

/// An agent's own folder of skills. None for an agent that keeps none ADE
/// knows of.
fn home(agent: Agent) -> Result<Option<PathBuf>> {
    Ok(match agent {
        Agent::Claude => Some(claude::config_dir()?.join("skills")),
        Agent::Codex => Some(codex::home()?.join("skills")),
        // Its settings are beside its own folder, which holds its conversations.
        Agent::Antigravity => {
            let own = antigravity::home()?;
            Some(own.parent().context("Antigravity's folder")?.join("config/skills"))
        }
        Agent::Acp => None,
    })
}

/// ADE's own skill, then each agent's, by name. What cannot be read is left
/// out.
fn list(store: Option<&Path>) -> Vec<Skill> {
    let own = control::skill(store).ok().and_then(|(path, description)| {
        let folder = path.parent()?.to_owned();
        let name = folder.file_name()?.to_str()?.to_owned();
        Some(Skill { agent: None, name, description, folder, link: None })
    });
    let agents = Agent::READ.into_iter().flat_map(|agent| {
        let home = home(agent).ok().flatten();
        let mut skills = home.map(|home| within(agent, &home)).unwrap_or_default();
        skills.sort_by(|a, b| a.name.cmp(&b.name));
        skills
    });
    own.into_iter().chain(agents).collect()
}

/// The skills in `home`, an agent's folder of them: each folder, or link to
/// one, that holds a `SKILL.md`. Those an agent installs for itself, under a
/// name that starts with a dot, are its own business.
fn within(agent: Agent, home: &Path) -> Vec<Skill> {
    let Ok(entries) = fs::read_dir(home) else { return Vec::new() };
    let skills = entries.flatten().filter_map(|entry| {
        let folder = entry.path();
        let name = entry.file_name().to_str().filter(|name| !name.starts_with('.'))?.to_owned();
        let text = fs::read_to_string(folder.join("SKILL.md")).ok()?;
        let link = fs::read_link(&folder).ok().map(|to| home.join(to));
        let description = control::described(&text);
        Some(Skill { agent: Some(agent), name, description, folder, link })
    });
    skills.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_of_skills_lists_those_with_a_skill_file_and_tells_a_link() -> Result<()> {
        let work = tempfile::tempdir()?;
        let (home, kept) = (work.path().join("skills"), work.path().join("kept/review"));
        for (folder, text) in [
            (home.join("notes"), "---\nname: notes\ndescription: Take notes.\n---\n# Notes\n"),
            (home.join(".system"), "---\ndescription: Its own.\n---\n"),
            (kept.clone(), "---\ndescription: >\n  Review a change\n  before it lands.\n---\n"),
        ] {
            fs::create_dir_all(&folder)?;
            fs::write(folder.join("SKILL.md"), text)?;
        }
        fs::create_dir_all(home.join("empty"))?;
        symlink(&kept, home.join("review"))?;
        let mut skills = within(Agent::Codex, &home);
        skills.sort_by(|a, b| a.name.cmp(&b.name));
        let told: Vec<_> = skills
            .iter()
            .map(|skill| (skill.name.as_str(), skill.description.as_str(), skill.link.as_deref()))
            .collect();
        assert_eq!(
            told,
            [
                ("notes", "Take notes.", None),
                ("review", "Review a change before it lands.", Some(kept.as_path()))
            ]
        );

        // Lent, a skill is a link in the other agent's folder to where it is kept, and is taken back alone.
        let other = work.path().join("other/skills");
        share(&skills, &home.join("review"), &other)?;
        share(&skills, &home.join("notes"), &other)?;
        assert_eq!(fs::read_link(other.join("review"))?, kept);
        assert!(share(&skills, &home.join("notes"), &other).is_err());
        assert!(share(&skills, &home.join("empty"), &other).is_err());
        let lent = within(Agent::Claude, &other);
        assert!(unshare(&skills, &other.join("notes")).is_err());
        assert!(unshare(&lent, &home.join("notes")).is_err());
        unshare(&lent, &other.join("notes"))?;
        assert!(!other.join("notes").exists() && home.join("notes/SKILL.md").is_file());
        Ok(())
    }
}
