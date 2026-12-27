//! One running ADE: the map, the shell panes, the routines it runs and the
//! machine's activity, shared by every window and connection.

mod routines;

use std::{
    collections::{HashMap, HashSet},
    env,
    path::{Path, PathBuf},
    sync::{Arc, Weak},
    thread,
    time::Duration,
};

use anyhow::{Context, Result, bail, ensure};
use parking_lot::Mutex;

use self::routines::Joined;
use crate::{
    agent::{self, Agent, Homes, claude},
    chat,
    control::{self, Answer, Call, Desk, Waiting},
    files::{self, Written},
    host,
    map::{self, Map, Snapshot},
    model::{Session, SessionKey, folder},
    pane::{self, Attached, Kind, PaneId, Panes, login_environment},
    search::{Hit, Query, Texts},
    skills, store,
    system::monitor::{self, Monitor, Sample},
    usage::{Asker, Ledger, LimitsRequest, Plan, Report},
};

/// How long a read waits for a pane's output before answering with none.
const READ_WAIT: Duration = Duration::from_secs(20);

pub struct Ade {
    map: Arc<Mutex<Map>>,
    panes: Panes,
    usage: Arc<Mutex<Ledger>>,
    asker: Arc<Asker>,
    /// What was said in the sessions, read when first searched.
    texts: Mutex<Texts>,
    /// Set up when the machine's activity is first asked for.
    monitor: Mutex<Option<Monitor>>,
    /// The panes that run a session ADE keeps, each with its session: one
    /// on a host, whose title there is read again when the pane closes, or
    /// one of an agent named in Settings, which tells its title as it runs.
    kept: Mutex<HashMap<PaneId, SessionKey>>,
    /// The hosts whose activity was asked for, each with its last reading.
    watched: Mutex<HashMap<String, Arc<Mutex<host::monitor::Watch>>>>,
    /// The files each session's agent wrote, read when first asked for.
    written: Mutex<Written>,
    /// The panes that run an agent as a chat, each with its driver.
    chats: Mutex<HashMap<PaneId, Box<dyn chat::Driver>>>,
    /// The program each chat on this machine runs its agent as, which is let
    /// go at rest once a newer build of that program is installed.
    programs: Mutex<HashMap<PaneId, String>>,
    /// The session each open pane runs, as a chat or in its terminal.
    running: Mutex<HashMap<PaneId, SessionKey>>,
    /// The routine runs that go on in a chat a tab holds, by its pane.
    joined: Mutex<HashMap<PaneId, Joined>>,
    /// The runs a tab is taking over from what followed them here.
    taken: Mutex<HashSet<i64>>,
    /// This ADE, for the threads that run routines.
    me: Weak<Ade>,
    /// The routine runs this ADE follows.
    following: Mutex<HashSet<i64>>,
    /// Held while ADE looks for routines to run, so one look runs at a time.
    looking: Mutex<()>,
    /// The calls other programs made, waiting for the page.
    desk: Desk,
    /// Where the store is, beside which ADE keeps its own skill.
    store: PathBuf,
}

impl Ade {
    /// Opens the store at `store`, or the per-user one, beside the agents' own
    /// sessions.
    pub fn open(store: Option<&Path>) -> Result<Arc<Self>> {
        // Asking the login shell for its environment can take a second, so it
        // is asked now and not when the first pane opens.
        thread::spawn(login_environment);
        // So is reading every installed font, for Settings.
        thread::spawn(crate::system::fonts::installed);
        let store = store::path(store)?;
        let mut map = Map::open(&store, Homes::find()?)?;
        map.forget_unstored()?;
        // Keepers are this very program, started again to keep one pane.
        let panes = Panes::new(&store, env::current_exe()?);
        let ade = Arc::new_cyclic(|me| Self {
            map: Arc::new(Mutex::new(map)),
            panes,
            usage: Arc::default(),
            asker: Arc::new(Asker::keeping(store.with_file_name("limits.json"))),
            store: store.clone(),
            texts: Mutex::default(),
            monitor: Mutex::default(),
            kept: Mutex::default(),
            watched: Mutex::default(),
            written: Mutex::default(),
            chats: Mutex::default(),
            programs: Mutex::default(),
            running: Mutex::default(),
            joined: Mutex::default(),
            taken: Mutex::default(),
            me: me.clone(),
            following: Mutex::default(),
            looking: Mutex::default(),
            desk: Desk::default(),
        });
        // So Settings opens on figures at hand: the agents' records are read,
        // and the agents asked for their limits, while nobody is waiting.
        let (homes, usage, asker) =
            (ade.map.lock().homes().clone(), Arc::clone(&ade.usage), Arc::clone(&ade.asker));
        thread::spawn(move || {
            let _ = usage.lock().report(&homes);
            let _ =
                asker.plans(&homes, &Agent::READ, true, |agent| usage.lock().plan(&homes, agent));
        });
        Ok(ade)
    }

