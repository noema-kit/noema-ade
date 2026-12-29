//! The skills the agents have on this Mac, each a folder that holds a
//! `SKILL.md`. Settings reads them into one table: a row for each skill and a
//! column for each agent. A skill is installed for an agent by a link in the
//! agent's own folder to where the skill is kept, so one copy serves them
//! all, and removed by taking the agent's entry away. ADE keeps no copy of
//! its own.
//!
//! | Agent | Its own folders | What comes with it |
//! | --- | --- | --- |
//! | Claude Code | `$CLAUDE_CONFIG_DIR/skills`, else `~/.claude/skills` | The skills of each plugin its settings turn on, and those its account brings to `skills/synced` |
//! | Codex | `$CODEX_HOME/skills`, else `~/.codex/skills`, and `.agents/skills` beside its home | `skills/.system` |
//! | Antigravity | `~/.gemini/config/skills` | `builtin/skills` of its own folder |
//!
//! What comes with an agent is listed and left as it is. No link is made to
//! it either: a plugin's folder moves with each version of the plugin.

use std::{
    collections::BTreeMap,
    fs,
    os::unix::fs::symlink,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, ensure};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    agent::{Agent, antigravity, claude, codex},
    control, files,
    model::folder::{from_label, label},
};

/// A skill as Settings lists it.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Skill {
    /// Its folder's name, by which it is installed.
    pub name: String,
    /// What its `SKILL.md` says it is for.
    pub description: String,
    /// Its `SKILL.md`, where it is kept.
    pub file: PathBuf,
    /// The agents it is installed for, in their own folders.
    pub agents: Vec<Agent>,
    /// The agents it comes with, each with what brings it.
    pub comes: BTreeMap<Agent, String>,
}

/// What Settings asks about skills. Every request is answered with the
/// skills as they then are.
#[derive(Debug, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    List,
    /// Install the skill kept in `folder`, as folders are typed, for every
    /// agent.
    Add {
        folder: String,
    },
    /// Install for `agent` a skill another agent has.
    Install {
        name: String,
        agent: Agent,
    },
    Remove {
        name: String,
        agent: Agent,
    },
}

/// A skill as one folder of skills has it.
#[derive(Debug)]
struct Found {
    /// The agent that reads the folder. None for a skill that is only held.
    agent: Option<Agent>,
    name: String,
    description: String,
    /// Its place in the folder, which may be a link.
    at: PathBuf,
    /// The folder it is kept in: where a link leads, else `at` itself.
    kept: PathBuf,
    /// What brings it, where it comes with its agent.
    comes: Option<String>,
}

impl Found {
    fn linked(&self) -> bool {
        self.at.is_symlink()
    }
}

/// The skills whose link was taken from an agent since ADE started, each
/// with the folder it is kept in. Settings lists them still, so one removed
/// from the last agent that had it is put back by the switch that removed it.
static HELD: Mutex<Vec<(String, PathBuf)>> = Mutex::new(Vec::new());

/// Answers `request`.
pub fn answer(request: Request) -> Result<Vec<Skill>> {
    match request {
        Request::List => {}
        Request::Add { folder } => {
            let homes = Agent::READ.into_iter().filter_map(|agent| homes(agent).into_iter().next());
            add(&found(), &from_label(&folder), homes)?;
        }
        Request::Install { name, agent } => {
            let home = homes(agent).into_iter().next();
            let home = home.context("That agent keeps no skills ADE knows of")?;
            let found = found();
            let skill = found.iter().find(|skill| skill.name == name && skill.comes.is_none());
            let skill = skill.with_context(|| format!("{name} is no longer there"))?;
            install(&skill.kept, &name, &home)?;
        }
        Request::Remove { name, agent } => {
            if let Some(kept) = remove(&found(), &name, agent)? {
                let mut held = HELD.lock();
                held.retain(|(other, _)| *other != name);
                held.push((name, kept));
            }
        }
    }
    Ok(list(&found()))
}

