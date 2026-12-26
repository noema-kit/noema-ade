//! What a page under test needs of the program that shows it, the local
//! server or the desktop window: the script that starts its suite, and where
//! to print what it reports. `scripts/test.mjs` names the suite in
//! `NOEMA_ADE_TEST`, beside a made-up world for everything ADE reads, and
//! reads what is printed here.

use std::env;

use serde_json::Value;

/// The suite the page is to run, if this run is a test.
#[must_use]
pub fn suite() -> Option<String> {
    env::var("NOEMA_ADE_TEST").ok()
}

/// The script that runs `suite` once the page has loaded.
#[must_use]
pub fn start(suite: &str) -> String {
    format!(
        "(async () => {{
            if (document.readyState !== 'complete') await new Promise((loaded) => addEventListener('load', loaded));
            (await adeTest()).run({});
        }})();",
        Value::from(suite)
    )
}

/// Prints what the page reported, on a line of its own. Once the suite has
/// ended, answers whether a case of it failed.
#[must_use]
pub fn report(event: &Value) -> Option<bool> {
    println!("{event}");
    event.get("done").map(|done| done["failed"] == true)
}
