//! What a phone asks of a running ADE: which sessions there are, how each
//! one open in the window stands, what a chat's agent tells as it works, and
//! what to tell it.
//!
//! A phone is a second reader. The window's page stays the one reader of
//! every pane and its chats the ones that speak to their agents, so a phone
//! follows a chat through the agent's own record and the chat's
//! [`Feed`](crate::chat), and what it does goes to the window's page as a
//! call, as another program's does. [`Ade::phone`](crate::Ade::phone)
//! answers these.

use std::net::IpAddr;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    agent::Agent,
    chat::{Answer, Heard},
    map::{DomainView, SessionView},
    model::{DomainId, SessionKey},
    pane::PaneId,
};

/// A request from a phone. Those that act go to the window's page as they
/// came, each under its own name.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    /// Pairs this phone by the code the Mac shows, under the name the phone
    /// gives itself. The one request a phone not yet paired may make.
    /// `was` is the token it passed by before, where it pairs again: it
    /// then keeps its place and its name among the paired phones.
    Pair {
        code: String,
        name: String,
        #[serde(default)]
        was: Option<String>,
        /// The address it comes from, which the door notes and no phone can
        /// say: a tailnet may know the device there by name.
        #[serde(skip)]
        from: Option<IpAddr>,
    },
    /// Every domain and session, as the lists show them.
    Sessions,
    /// The sessions open in the window, and how each stands, as its page
    /// last told.
    Board,
    /// What the agent of the chat that runs `session` told after the event
    /// numbered `after`, waiting a while for more. `pane` is the pane an
    /// earlier answer named: a session that runs in another since is told
    /// from its start.
    Watch {
        session: SessionKey,
        #[serde(default)]
        pane: Option<PaneId>,
        #[serde(default)]
        after: u64,
    },
    /// Tells the chat of `session` what was typed. One at work holds it
    /// until its turn ends, and one not open in the window is opened first.
    Send { session: SessionKey, text: String },
    /// Answers what the agent of `session` asked under `ask`.
    Answer {
        session: SessionKey,
        ask: String,
        #[serde(flatten)]
        answer: Answer,
    },
    /// Stops the turn the agent of `session` is taking.
    Stop { session: SessionKey },
    /// Asks the agent of `session` to change one of the settings it told of.
    Set { session: SessionKey, setting: String, value: String },
    /// Starts a new session of `agent` in `folder` as a chat, told `prompt`
    /// where there is one,
    /// on `domain` or the one the window would take.
    Start {
        agent: Agent,
        folder: String,
        prompt: String,
        #[serde(default)]
        domain: Option<DomainId>,
    },
}

/// What a request is answered with.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Reply {
    /// The token a newly paired phone passes by from now on.
    Paired {
        token: String,
    },
    Sessions {
        domains: Vec<DomainView>,
        /// How the domains nest, each link as `[parent, child]`.
        links: Vec<(DomainId, DomainId)>,
        sessions: Vec<SessionView>,
        /// Keys given to new sessions before their agent chose an ID, each
        /// as `[given, chosen]`.
        replaced: Vec<(SessionKey, SessionKey)>,
    },
    Board {
        board: Vec<Standing>,
    },
    Watch(Watched),
    /// What the window's page answered a call with.
    Done(Value),
}

/// How a session open in the window stands, as its marks there tell.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Standing {
    #[serde(flatten)]
    pub session: SessionKey,
    pub title: String,
    pub folder: Option<String>,
    /// The host it runs on, over SSH.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    pub mood: Mood,
    /// What it waits for, while it waits for the person.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub waits: String,
    /// Whether it runs as a chat, which takes what a phone tells it.
    pub chat: bool,
}

/// What the dot beside a session says.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mood {
    /// At work.
    Active,
    /// Waiting for the person.
    Blocked,
    /// Finished out of the person's sight.
    Ready,
    Quiet,
    Ended,
}

/// What a phone that watches a session is told.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Watched {
    /// The pane that runs the session as a chat. With none, nothing comes
    /// until one does, and the record tells what there is.
    pub pane: Option<PaneId>,
    #[serde(flatten)]
    pub heard: Heard,
}