    /// Answers a request about the map. A routine asked to run starts at
    /// once, or says what it waits for.
    pub fn map(&self, request: map::Request) -> Result<Snapshot> {
        let asked = match request {
            map::Request::RunRoutine { routine } => Some(routine),
            _ => None,
        };
        let snapshot = self.map.lock().handle(request)?;
        let Some(routine) = asked else { return Ok(snapshot) };
        self.run_due()?;
        let map = self.map.lock();
        ensure!(
            !map.store().routine_asked(routine)?,
            "Its session is open in a terminal. It runs once that closes."
        );
        map.snapshot()
    }

    /// Takes the calls other programs make, as `noema-ade` commands typed in
    /// a pane and the tools of `noema-ade mcp`, on the socket among the
    /// keepers', unless another ADE on the same store takes them already.
    pub fn listen(&self) -> Result<()> {
        control::listen(self.panes.room(), self.me.clone())
    }

    /// Answers the page about the calls waiting for it: those it takes, or
    /// nothing once it answered one.
    pub fn control(&self, request: control::Request) -> Vec<Waiting> {
        match request {
            control::Request::Take => self.desk.take(READ_WAIT),
            control::Request::Answer { id, answer } => {
                self.desk.answer(id, answer);
                Vec::new()
            }
        }
    }

    /// Hands a call to the page and waits for its answer.
    pub(crate) fn relay(&self, call: Call) -> Answer {
        self.desk.relay(call)
    }

    /// The tokens the agents used. The first answer reads every record, so the
    /// map is held only long enough to learn where the records are.
    pub fn usage(&self) -> Result<Report> {
        let homes = self.map.lock().homes().clone();
        self.usage.lock().report(&homes)
    }

    /// Each agent's plan limits, in the agents' order, or one agent's. With
    /// `ask`, the agents that are asked are asked first, unless they were
    /// lately, which takes each a few seconds.
    pub fn limits(&self, request: LimitsRequest) -> Result<Vec<Plan>> {
        let homes = self.map.lock().homes().clone();
        let agents: Vec<_> = Agent::READ
            .into_iter()
            .filter(|agent| request.agent.is_none_or(|one| one == *agent))
            .collect();
        let recorded = |agent| self.usage.lock().plan(&homes, agent);
        self.asker.plans(&homes, &agents, request.ask, recorded)
    }

    /// The sessions in which the query's text was said, of every session the
    /// agents keep. The first search reads every record, as the first count of
    /// tokens does, and a query with no text only does that reading.
    pub fn search(&self, query: &Query) -> Result<Vec<Hit>> {
        let homes = self.map.lock().homes().clone();
        self.texts.lock().find(&homes, &query.text)
    }

    /// What a session's record tells as a chat, or a picture it holds. The
    /// map is held while the record is found, which reads a Codex rollout's
    /// first line, and a session not yet stored tells nothing.
    pub fn chat(&self, request: chat::Request) -> Result<chat::Reply> {
        let (chat::Request::Read { session, .. }
        | chat::Request::Agent { session, .. }
        | chat::Request::Picture { session, .. }) = &request;
        let agent = session.agent;
        let host = {
            let map = self.map.lock();
            let name = map.session(session).and_then(|listed| listed.host.clone());
            name.map(|name| map.host(&name)).transpose()?
        };
        // On a host, what was said is read from there, a stretch at a time.
        if let Some(host) = host {
            let chat::Request::Read { from, before, seen, .. } = request else {
                bail!("On a host, a chat reads what was said and no more");
            };
            let Some(mut record) = host::Record::open(&host, &session.id)? else {
                return Ok(chat::Reply::default());
            };
            return chat::read_in(agent, &mut record, from, before, seen);
        }
        let Some(record) = self.source(session)? else { return Ok(chat::Reply::default()) };
        match request {
            chat::Request::Read { from, before, seen, .. } => {
                chat::read(agent, &record, from, before, seen)
            }
            chat::Request::Agent { agent: id, .. } => {
                let own = agent.behaviour().sub_agent(&record.path, &id)?;
                chat::read(agent, &own.as_path().into(), Some(0), None, 0)
            }
            chat::Request::Picture { row, nth, from, .. } => {
                let picture = Some(chat::picture(agent, &record, &row, nth, from)?);
                Ok(chat::Reply { picture, ..chat::Reply::default() })
            }
        }
    }

