//! `page`: a page served on this Mac as a browser draws it, taken in a
//! headless Chrome of its own, so no window opens and nothing takes focus.

use std::{
    env,
    net::{TcpStream, ToSocketAddrs},
    path::PathBuf,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use anyhow::{Context, Result, bail};
use serde_json::{Value, json};

use crate::tools::Page;

/// The size of the window the page is drawn in, in points.
const SIZE: (u32, u32) = (1280, 800);
/// How long a page may run its scripts before it is taken, in milliseconds.
const SETTLE: u32 = 3000;
/// The longest Chrome may take, in all.
const LONGEST: Duration = Duration::from_secs(40);
/// The most of a page's text given, in characters.
const MOST: usize = 20_000;

/// The page at `page.url`: a screenshot saved to a file, or its text.
pub fn look(page: &Page) -> Result<Value> {
    let url = local(&page.url)?;
    let chrome = chrome()?;
    let profile = tempfile::tempdir()?;
    let mut command = Command::new(chrome);
    command.args([
        "--headless=new",
        "--hide-scrollbars",
        "--no-first-run",
        "--no-default-browser-check",
        "--mute-audio",
        &format!("--user-data-dir={}", profile.path().display()),
        &format!("--window-size={},{}", SIZE.0, SIZE.1),
        &format!("--virtual-time-budget={SETTLE}"),
    ]);
    // A page that follows the system's colours is drawn as it shows there.
    if page.dark {
        command.arg("--force-dark-mode");
    }
    if page.text {
        let html = run(command.args(["--dump-dom", &url]))?;
        let (text, cut) = text_of(&html);
        let more = if cut { "\n…" } else { "" };
        return Ok(json!({ "text": format!("{url}\n\n{text}{more}"), "url": url }));
    }
    let shot = shots()?.join(format!("page-{}.png", stamp()));
    run(command.arg(format!("--screenshot={}", shot.display())).arg(&url))?;
    if !shot.exists() {
        bail!("Chrome drew no screenshot of {url}");
    }
    let drawn = if page.dark { ", drawn dark" } else { "" };
    let text =
        format!("A screenshot of {url}, {}×{}{drawn}, saved at {}", SIZE.0, SIZE.1, shot.display());
    Ok(json!({ "text": text, "url": url, "picture": shot }))
}

/// `typed` as a whole address, if it is a page on this Mac that something
/// serves.
fn local(typed: &str) -> Result<String> {
    let url = if typed.contains("://") { typed.to_owned() } else { format!("http://{typed}") };
    let rest = url.split_once("://").map_or("", |(_, rest)| rest);
    let place = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let (host, port) = match place.rsplit_once(':') {
        Some((host, port)) if !port.contains(']') => (host, port.parse::<u16>().ok()),
        _ => (place, None),
    };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let here = matches!(host, "localhost" | "127.0.0.1" | "::1") || host.ends_with(".localhost");
    if !here || !(url.starts_with("http://") || url.starts_with("https://")) {
        bail!("`page` takes pages served on this Mac only, as `localhost:3000`");
    }
    let port = port.unwrap_or(if url.starts_with("https://") { 443 } else { 80 });
    let found = (if host.ends_with(".localhost") { "localhost" } else { host }, port)
        .to_socket_addrs()
        .into_iter()
        .flatten()
        .any(|at| TcpStream::connect_timeout(&at, Duration::from_secs(2)).is_ok());
    if !found {
        bail!("Nothing serves port {port} here: start the server first, as with `preview start`");
    }
    Ok(url)
}

/// The Chrome to draw in: `$CHROME`, else one installed where it usually is.
fn chrome() -> Result<PathBuf> {
    let installed = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
    ];
    env::var_os("CHROME")
        .map(PathBuf::from)
        .into_iter()
        .chain(installed.iter().map(PathBuf::from))
        .find(|path| path.is_file())
        .context(
            "`page` needs Chrome, Chromium or Edge: install one, or set `CHROME` to its program",
        )
}