/// The folders `agent` reads skills from for every project, the one ADE
/// installs into first.
fn homes(agent: Agent) -> Vec<PathBuf> {
    let skills = |home: Result<PathBuf>| home.ok().map(|home| home.join("skills"));
    let shared = || codex::home().map(|home| home.with_file_name(".agents"));
    match agent {
        Agent::Claude => skills(claude::config_dir()).into_iter().collect(),
        Agent::Codex => skills(codex::home()).into_iter().chain(skills(shared())).collect(),
        Agent::Antigravity => skills(antigravity::config()).into_iter().collect(),
        Agent::Acp => Vec::new(),
    }
}

/// The folders of skills that come with `agent`, each with what brings it.
fn given(agent: Agent) -> Vec<(PathBuf, String)> {
    let built = |home: Result<PathBuf>, skills: &str| {
        home.ok().map(|home| (home.join(skills), "built in".to_owned())).into_iter().collect()
    };
    match agent {
        Agent::Claude => claude::config_dir().map(|config| brought(&config)).unwrap_or_default(),
        Agent::Codex => built(codex::home(), "skills/.system"),
        Agent::Antigravity => built(antigravity::home(), "builtin/skills"),
        Agent::Acp => Vec::new(),
    }
}

/// What Claude Code's settings in `config` bring it: the folder of skills of
/// each plugin installed for every project and turned on, and the folders
/// its account syncs.
fn brought(config: &Path) -> Vec<(PathBuf, String)> {
    let read = |file: &str| -> Value {
        let text = fs::read_to_string(config.join(file)).unwrap_or_default();
        serde_json::from_str(&text).unwrap_or_default()
    };
    let (installed, settings) = (read("plugins/installed_plugins.json"), read("settings.json"));
    let plugins = installed["plugins"].as_object().into_iter().flatten();
    let on = plugins.filter(|(key, _)| settings["enabledPlugins"][key.as_str()] == true);
    let plugins = on.flat_map(|(key, copies)| {
        let name = key.split('@').next().unwrap_or(key);
        let copies = copies.as_array().into_iter().flatten();
        let copies = copies.filter(|copy| copy["scope"] == "user");
        copies.filter_map(move |copy| {
            let skills = Path::new(copy["installPath"].as_str()?).join("skills");
            Some((skills, format!("plugin {name}")))
        })
    });
    let synced = fs::read_dir(config.join("skills/synced")).into_iter().flatten().flatten();
    plugins.chain(synced.map(|account| (account.path(), "synced".to_owned()))).collect()
}

/// Every skill in an agent's own folders, then those that come with the
/// agents, then those held.
fn found() -> Vec<Found> {
    let own = Agent::READ.into_iter().flat_map(|agent| {
        homes(agent).into_iter().flat_map(move |home| within(agent, &home, None))
    });
    let given = Agent::READ.into_iter().flat_map(|agent| {
        given(agent).into_iter().flat_map(move |(home, comes)| within(agent, &home, Some(&comes)))
    });
    let held = HELD.lock().clone().into_iter();
    own.chain(given).chain(held.filter_map(|(name, kept)| skill(None, name, kept, None))).collect()
}

/// The skills in `home`, a folder `agent` reads, by name: each folder, or
/// link to one, that holds a `SKILL.md`. Those under a name that starts with
/// a dot are the agent's own business.
fn within(agent: Agent, home: &Path, comes: Option<&str>) -> Vec<Found> {
    let Ok(entries) = fs::read_dir(home) else { return Vec::new() };
    let skills = entries.flatten().filter_map(|entry| {
        let name = entry.file_name().to_str().filter(|name| !name.starts_with('.'))?.to_owned();
        skill(Some(agent), name, entry.path(), comes)
    });
    let mut skills: Vec<_> = skills.collect();
    skills.sort_by(|a, b| a.name.cmp(&b.name));
    skills
}