    /// Where a session's record is, after those of the threads it continues,
    /// as a Codex fork does; none for a session not yet stored.
    fn source(&self, session: &SessionKey) -> Result<Option<chat::Source>> {
        let map = self.map.lock();
        let Some(path) = map.records(session)?.0.into_iter().next() else { return Ok(None) };
        let mut source = chat::Source::from(path.as_path());
        let (agent, mut at) = (session.agent, path);
        // A fork of a fork continues both; a chain no longer listed ends there.
        while source.bases.len() < 8
            && let Some((parent, end)) = agent.behaviour().base(&at)?
            && let Some(found) = (map.records(&SessionKey { agent, id: parent }).ok())
                .and_then(|(records, _)| records.into_iter().next())
        {
            source.bases.insert(0, (found.clone(), end));
            at = found;
        }
        Ok(Some(source))
    }

    /// What the machine is doing now, and what each open pane's processes add
    /// up to, or what a host reached over SSH is doing. Readings of a machine
    /// are taken one at a time, each covering the time since the last.
    pub fn monitor(&self, request: &monitor::Request) -> Result<Sample> {
        if let Some(name) = &request.host {
            let host = self.map.lock().host(name)?;
            // The table is held only to find the host's readings, never while it is read.
            let watch = Arc::clone(self.watched.lock().entry(name.clone()).or_default());
            return watch.lock().sample(&host);
        }
        let panes = self.panes.processes();
        let mut monitor = self.monitor.lock();
        let monitor = match &mut *monitor {
            Some(monitor) => monitor,
            unset => unset.insert(Monitor::new()?),
        };
        monitor.sample(&panes)
    }

    /// Answers a request about files: a folder's entries, a file to open or
    /// save, a repository's changes and a changed file's text before. The map
    /// is held only to learn where a session's records are.
    pub fn files(&self, request: files::Request) -> Result<files::Reply> {
        let records = |session: &SessionKey| self.map.lock().records(session);
        files::handle(
            request,
            |session| {
                let (records, folder) = records(session)?;
                self.written.lock().files(session, &records, folder.as_deref())
            },
            |session| {
                let (records, folder) = records(session)?;
                self.written.lock().folders(session, &records, folder.as_deref())
            },
        )
    }

