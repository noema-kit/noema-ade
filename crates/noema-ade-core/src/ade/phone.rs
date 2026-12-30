//! Answering a phone. What reads is answered here, from the map and a
//! chat's feed; what acts is handed to the window's page, whose chats stay
//! the only ones that speak to an agent.

use std::time::Duration;

use anyhow::{Context, Result, bail};

use super::{Ade, READ_WAIT};
use crate::{
    Snapshot,
    chat::Event,
    control::{Answer, Call},
    model::SessionKey,
    pane::PaneId,
    phone::{Reply, Request, Watched},
};

/// How lately the window's page must have told how its sessions stand for
/// that to be given to a phone. The page tells every few seconds.
const TOLD_WITHIN: Duration = Duration::from_secs(15);

impl Ade {
    /// Answers a phone's request.
    pub fn phone(&self, request: Request) -> Result<Reply> {
        Ok(match request {
            Request::Pair { code, name, was, from } => {
                Reply::Paired { token: self.pair(&code, &name, was.as_deref(), from)? }
            }
            Request::Sessions => {
                let snapshot = self.map.lock().snapshot()?;
                let Snapshot { domains, links, sessions, replaced, .. } = snapshot;
                Reply::Sessions { domains, links, sessions, replaced }
            }
            Request::Board => {
                // A window that stopped telling how its sessions stand is away, or does not run.
                let told = self.standing.lock().clone();
                let board =
                    told.filter(|(when, _)| when.elapsed() < TOLD_WITHIN).map(|told| told.1);
                Reply::Board {
                    board: board.context("Noema ADE's window on the Mac is not answering")?,
                }
            }
            Request::Watch { session, pane, after } => {
                Reply::Watch(self.watched(&session, pane, after))
            }
            // What acts is the window's to do: its page takes the request as it came.
            act => {
                let mut asked = serde_json::to_value(act)?;
                let tool = asked["command"].as_str().unwrap_or_default().to_owned();
                let call = Call { pane: None, tool, args: asked["args"].take(), phone: true };
                match self.relay(call) {
                    Answer::Ok(answer) => Reply::Done(answer),
                    Answer::Error(why) => bail!(why),
                }
            }
        })
    }

    /// What the chat that runs `session` told after the event numbered
    /// `after`, once there is some or a while has passed. A reader that
    /// followed another pane is told from the start, and that it missed
    /// what came between.
    fn watched(&self, session: &SessionKey, followed: Option<PaneId>, after: u64) -> Watched {
        let running = self.running.lock().iter().find(|(_, key)| *key == session).map(|run| *run.0);
        let feed = running.and_then(|pane| self.feeds.lock().get(&pane).cloned());
        let (Some(pane), Some(feed)) = (running, feed) else { return Watched::default() };
        let moved = followed != Some(pane);
        let mut heard = feed.after(if moved { 0 } else { after }, READ_WAIT);
        heard.missed |= moved && followed.is_some();
        Watched { pane: Some(pane), heard }
    }

    /// Keeps what the chat `pane` runs told, for the readers besides the
    /// window's page.
    pub(super) fn feed(&self, pane: PaneId, events: &[Event]) {
        if let Some(feed) = self.feeds.lock().get(&pane) {
            feed.push(events);
        }
    }

    /// Lets go of the feed of a chat that ended, and of whoever waits on it.
    pub(super) fn unfeed(&self, pane: PaneId) {
        if let Some(feed) = self.feeds.lock().remove(&pane) {
            feed.end();
        }
    }
}