/// Runs Chrome, stopping it once it takes too long, and gives what it printed.
fn run(command: &mut Command) -> Result<String> {
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("Could not start Chrome")?;
    let out = child.stdout.take().context("Chrome gave no output")?;
    let reader = thread::spawn(move || std::io::read_to_string(out));
    let begun = Instant::now();
    while child.try_wait()?.is_none() {
        if begun.elapsed() > LONGEST {
            let _ = child.kill();
            let _ = child.wait();
            bail!("The page took longer than {} seconds to draw", LONGEST.as_secs());
        }
        thread::sleep(Duration::from_millis(100));
    }
    Ok(reader.join().map_err(|_| anyhow::anyhow!("Chrome's output was lost"))??)
}

/// Where screenshots are kept: a folder of ADE's own under the system's
/// temporary one, which it empties of what it kept over a day.
fn shots() -> Result<PathBuf> {
    let folder = env::temp_dir().join("noema-ade-pages");
    std::fs::create_dir_all(&folder)?;
    let day = Duration::from_hours(24);
    for entry in std::fs::read_dir(&folder)?.flatten() {
        let old = entry
            .metadata()
            .and_then(|meta| meta.modified())
            .is_ok_and(|made| SystemTime::now().duration_since(made).is_ok_and(|age| age > day));
        if old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(folder)
}

fn stamp() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_millis())
}

/// What a page's HTML reads as: its words, a line for each block, without
/// its head, scripts, styles and drawings; and whether it was cut.
fn text_of(html: &str) -> (String, bool) {
    const HIDDEN: [&str; 5] = ["head", "script", "style", "noscript", "svg"];
    const BLOCKS: [&str; 16] = [
        "p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article",
        "header", "footer", "pre",
    ];
    let mut text = String::new();
    let mut rest = html;
    while let Some(open) = rest.find('<') {
        text.push_str(&rest[..open]);
        rest = &rest[open + 1..];
        let close = rest.find('>').unwrap_or(rest.len());
        let tag = &rest[..close];
        rest = rest.get(close + 1..).unwrap_or_default();
        let name: String = tag
            .trim_start_matches('/')
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        if !tag.starts_with('/') && HIDDEN.contains(&name.as_str()) {
            rest = &rest[closing(rest, &name)..];
        } else if BLOCKS.contains(&name.as_str()) {
            text.push('\n');
        }
    }
    text.push_str(rest);
    let text = [
        ("&nbsp;", " "),
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&#39;", "'"),
        ("&amp;", "&"),
    ]
    .iter()
    .fold(text, |text, (entity, plain)| text.replace(entity, plain));
    let lines: Vec<_> = text
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect();
    let text = lines.join("\n");
    let cut = text.chars().count() > MOST;
    (if cut { text.chars().take(MOST).collect() } else { text }, cut)
}

/// Where the tag `name` closes in `html`, in any case, or its end.
fn closing(html: &str, name: &str) -> usize {
    html.match_indices("</")
        .map(|(at, _)| at)
        .find(|at| {
            html.get(at + 2..at + 2 + name.len()).is_some_and(|tag| tag.eq_ignore_ascii_case(name))
        })
        .unwrap_or(html.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_reads_as_its_words_a_line_for_each_block() {
        let html = "<html><head><title>T</title><style>p{}</style></head><body><h1>Sign in</h1><script>let a = '<p>';</SCRIPT><p>Name &amp; <b>password</b></p><div>Forgot?</div></body></html>";
        assert_eq!(text_of(html), ("Sign in\nName & password\nForgot?".to_owned(), false));
    }

    #[test]
    fn only_a_page_on_this_mac_is_taken() {
        for far in [
            "example.com",
            "https://example.com/x",
            "file:///etc/passwd",
            "localhost.example.com:80",
        ] {
            assert!(
                local(far).is_err_and(|error| error.to_string().contains("this Mac only")),
                "{far}"
            );
        }
        assert!(
            local("localhost:1")
                .is_err_and(|error| error.to_string().contains("Nothing serves port 1"))
        );
    }
}