    /// Answers a request about a pane. The map is held only for a moment
    /// around opening and closing, so a waiting read never holds up the map.
    pub fn pane(&self, request: pane::Request) -> Result<pane::Reply> {
        let mut reply = pane::Reply::default();
        match request {
            pane::Request::Open { session, rows, cols, light, keeper, chat: false } => {
                self.resume(session, (rows, cols), light, keeper, &mut reply)?;
            }
            pane::Request::Open { session, rows, cols, keeper, .. } => {
                self.converse(&session, (rows, cols), keeper, &mut reply)?;
            }
            pane::Request::Start(start) => self.start(start, &mut reply)?,
            pane::Request::Shell(shell) => self.open_shell(shell, &mut reply)?,
            pane::Request::Read { pane } => self.read(pane, &mut reply)?,
            pane::Request::Send { pane, text, pictures } => {
                let (line, told) =
                    self.driving(pane, |driver| Ok(driver.send(&text, &pictures)))?;
                self.panes.write(pane, line.as_bytes())?;
                reply.events = Some(told);
            }
            pane::Request::Set { pane, setting, value } => {
                let (line, told) = self.driving(pane, |driver| driver.set(&setting, &value))?;
                self.panes.write(pane, line.as_bytes())?;
                reply.events = Some(told);
            }
            pane::Request::Answer { pane, ask, answer } => {
                let (line, told) = self.driving(pane, |driver| driver.answer(&ask, answer))?;
                self.panes.write(pane, line.as_bytes())?;
                reply.events = Some(told);
            }
            pane::Request::Interrupt { pane } => self.tell(pane, |driver| Ok(driver.stop()))?,
            pane::Request::Halt { pane, job } => self.tell(pane, |driver| driver.halt(&job))?,
            pane::Request::Restore { pane, row } => {
                self.tell(pane, |driver| driver.restore(&row))?;
            }
            pane::Request::Write { pane, data } => self.panes.write(pane, data.as_bytes())?,
            pane::Request::Resize { pane, rows, cols } => self.panes.resize(pane, rows, cols)?,
            pane::Request::Background { pane, on } => self.panes.background(pane, on)?,
            pane::Request::Strays { known } => {
                let found = self.panes.strays(&known).into_iter();
                let found =
                    found.map(|(keeper, at)| pane::Stray { keeper, folder: folder::label(&at) });
                reply.strays = Some(found.collect());
            }
            pane::Request::Close { pane } => self.close(pane)?,
            pane::Request::Served { pane } => reply.ports = Some(self.panes.served(pane)?),
            pane::Request::Locate { pane, paths } => {
                let found = self.panes.locate(pane, &paths)?;
                let found =
                    found.into_iter().map(|path| path.map(|path| path.display().to_string()));
                reply.paths = Some(found.collect());
            }
            pane::Request::Follow { pane, link } => self.panes.follow(pane, &link)?,
            pane::Request::Folder { pane } => {
                reply.folder = Some(self.panes.folder(pane)?.display().to_string());
            }
            pane::Request::Waits { pane, folder } => {
                reply.prompt = Some(self.panes.waits_in(pane, &folder::from_label(&folder))?);
            }
            pane::Request::Typed { pane } => {
                let front = self.panes.front(pane)?;
                if let Some(front) = front
                    && let Some((agent, named)) = agent::typed(&front.line)
                {
                    let behaviour = agent.behaviour();
                    let home = self.map.lock().homes().of(agent).map(Path::to_path_buf);
                    // What the agent has open now, as its own resuming changes it, else what was typed.
                    let running = home.and_then(|home| behaviour.running(&home, &front.processes));
                    reply.agent = Some(agent);
                    reply.session = running.or(named).map(|id| SessionKey { agent, id });
                    reply.light = behaviour.draws_light();
                }
            }
            // What came in front after the agent ended is left to run.
            pane::Request::StopTyped { pane } => {
                let front = self.panes.front(pane)?;
                if front.is_some_and(|front| agent::typed(&front.line).is_some()) {
                    self.panes.stop_front(pane)?;
                }
            }
            pane::Request::Retype { pane, session } => {
                let launch = {
                    let map = self.map.lock();
                    let session =
                        map.session(&session).context("That session is no longer listed")?;
                    ensure!(session.host.is_none(), "That session runs on a host");
                    session.key.agent.behaviour().open(session)?
                };
                let here = self.panes.folder(pane)?;
                let line = pane::typed_line(&launch, &here);
                self.panes.write(pane, format!("{line}\r").as_bytes())?;
            }
        }
        Ok(reply)
    }

    /// Stops a pane's process and forgets the pane.
    fn close(&self, pane: PaneId) -> Result<()> {
        self.chats.lock().remove(&pane);
        self.programs.lock().remove(&pane);
        self.running.lock().remove(&pane);
        self.panes.close(pane);
        self.part(pane)?;
        self.map.lock().settle(pane)?;
        if let Some(session) = self.kept.lock().remove(&pane) {
            self.follow_title(session);
        }
        Ok(())
    }

    /// Answers a request about the hosts reached over SSH. The map is held
    /// only to learn which hosts there are, never while one is reached.
    pub fn hosts(&self, request: host::Request) -> Result<host::Reply> {
        let named = |name: &str| self.map.lock().host(name);
        Ok(match request {
            // With no connection open anywhere, no host needs asking.
            host::Request::Status if !host::any_open() => {
                host::Reply { connected: Some(Vec::new()), ..host::Reply::default() }
            }
            host::Request::Status => {
                let mut hosts = self.map.lock().hosts()?;
                hosts.retain(|host| !host.hidden);
                // Each is asked of its own `ssh`, all at once.
                let open = thread::scope(|scope| {
                    let asked: Vec<_> =
                        hosts.iter().map(|host| scope.spawn(|| host::connected(host))).collect();
                    asked.into_iter().map(|asked| asked.join().unwrap_or(false)).collect::<Vec<_>>()
                });
                let connected = hosts
                    .into_iter()
                    .zip(open)
                    .filter_map(|(host, open)| open.then_some(host.name));
                host::Reply { connected: Some(connected.collect()), ..host::Reply::default() }
            }
            host::Request::Probe { host } => {
                host::Reply { probe: Some(host::probe(&named(&host)?)), ..host::Reply::default() }
            }
            host::Request::Disconnect { host } => {
                host::disconnect(&named(&host)?);
                host::Reply::default()
            }
        })
    }