/// The skill called `name` at `at`, if a `SKILL.md` is there.
fn skill(agent: Option<Agent>, name: String, at: PathBuf, comes: Option<&str>) -> Option<Found> {
    let description = control::described(&fs::read_to_string(at.join("SKILL.md")).ok()?);
    let kept = fs::canonicalize(&at).ok()?;
    Some(Found { agent, name, description, at, kept, comes: comes.map(str::to_owned) })
}

/// The rows of `found`, by name. A skill two folders keep apart is told as
/// the first has it.
fn list(found: &[Found]) -> Vec<Skill> {
    let mut rows: BTreeMap<&str, Skill> = BTreeMap::new();
    for skill in found {
        let row = rows.entry(&skill.name).or_insert_with(|| Skill {
            name: skill.name.clone(),
            description: skill.description.clone(),
            file: skill.kept.join("SKILL.md"),
            agents: Vec::new(),
            comes: BTreeMap::new(),
        });
        match (skill.agent, &skill.comes) {
            (Some(agent), Some(comes)) => {
                row.comes.entry(agent).or_insert_with(|| comes.clone());
            }
            (Some(agent), None) if !row.agents.contains(&agent) => row.agents.push(agent),
            _ => {}
        }
    }
    rows.into_values().collect()
}

/// Installs the skill kept in `folder` in each of `homes`, the agents' own
/// folders of skills, whose agent has a folder on this Mac.
fn add(found: &[Found], folder: &Path, homes: impl Iterator<Item = PathBuf>) -> Result<()> {
    let kept = fs::canonicalize(folder);
    let kept = kept.ok().filter(|kept| kept.join("SKILL.md").is_file());
    let kept = kept.with_context(|| format!("{} holds no SKILL.md", label(folder)))?;
    let name =
        kept.file_name().and_then(|name| name.to_str()).filter(|name| !name.starts_with('.'));
    let name = name.with_context(|| format!("{} has no name for a skill", kept.display()))?;
    let taken = found.iter().any(|skill| skill.name == name && skill.comes.is_none());
    ensure!(!taken, "{name} is installed already");
    let homes: Vec<_> = homes.filter(|home| home.parent().is_some_and(Path::is_dir)).collect();
    ensure!(!homes.is_empty(), "No agent keeps skills on this Mac");
    homes.iter().try_for_each(|home| install(&kept, name, home))
}

/// Installs the skill `name`, kept in `kept`, in `home`, an agent's own
/// folder of skills, by a link.
fn install(kept: &Path, name: &str, home: &Path) -> Result<()> {
    let link = home.join(name);
    ensure!(link.symlink_metadata().is_err(), "{} is there already", link.display());
    fs::create_dir_all(home).with_context(|| format!("Make {}", home.display()))?;
    symlink(kept, &link).with_context(|| format!("Link {}", link.display()))
}

