//! Keeping this machine awake while it serves someone who is not at it.

use std::process::{Child, Command, Stdio};

use crate::agent::program;

/// Names the program that keeps the machine awake, in tests.
const CAFFEINATE: &str = "NOEMA_ADE_CAFFEINATE";

/// Held, it keeps a Mac on power from sleeping when left idle, its screen
/// locked or off. On battery the Mac sleeps as it is set to. Dropped, it
/// sleeps as before.
///
/// macOS's own `caffeinate` holds the assertion and is told to end with this
/// process, so nothing keeps the Mac awake once ADE is gone, however it went.
pub struct Awake(Option<Child>);

impl Awake {
    #[must_use]
    pub fn hold() -> Self {
        if !cfg!(target_os = "macos") {
            return Self(None);
        }
        let ours = std::process::id().to_string();
        let held = Command::new(program(CAFFEINATE, "/usr/bin/caffeinate"))
            .args(["-s", "-w", &ours])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        Self(held.ok())
    }
}

impl Drop for Awake {
    fn drop(&mut self) {
        if let Some(mut held) = self.0.take() {
            let _ = held.kill();
            let _ = held.wait();
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::{
        thread,
        time::{Duration, Instant},
    };

    use anyhow::{Context, Result, ensure};

    use super::*;

    /// Whether the system counts `holder` among what prevents its sleep.
    fn prevents(holder: u32) -> Result<bool> {
        let told = Command::new("/usr/bin/pmset").args(["-g", "assertions"]).output()?;
        let told = String::from_utf8_lossy(&told.stdout).into_owned();
        let named = format!("pid {holder}(caffeinate)");
        Ok(told.lines().any(|line| line.contains(&named) && line.contains("PreventSystemSleep")))
    }

    #[test]
    fn the_system_is_kept_from_sleep_while_it_is_held_and_no_longer() -> Result<()> {
        let awake = Awake::hold();
        let holder = awake.0.as_ref().map(Child::id).context("caffeinate did not start")?;
        let started = Instant::now();
        while !prevents(holder)? {
            ensure!(started.elapsed() < Duration::from_secs(5), "nothing prevented sleep");
            thread::sleep(Duration::from_millis(100));
        }
        drop(awake);
        ensure!(!prevents(holder)?, "sleep was prevented after it was let go");
        Ok(())
    }
}