    /// Answers what Settings asks about the skills on this Mac.
    pub fn skills(&self, request: skills::Request) -> Result<Vec<skills::Skill>> {
        skills::answer(request, Some(&self.store))
    }

    /// Opens a session in a new pane, or finds the pane that still runs it:
    /// with its agent on this machine, or on the host ADE started it on.
    fn resume(
        &self,
        session: SessionKey,
        (rows, cols): (u16, u16),
        light: bool,
        keeper: Option<String>,
        reply: &mut pane::Reply,
    ) -> Result<()> {
        let on_host =
            self.map.lock().session(&session).is_some_and(|session| session.host.is_some());
        if on_host {
            // The host's own title for it may be newer than ADE's.
            self.follow_title(session.clone());
        }
        let found = self.found(keeper, rows, cols, reply)?;
        if found == Found::Elsewhere {
            return Ok(());
        }
        if found == Found::Not {
            ensure!(
                self.run_in(&session)?.is_none(),
                "Its routine is at work in it. Open it as a chat."
            );
            let (launch, host) = {
                let map = self.map.lock();
                let session = map.session(&session).context("That session is no longer listed")?;
                if let Some(name) = &session.host {
                    let host = map.host(name)?;
                    (resume_on(&host, session)?, Some(host))
                } else {
                    let behaviour = session.key.agent.behaviour();
                    (behaviour.for_pane(behaviour.open(session)?, light, &map.servers()), None)
                }
            };
            reply.note = host.as_ref().and_then(host::sign_in);
            opened_in(
                reply,
                self.panes.open(&launch, login_environment(), rows, cols, Kind::Agent)?,
            );
        }
        if let Some(pane) = reply.pane {
            self.running.lock().insert(pane, session.clone());
            if on_host {
                self.kept.lock().insert(pane, session);
            }
        }
        Ok(())
    }

    /// Opens a shell as [`pane::Request::Shell`] asks: one put in the
    /// background is found again, or has ended, and one another ADE holds is
    /// left to it.
    fn open_shell(&self, shell: pane::Shell, reply: &mut pane::Reply) -> Result<()> {
        let pane::Shell { folder, beside, host, rows, cols, keeper, kept_only } = shell;
        let found = self.found(keeper, rows, cols, reply)?;
        let open = found == Found::Not && !kept_only;
        match (host, found) {
            (_, Found::Elsewhere) => {}
            (Some(name), _) => self.shell_on(&name, &folder, (rows, cols), open, reply)?,
            (None, Found::Here) => {
                let pane = reply.pane.context("A pane was found with no number")?;
                reply.folder = Some(folder::label(&self.panes.folder(pane)?));
            }
            (None, Found::Not) if open => self.shell_here(&folder, beside, (rows, cols), reply)?,
            (None, Found::Not) => {}
        }
        Ok(())
    }

    /// Opens a shell on this machine in `folder`, or where the pane `beside` works now.
    fn shell_here(
        &self,
        folder: &str,
        beside: Option<PaneId>,
        (rows, cols): (u16, u16),
        reply: &mut pane::Reply,
    ) -> Result<()> {
        let working = beside.and_then(|pane| self.panes.folder(pane).ok());
        let launch = pane::shell(&working.unwrap_or_else(|| folder::from_label(folder)))?;
        // A login shell makes its environment from its profile, as in a
        // terminal app. Given what the profile already made, it would search
        // every folder of `PATH` twice, in another order.
        opened_in(reply, self.panes.open(&launch, None, rows, cols, Kind::Shell)?);
        reply.folder = Some(folder::label(&launch.folder));
        Ok(())
    }