/// Takes the skill `name` from `agent`'s own folder. A link goes, and what
/// it led to stays, which is answered. A folder that other links lead to
/// moves to the first of them, and the rest lead there; one that none leads
/// to goes to the Trash.
fn remove(found: &[Found], name: &str, agent: Agent) -> Result<Option<PathBuf>> {
    let mut own = found.iter().filter(|skill| skill.comes.is_none());
    let own = own.find(|skill| skill.name == name && skill.agent == Some(agent));
    let own = own.with_context(|| format!("{name} is not installed there"))?;
    let unlink =
        |link: &Path| fs::remove_file(link).with_context(|| format!("Remove {}", link.display()));
    if own.linked() {
        unlink(&own.at)?;
        return Ok(Some(own.kept.clone()));
    }
    let mut leaning = found.iter().filter(|other| other.linked() && other.kept == own.kept);
    let Some(heir) = leaning.next() else {
        files::trash(&own.at)?;
        return Ok(None);
    };
    unlink(&heir.at)?;
    fs::rename(&own.at, &heir.at).with_context(|| format!("Move {}", own.at.display()))?;
    for other in leaning {
        unlink(&other.at)?;
        symlink(&heir.at, &other.at).with_context(|| format!("Link {}", other.at.display()))?;
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each skill of `found`, with the agent that reads its folder and whether it is a link there.
    fn told(found: &[Found]) -> Vec<(&str, Option<Agent>, bool)> {
        found.iter().map(|skill| (skill.name.as_str(), skill.agent, skill.linked())).collect()
    }

    /// Writes a skill in `folder` that says `text` of itself.
    fn write(folder: &Path, text: &str) -> Result<()> {
        fs::create_dir_all(folder)?;
        Ok(fs::write(folder.join("SKILL.md"), text)?)
    }

    #[test]
    fn a_skill_is_one_row_for_the_agents_whose_folders_have_it_and_is_installed_by_a_link()
    -> Result<()> {
        let work = tempfile::tempdir()?;
        let work = fs::canonicalize(work.path())?;
        let [claude, codex, agy] =
            ["claude", "codex", "agy"].map(|agent| work.join(agent).join("skills"));
        let kept = work.join("kept/review");
        write(&claude.join("notes"), "---\nname: notes\ndescription: Take notes.\n---\n# Notes\n")?;
        write(&claude.join(".system"), "---\ndescription: Its own.\n---\n")?;
        write(&kept, "---\ndescription: >\n  Review a change\n  before it lands.\n---\n")?;
        fs::create_dir_all(claude.join("empty"))?;
        // Antigravity is on this Mac, with no skill yet, and Codex is not.
        fs::create_dir_all(work.join("agy"))?;
        let read = || -> Vec<Found> {
            let homes =
                [(Agent::Claude, &claude), (Agent::Codex, &codex), (Agent::Antigravity, &agy)];
            homes.into_iter().flat_map(|(agent, home)| within(agent, home, None)).collect()
        };
        assert_eq!(told(&read()), [("notes", Some(Agent::Claude), false)]);

        // A skill kept elsewhere is added by a link to it for each agent on this Mac.
        let homes = || [&claude, &codex, &agy].into_iter().cloned();
        add(&read(), &kept, homes())?;
        assert_eq!(fs::read_link(claude.join("review"))?, kept);
        assert_eq!(fs::read_link(agy.join("review"))?, kept);
        assert!(!work.join("codex").exists());
        // One of a name that is there is refused, as is a folder that holds no
        // skill, and one that no agent on this Mac could take.
        assert!(add(&read(), &kept, homes()).is_err());
        assert!(add(&read(), &claude.join("empty"), homes()).is_err());
        assert!(add(&read(), &work.join("nowhere"), homes()).is_err());
        write(&work.join("kept/other"), "---\ndescription: Other.\n---\n")?;
        assert!(add(&read(), &work.join("kept/other"), [codex.clone()].into_iter()).is_err());

        let found = read();
        let rows = list(&found);
        let row =
            |skill: &Skill| (skill.name.clone(), skill.description.clone(), skill.agents.clone());
        let both = vec![Agent::Claude, Agent::Antigravity];
        assert_eq!(
            rows.iter().map(row).collect::<Vec<_>>(),
            [
                ("notes".into(), "Take notes.".into(), vec![Agent::Claude]),
                ("review".into(), "Review a change before it lands.".into(), both),
            ]
        );
        assert_eq!(rows[1].file, kept.join("SKILL.md"));

        // Installed for another agent, it is a link to where the skill is
        // kept, not to another agent's link.
        let [notes, review] = [0, 1].map(|at| found[at].kept.clone());
        install(&review, "review", &codex)?;
        install(&notes, "notes", &codex)?;
        install(&notes, "notes", &agy)?;
        assert_eq!(fs::read_link(codex.join("review"))?, kept);
        assert_eq!(fs::read_link(agy.join("notes"))?, claude.join("notes"));
        assert!(install(&notes, "notes", &codex).is_err());
        let all = vec![Agent::Claude, Agent::Codex, Agent::Antigravity];
        let agents: Vec<_> = list(&read()).into_iter().map(|skill| skill.agents).collect();
        assert_eq!(agents, [all.clone(), all]);

        // Removed, a link goes alone, and where it led is told, to list the skill still.
        assert_eq!(remove(&read(), "review", Agent::Codex)?, Some(kept.clone()));
        assert!(remove(&read(), "review", Agent::Codex).is_err());
        assert!(!codex.join("review").exists() && kept.join("SKILL.md").is_file());
        // The folder others link to moves to the first of them, and the rest lead there.
        assert_eq!(remove(&read(), "notes", Agent::Claude)?, None);
        assert!(!claude.join("notes").exists() && !codex.join("notes").is_symlink());
        assert_eq!(fs::read_link(agy.join("notes"))?, codex.join("notes"));
        assert!(agy.join("notes/SKILL.md").is_file());
        assert_eq!(list(&read())[0].agents, [Agent::Codex, Agent::Antigravity]);
        Ok(())
    }

    #[test]
    fn what_comes_with_an_agent_is_listed_with_what_brings_it_and_is_not_installed_or_removed()
    -> Result<()> {
        let work = tempfile::tempdir()?;
        let work = fs::canonicalize(work.path())?;
        // Claude Code's plugins: one turned on, one turned off, and one installed for a single project.
        let plugin = |name: &str| work.join("plugins/cache").join(name);
        let copy = |name: &str, scope: &str| serde_json::json!([{ "scope": scope, "installPath": plugin(name) }]);
        let installed = serde_json::json!({ "version": 2, "plugins": {
            "rusty@market": copy("rusty", "user"),
            "off@market": copy("off", "user"),
            "local@market": copy("local", "project"),
        } });
        fs::create_dir_all(work.join("plugins"))?;
        fs::write(work.join("plugins/installed_plugins.json"), installed.to_string())?;
        let on =
            r#"{"enabledPlugins":{"rusty@market":true,"off@market":false,"local@market":true}}"#;
        fs::write(work.join("settings.json"), on)?;
        for name in ["rusty", "off", "local"] {
            write(
                &plugin(name).join("skills").join(format!("{name}-check")),
                "---\ndescription: Check.\n---\n",
            )?;
        }
        write(&work.join("skills/synced/account/docs"), "---\ndescription: Write a doc.\n---\n")?;
        write(&work.join("skills/review"), "---\ndescription: Review.\n---\n")?;

        let brought = brought(&work);
        assert_eq!(
            brought,
            [
                (plugin("rusty").join("skills"), "plugin rusty".to_owned()),
                (work.join("skills/synced/account"), "synced".to_owned()),
            ]
        );
        let own = within(Agent::Claude, &work.join("skills"), None);
        let given =
            brought.iter().flat_map(|(home, comes)| within(Agent::Claude, home, Some(comes)));
        let found: Vec<Found> = own.into_iter().chain(given).collect();
        let rows = list(&found);
        let row = |skill: &Skill| {
            (skill.name.clone(), skill.agents.clone(), skill.comes.values().cloned().collect())
        };
        let none = Vec::<Agent>::new;
        assert_eq!(
            rows.iter().map(row).collect::<Vec<(_, _, Vec<String>)>>(),
            [
                ("docs".to_owned(), none(), vec!["synced".to_owned()]),
                ("review".to_owned(), vec![Agent::Claude], vec![]),
                ("rusty-check".to_owned(), none(), vec!["plugin rusty".to_owned()]),
            ]
        );
        // It stays where it is, and one of the person's own may take its name.
        assert!(remove(&found, "docs", Agent::Claude).is_err());
        write(&work.join("mine/docs"), "---\ndescription: Mine.\n---\n")?;
        add(&found, &work.join("mine/docs"), [work.join("skills")].into_iter())?;
        assert_eq!(fs::read_link(work.join("skills/docs"))?, work.join("mine/docs"));
        Ok(())
    }
}
