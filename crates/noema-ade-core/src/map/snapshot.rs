//! The map as the interface draws it.

use std::{collections::HashMap, time::SystemTime};

use anyhow::Result;
use serde::Serialize;

use crate::{
    agent::{Agent, acp::Named},
    host::{self, Host},
    mcp::Server,
    model::{DomainId, Session, SessionKey, folder, session::unix_seconds},
    routine::{Routine, Run},
    store::{Appearance, OpenPanes, Profile, Shortcuts, Store},
};

/// How many of each routine's runs are drawn, the latest.
const RUNS_SHOWN: usize = 20;

/// Everything on the map at one moment.
#[derive(Debug, Serialize)]
pub struct Snapshot {
    pub domains: Vec<DomainView>,
    /// Every link as `[parent, child]`.
    pub links: Vec<(DomainId, DomainId)>,
    /// Every session the agents list, most recent first. One with no domains is
    /// unassigned.
    pub sessions: Vec<SessionView>,
    /// Assigned sessions the agent no longer lists.
    pub missing: Vec<MissingSession>,
    /// The folder the last new session was started in.
    pub last_folder: Option<String>,
    /// The agent the last new session was started with.
    pub last_agent: Agent,
    /// Keys given to new sessions before their agent chose an ID, each as
    /// `[given, chosen]`.
    pub replaced: Vec<(SessionKey, SessionKey)>,
    /// Sessions ADE started that their agent has not stored yet, so they
    /// cannot be opened again.
    pub waiting: Vec<SessionKey>,
    /// The panes open when ADE last stopped.
    pub panes: OpenPanes,
    pub appearance: Appearance,
    /// The shortcuts moved to other keys.
    pub shortcuts: Shortcuts,
    /// Who uses this copy of ADE.
    pub profile: Profile,
    /// The machines reached over SSH: those of the person's `ssh` config, and
    /// those added in ADE.
    pub hosts: Vec<Host>,
    /// The agents named in Settings, each run by a command that speaks ACP.
    pub agents: Vec<Named>,
    /// The MCP servers listed in Settings, which every agent is handed.
    pub servers: Vec<Server>,
    /// The routines, by name.
    pub routines: Vec<RoutineView>,
}

#[derive(Debug, Serialize)]
pub struct RoutineView {
    #[serde(flatten)]
    pub routine: Routine,
    /// Its schedule in a few words.
    pub said: String,
    /// When it next runs on its schedule, in Unix seconds.
    pub next: Option<i64>,
    /// Its latest runs, the latest first.
    pub runs: Vec<Run>,
}

#[derive(Debug, Serialize)]
pub struct DomainView {
    pub id: DomainId,
    pub name: String,
    pub x: f64,
    pub y: f64,
    /// The distinct sessions on this domain and on every subdomain.
    pub sessions: Vec<SessionKey>,
    /// The most recent activity among those sessions.
    pub updated: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct SessionView {
    #[serde(flatten)]
    pub key: SessionKey,
    pub title: String,
    pub folder: Option<String>,
    pub updated: i64,
    /// The host it runs on, over SSH. Left out for a session on this machine.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    /// The agent named in Settings that runs it, for one that speaks ACP.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acp: Option<String>,
    /// The domains this session belongs to directly.
    pub domains: Vec<DomainId>,
    /// The routine that runs in it, by name, if one does.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub routine: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct MissingSession {
    #[serde(flatten)]
    pub key: SessionKey,
    pub domains: Vec<DomainId>,
}

impl Snapshot {
    /// Joins what the store holds with the sessions the agent listed.
    pub(super) fn of(
        store: &Store,
        listed: &[Session],
        replaced: &[(SessionKey, SessionKey)],
        waiting: Vec<SessionKey>,
    ) -> Result<Self> {
        let updated: HashMap<_, _> =
            listed.iter().map(|session| (&session.key, session.updated)).collect();
        let domains = store
            .domains()?
            .into_iter()
            .map(|domain| {
                let sessions = store.sessions_on(domain.id)?;
                let latest = sessions.iter().filter_map(|key| updated.get(key).copied()).max();
                let (id, name, x, y) = (domain.id, domain.name, domain.x, domain.y);
                Ok(DomainView { id, name, x, y, sessions, updated: latest })
            })
            .collect::<Result<_>>()?;

        let mut domains_of = HashMap::<SessionKey, Vec<DomainId>>::new();
        for (domain, session) in store.assignments()? {
            domains_of.entry(session).or_default().push(domain);
        }
        let mut routine_of = store.routine_sessions()?;
        let sessions = listed
            .iter()
            .map(|session| SessionView {
                key: session.key.clone(),
                title: session.title.clone(),
                folder: session.folder.as_deref().map(folder::label),
                updated: session.updated,
                host: session.host.clone(),
                acp: session.acp.clone(),
                domains: domains_of.remove(&session.key).unwrap_or_default(),
                routine: routine_of.remove(&session.key),
            })
            .collect();
        // Whatever is left was assigned but is no longer listed by its agent.
        let mut missing: Vec<_> =
            domains_of.into_iter().map(|(key, domains)| MissingSession { key, domains }).collect();
        missing.sort_by(|a, b| a.key.cmp(&b.key));

        let now = unix_seconds(SystemTime::now());
        let routines = store
            .routines()?
            .into_iter()
            .map(|routine| {
                let (next, runs) = (routine.next(now), store.runs(routine.id, RUNS_SHOWN)?);
                Ok(RoutineView { said: routine.said(), routine, next, runs })
            })
            .collect::<Result<_>>()?;

        Ok(Self {
            domains,
            links: store.links()?,
            sessions,
            missing,
            last_folder: store.last_folder()?.as_deref().map(folder::label),
            last_agent: store.last_agent()?,
            replaced: replaced.to_vec(),
            waiting,
            panes: store.open_panes()?,
            appearance: store.appearance()?,
            shortcuts: store.shortcuts()?,
            profile: store.profile()?,
            hosts: host::all(&store.hosts()?),
            agents: store.named_agents()?,
            servers: store.servers()?,
            routines,
        })
    }
}