    /// Answers the folder of a shell on the host called `name`, in `folder`
    /// there, and opens it with `ssh` when `open`, as its keeper no longer
    /// holds the connection.
    fn shell_on(
        &self,
        name: &str,
        folder: &str,
        (rows, cols): (u16, u16),
        open: bool,
        reply: &mut pane::Reply,
    ) -> Result<()> {
        let host = self.map.lock().host(name)?;
        let folder = host.folder_for(folder);
        if open {
            let launch = host::shell(&host, folder)?;
            reply.note = host::sign_in(&host);
            opened_in(
                reply,
                self.panes.open(&launch, login_environment(), rows, cols, Kind::Shell)?,
            );
        }
        reply.folder = Some(folder.unwrap_or("~").into());
        Ok(())
    }

    /// Asks a session's host, in the background, for the title it keeps for
    /// the session, and takes it into ADE's own record. The next snapshot
    /// shows it.
    fn follow_title(&self, key: SessionKey) {
        let map = Arc::clone(&self.map);
        thread::spawn(move || {
            let host = {
                let map = map.lock();
                let name = map.session(&key).and_then(|session| session.host.clone());
                name.and_then(|name| map.host(&name).ok())
            };
            let Some(host) = host else { return };
            if let Ok(Some(title)) = host::claude_title(&host, &key.id) {
                let _ = map.lock().retitle(&key, &title, false);
            }
        });
    }

    /// Runs a session's agent as a chat, with no terminal, or finds the keeper
    /// that still runs it so. What a found one kept is told as events. A
    /// keeper that has gone ran an agent with nothing left to do, and nothing
    /// is started in its place: a chat's agent starts when it is wanted. One
    /// a routine's run has at work is taken over from the run.
    fn converse(
        &self,
        session: &SessionKey,
        size: (u16, u16),
        keeper: Option<String>,
        reply: &mut pane::Reply,
    ) -> Result<()> {
        // A session ADE keeps itself takes the title its host or agent gives it.
        let (launch, titled, servers) = {
            let map = self.map.lock();
            let servers = map.servers();
            let session = map.session(session).context("That session is no longer listed")?;
            let folder = session.folder.as_deref().unwrap_or(Path::new("/"));
            match (&session.host, &session.acp) {
                (Some(name), _) => {
                    let command = claude::chat_on_host(claude::resume_args(&session.key.id));
                    let folder = folder.to_str().unwrap_or("~");
                    (host::chatting(&map.host(name)?, folder, &command)?, true, Vec::new())
                }
                (None, Some(name)) => (map.named(name)?.launch(folder)?, true, servers),
                (None, None) => {
                    let behaviour = session.key.agent.behaviour();
                    (behaviour.as_chat(behaviour.open(session)?, &servers), false, servers)
                }
            }
        };
        let mut driver = session.agent.behaviour().driver(Some(&session.id), &launch.folder);
        driver.serve(&servers);
        let run = self.run_in(session)?.filter(|run| keeper.is_none() || keeper == run.keeper);
        let keeper = keeper.or_else(|| run.as_ref()?.keeper.clone());
        let taking = run.map(|run| self.taking(&run));
        let kept = keeper.is_some();
        let found = self.found(keeper, size.0, size.1, reply)?;
        if found == Found::Here {
            // What the agent replied to before is told again, and answers to it are not.
            // Rows that are not the record's are left to it, which tells them too.
            let retells = driver.retells();
            reply.events = reply.data.take().map(|kept| {
                let told = driver.found(&kept).into_iter();
                told.filter(|event| {
                    retells || !matches!(event, chat::Event::Item(_) | chat::Event::More { .. })
                })
                .collect()
            });
        } else if kept {
            // One gone has nothing left to do, and one another ADE holds runs there.
            return Ok(());
        } else {
            let opened =
                self.panes.open(&launch, login_environment(), size.0, size.1, Kind::Chat)?;
            opened_in(reply, opened);
        }
        let pane = reply.pane.context("A chat opened with no pane")?;
        self.running.lock().insert(pane, session.clone());
        if found == Found::Here {
            self.take_over(session, pane, taking, reply)?;
        }
        if titled {
            self.kept.lock().insert(pane, session.clone());
        } else {
            self.programs.lock().insert(pane, launch.program);
        }
        self.greet(pane, driver)
    }

