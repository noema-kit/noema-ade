//! The Agent Client Protocol, which Antigravity speaks as a chat. `chat`
//! speaks it.

mod chat;

pub(crate) use self::chat::Live;