    /// Starts a new session in a new pane, as [`pane::Request::Start`] asks.
    fn start(&self, start: pane::Start, reply: &mut pane::Reply) -> Result<()> {
        let pane::Start { domain, agent, folder, name, host, acp, rows, cols, light, chat, fork } =
            start;
        let (mut plan, host, servers) = {
            let mut map = self.map.lock();
            // A session on a host is handed none: they would run there.
            let servers = if host.is_some() { Vec::new() } else { map.servers() };
            let host = host.map(|name| map.host(&name)).transpose()?;
            let plan = map.plan_start(
                domain,
                agent,
                &folder,
                name.as_deref(),
                host.as_ref(),
                acp.as_deref(),
            )?;
            (plan, host, servers)
        };
        // An agent named in Settings speaks only as a chat.
        let chat = chat || agent == Agent::Acp;
        let kind = if chat { Kind::Chat } else { Kind::Agent };
        let driver = if chat {
            plan.launch = match &host {
                Some(host) => {
                    ensure!(fork.is_none(), "On a host, a chat cannot fork another");
                    let command =
                        claude::chat_on_host(claude::start_args(&plan.key.id, name.as_deref()));
                    host::chatting(host, plan.host_folder().unwrap_or("~"), &command)?
                }
                None => agent.behaviour().as_chat(plan.launch, &servers),
            };
            let mut driver = match fork {
                Some(fork) => self.fork(&fork, &mut plan.launch)?,
                // An agent that chooses the session's ID tells it once the session has begun.
                None => agent.behaviour().driver(None, &plan.launch.folder),
            };
            driver.serve(&servers);
            Some(driver)
        } else {
            None
        };
        if !chat && host.is_none() {
            // A person's own theme is read from this machine's settings, which a host does not share.
            plan.launch = agent.behaviour().for_pane(plan.launch, light, &servers);
        }
        reply.note = host.as_ref().and_then(host::sign_in);
        let (pane, keeper) =
            self.panes.open(&plan.launch, login_environment(), rows, cols, kind)?;
        if let Some(driver) = driver {
            if host.is_none() && agent != Agent::Acp {
                self.programs.lock().insert(pane, plan.launch.program.clone());
            }
            self.greet(pane, driver)?;
        }
        let key = plan.key.clone();
        if host.is_some() || agent == Agent::Acp {
            self.kept.lock().insert(pane, key.clone());
        }
        let recorded = self.map.lock().record_start(domain, plan, pane, name.as_deref());
        if recorded.is_err() {
            self.panes.close(pane);
        }
        recorded?;
        self.running.lock().insert(pane, key.clone());
        opened_in(reply, (pane, keeper));
        reply.session = Some(key);
        Ok(())
    }

    /// The driver of a new chat that forks a session from a row the person
    /// said there, with what `launch` is given to resume the session that far.
    fn fork(&self, fork: &pane::Fork, launch: &mut agent::Launch) -> Result<Box<dyn chat::Driver>> {
        let parent = &fork.session;
        let record = self.source(parent)?.context("That session has no record to fork yet")?;
        let point = chat::fork_point(parent.agent, &record, &fork.row)?;
        parent.agent.behaviour().fork(&parent.id, point, launch)
    }

    /// Waits for what a pane's program prints. A terminal's comes as it is,
    /// and a chat's as what it tells.
    fn read(&self, pane: PaneId, reply: &mut pane::Reply) -> Result<()> {
        let (data, exited) = self.panes.read(pane, READ_WAIT)?;
        reply.exited = Some(exited);
        if exited {
            self.running.lock().remove(&pane);
        }
        let (events, back, started, titled) = {
            let mut chats = self.chats.lock();
            let Some(driver) = chats.get_mut(&pane) else {
                reply.data = Some(data);
                return Ok(());
            };
            let (events, back) = driver.take(&data);
            // An agent that ended says why in words of its own.
            reply.note = exited.then(|| driver.said()).flatten();
            (events, back, driver.started(), driver.titled())
        };
        // What the agent told is taken already, so it goes back whatever follows.
        reply.events = Some(self.overhear(pane, events, exited));
        // An agent that has just ended takes no answer.
        if !back.is_empty() && !exited {
            let _ = self.panes.write(pane, back.as_bytes());
        }
        // An agent quiet since the last read is let go if a newer build of it
        // was installed meanwhile, for the chat to start that one.
        if data.is_empty() && !exited && self.outdated(pane) {
            self.close(pane)?;
            (reply.exited, reply.renewed) = (Some(true), Some(true));
            return Ok(());
        }
        // A new session is known by its ID from the moment its agent chose it, and its tab is told at once.
        if let Some(id) = started {
            reply.session = self.map.lock().identify(pane, &id)?;
            for sessions in [&self.kept, &self.running] {
                if let (Some(key), Some(known)) = (&reply.session, sessions.lock().get_mut(&pane)) {
                    known.clone_from(key);
                }
            }
        }
        // A session ADE keeps takes the title its agent gives it, unless that is empty.
        if let Some(title) = titled
            && let Some(key) = self.kept.lock().get(&pane).cloned()
        {
            let _ = self.map.lock().retitle(&key, &title, false);
        }
        Ok(())
    }

    /// Asks a chat's agent who it is and what it runs with, and keeps its
    /// driver to read what it tells. One found running is asked again, for
    /// what it answered the first time may be long gone from what its keeper
    /// kept.
    fn greet(&self, pane: PaneId, mut driver: Box<dyn chat::Driver>) -> Result<()> {
        let hello = driver.hello();
        self.chats.lock().insert(pane, driver);
        self.panes.write(pane, hello.as_bytes())
    }

    /// Whether the chat `pane` runs an agent at rest whose program was
    /// installed again since it started, with a session it can be resumed
    /// on. Its driver is dropped then, so nothing more goes to it.
    fn outdated(&self, pane: PaneId) -> bool {
        let Some(program) = self.programs.lock().get(&pane).cloned() else { return false };
        let rests = |chats: &HashMap<PaneId, Box<dyn chat::Driver>>| {
            chats.get(&pane).is_some_and(|driver| driver.rests())
        };
        // Each lock is let go before the next is taken.
        if !rests(&self.chats.lock()) {
            return false;
        }
        let unstored = self.map.lock().unstored_in(pane);
        if unstored || !self.panes.superseded(pane, &program, pane::search_path().as_deref()) {
            return false;
        }
        // Asked again, as something may have been sent to it meanwhile.
        let mut chats = self.chats.lock();
        rests(&chats) && chats.remove(&pane).is_some()
    }

    /// Writes to the agent of the chat `pane` runs what `act` makes of its driver.
    fn tell(
        &self,
        pane: PaneId,
        act: impl FnOnce(&mut dyn chat::Driver) -> Result<String>,
    ) -> Result<()> {
        let line = self.driving(pane, act)?;
        self.panes.write(pane, line.as_bytes())
    }

    /// What `act` makes of the driver of the chat `pane` runs.
    fn driving<T>(
        &self,
        pane: PaneId,
        act: impl FnOnce(&mut dyn chat::Driver) -> Result<T>,
    ) -> Result<T> {
        let mut chats = self.chats.lock();
        act(chats.get_mut(&pane).context("That pane runs no chat")?.as_mut())
    }

    /// Finds a pane's keeper again, if one is named and is still there, and
    /// answers with the pane and what its program printed, as kept. One that
    /// another ADE holds is left to it, and the reply says so.
    fn found(
        &self,
        keeper: Option<String>,
        rows: u16,
        cols: u16,
        reply: &mut pane::Reply,
    ) -> Result<Found> {
        let Some(name) = keeper else { return Ok(Found::Not) };
        Ok(match self.panes.attach(&name, rows, cols)? {
            Attached::Here(pane, kept) => {
                (reply.pane, reply.keeper, reply.data) = (Some(pane), Some(name), Some(kept));
                Found::Here
            }
            Attached::Elsewhere => {
                (reply.keeper, reply.elsewhere) = (Some(name), Some(true));
                Found::Elsewhere
            }
            Attached::Gone => Found::Not,
        })
    }
}

/// The command that reopens `session`, which ADE started on `host`, in
/// Claude Code's own interface there.
fn resume_on(host: &host::Host, session: &Session) -> Result<agent::Launch> {
    let folder = session.folder.as_deref().and_then(Path::to_str).unwrap_or("~");
    let command = agent::claude::on_host(agent::claude::resume_args(&session.key.id));
    host::running(host, folder, &command)
}

/// Whether a pane's keeper was found again.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Found {
    Here,
    /// Another ADE holds it.
    Elsewhere,
    Not,
}

/// Answers with a new pane and its keeper's name.
fn opened_in(reply: &mut pane::Reply, (pane, keeper): (PaneId, String)) {
    (reply.pane, reply.keeper) = (Some(pane), Some(keeper));
}
