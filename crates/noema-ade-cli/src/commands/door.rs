//! The door paired phones come in by, as a server of its own: the phone's
//! page, and the two routes a phone is given.
//!
//! It stands where the person chose, which may be an address every device on
//! a network can reach, so it trusts nothing but a paired phone's token:
//!
//! - It answers only under the name the person gave it, which a page reached
//!   under another name is not.
//! - Every request but the one that pairs must show a paired phone's token,
//!   and a stranger's body is read only as far as a pairing takes.
//! - It gives the phone's page and what that page loads, and no other file.
//! - It serves a handful of connections at once, so a crowd at the door takes
//!   nothing from the window.
//!
//! What a phone asks is answered by [`Ade::phone`] and, for a session's
//! record, [`Ade::chat`], which only reads.

use std::{
    io::BufReader,
    net::{IpAddr, SocketAddr, TcpListener, TcpStream},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    thread,
};

use anyhow::{Context, Result};
use noema_ade_core::{Ade, chat, door::Wanted, phone};

use super::serve::{Files, READ_WITHIN, Request, Response, kind_of, parse, read_body, read_head};

/// The largest body read from a paired phone: what is typed, with room.
const BODY_MOST: usize = 1 << 20;
/// The largest body read from anyone else: a pairing, and no more.
const PAIRING_MOST: usize = 4 << 10;
/// How many connections are served at once. A phone holds one open while it
/// follows a chat, and makes others as it asks.
const AT_ONCE: usize = 16;

/// What the door asks of ADE.
pub trait Keeps: Send + Sync + 'static {
    /// Whether `token` is a paired phone's.
    fn admits(&self, token: &str) -> bool;
    fn phone(&self, request: phone::Request) -> Result<phone::Reply>;
    fn chat(&self, request: chat::Request) -> Result<chat::Reply>;
}

impl Keeps for Ade {
    fn admits(&self, token: &str) -> bool {
        Ade::admits(self, token)
    }

    fn phone(&self, request: phone::Request) -> Result<phone::Reply> {
        Ade::phone(self, request)
    }

    fn chat(&self, request: chat::Request) -> Result<chat::Reply> {
        Ade::chat(self, request)
    }
}

/// The door, open. Dropped, it is shut, and listens no more by the time the
/// drop is over, so another may open in its place at once.
pub struct Door {
    at: SocketAddr,
    shut: Arc<AtomicBool>,
    /// What takes each phone that comes.
    taking: Option<thread::JoinHandle<()>>,
}

impl Door {
    /// Where it listens.
    #[must_use]
    pub fn at(&self) -> SocketAddr {
        self.at
    }
}

impl Drop for Door {
    fn drop(&mut self) {
        self.shut.store(true, Ordering::Relaxed);
        // Its wait for the next phone ends with one that says nothing.
        let _ = TcpStream::connect(self.at);
        if let Some(taking) = self.taking.take() {
            let _ = taking.join();
        }
    }
}

/// Opens the door where `wanted` says, giving paired phones the page in
/// `files` and what they ask of `keeps`. Port 0 takes any free port.
pub fn open(keeps: Arc<dyn Keeps>, files: Files, wanted: &Wanted) -> Result<Door> {
    let listener = TcpListener::bind((wanted.listen, wanted.port))
        .with_context(|| format!("Listen on {}:{}", wanted.listen, wanted.port))?;
    let at = listener.local_addr()?;
    // A port left to the system is known only now.
    let asked = format!(":{}", wanted.port);
    let own = wanted.hosts.iter().map(|host| match host.strip_suffix(&asked) {
        Some(name) if wanted.port == 0 => format!("{name}:{}", at.port()),
        _ => host.clone(),
    });
    let server = Arc::new(Server { keeps, files, own: own.collect() });
    let shut = Arc::new(AtomicBool::new(false));
    let (closed, busy) = (Arc::clone(&shut), Arc::new(AtomicUsize::new(0)));
    let taking = thread::spawn(move || {
        for stream in listener.incoming() {
            if closed.load(Ordering::Relaxed) {
                break;
            }
            let Ok(stream) = stream else { continue };
            let held = Held::new(&busy);
            if held.count > AT_ONCE {
                let _ = Response::text("503 Service Unavailable").send(&stream);
                continue;
            }
            let server = Arc::clone(&server);
            // A watch waits for what a chat's agent tells, so each connection gets a thread.
            thread::spawn(move || {
                let _held = held;
                let _ = server.serve(&stream);
            });
        }
    });
    Ok(Door { at, shut, taking: Some(taking) })
}

/// One connection's place among those served at once, given back when it ends.
struct Held {
    busy: Arc<AtomicUsize>,
    count: usize,
}

impl Held {
    fn new(busy: &Arc<AtomicUsize>) -> Self {
        Self { busy: Arc::clone(busy), count: busy.fetch_add(1, Ordering::Relaxed) + 1 }
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        self.busy.fetch_sub(1, Ordering::Relaxed);
    }
}

struct Server {
    keeps: Arc<dyn Keeps>,
    files: Files,
    /// The names it answers to, each with its port where it has one.
    own: Vec<String>,
}

impl Server {
    fn serve(&self, stream: &TcpStream) -> Result<()> {
        stream.set_read_timeout(Some(READ_WITHIN))?;
        let mut reader = BufReader::new(stream);
        let mut request = read_head(&mut reader)?;
        let paired = request.token.as_deref().is_some_and(|token| self.keeps.admits(token));
        let response = match self.passes(&request, paired) {
            Ok(most) if request.length <= most => {
                read_body(&mut reader, &mut request)?;
                self.answer(&request, paired, stream.peer_addr().ok().map(|peer| peer.ip()))
            }
            refused => {
                // A small body is taken off the line all the same, or the line would be cut
                // before the answer reached whoever sent it. A large one is left unread.
                if request.length <= PAIRING_MOST {
                    read_body(&mut reader, &mut request)?;
                }
                refused.err().unwrap_or_else(|| Response::text("413 Content Too Large"))
            }
        };
        response.send(stream)
    }

    /// How large a body is read from whoever sent `request`, a `paired` phone
    /// or not, or why nothing is.
    fn passes(&self, request: &Request, paired: bool) -> Result<usize, Response> {
        if !self.own.contains(&request.host) {
            return Err(Response::text("403 Forbidden"));
        }
        if request.method != "POST" {
            return Ok(0);
        }
        if !request.is_json {
            return Err(Response::text("400 Bad Request"));
        }
        match request.path.as_str() {
            "/phone" | "/chat" if paired => Ok(BODY_MOST),
            // One not paired may ask to be, and is told to where it asks anything else.
            "/phone" => Ok(PAIRING_MOST),
            "/chat" => Err(unpaired()),
            _ => Err(Response::text("404 Not Found")),
        }
    }

    /// Answers `request`, which came from the address `peer`.
    fn answer(&self, request: &Request, paired: bool, peer: Option<IpAddr>) -> Response {
        match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/phone") => match parse::<phone::Request>(&request.body) {
                Ok(mut asked) if paired || matches!(asked, phone::Request::Pair { .. }) => {
                    // Where a pairing comes from is the door's to say.
                    if let phone::Request::Pair { from, .. } = &mut asked {
                        *from = peer;
                    }
                    Response::told(
                        self.keeps.phone(asked).and_then(|reply| Ok(serde_json::to_vec(&reply)?)),
                    )
                }
                Ok(_) => unpaired(),
                Err(error) => Response::told(Err(error)),
            },
            ("POST", "/chat") => Response::told(
                parse(&request.body)
                    .and_then(|asked| self.keeps.chat(asked))
                    .and_then(|reply| Ok(serde_json::to_vec(&reply)?)),
            ),
            ("GET", path) => self.file(path),
            _ => Response::text("404 Not Found"),
        }
    }

    /// The phone's page, or a file it loads: its scripts and sheets, a
    /// theme's, and the icon. Nothing else of the interface is given.
    fn file(&self, path: &str) -> Response {
        let name = if path == "/" { "phone.html" } else { path.trim_start_matches('/') };
        let given = matches!(
            name,
            "phone.html" | "phone.css" | "style.css" | "boot.js" | "icon.svg" | "icon-dark.svg"
        ) || name.starts_with("assets/")
            || name.starts_with("themes/");
        match self.files.read(name).filter(|_| given && !name.contains("..")) {
            Some(body) => Response::new("200 OK", kind_of(name), body),
            None => Response::text("404 Not Found"),
        }
    }
}

/// What one who shows no paired phone's token is answered, which the phone's
/// page takes for word to pair.
fn unpaired() -> Response {
    Response::text("401 Unauthorized")
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        net::Ipv4Addr,
        time::{Duration, Instant},
    };

    use anyhow::{bail, ensure};

    use super::*;

    const TOKEN: &str = "a-paired-phone";

    /// An ADE that knows one phone, pairs any that shows the code `good` from where the door
    /// says it came, and counts what it was asked.
    #[derive(Default)]
    struct Fake {
        asked: AtomicUsize,
    }

    impl Keeps for Fake {
        fn admits(&self, token: &str) -> bool {
            token == TOKEN
        }

        fn phone(&self, request: phone::Request) -> Result<phone::Reply> {
            self.asked.fetch_add(1, Ordering::Relaxed);
            match request {
                phone::Request::Pair { code, from: Some(from), .. }
                    if code == "good" && from.is_loopback() =>
                {
                    Ok(phone::Reply::Paired { token: TOKEN.into() })
                }
                phone::Request::Pair { .. } => bail!("That code is no longer good"),
                _ => Ok(phone::Reply::Board { board: Vec::new() }),
            }
        }

        fn chat(&self, _: chat::Request) -> Result<chat::Reply> {
            self.asked.fetch_add(1, Ordering::Relaxed);
            Ok(chat::Reply::default())
        }
    }

    fn door() -> Result<(Door, Arc<Fake>)> {
        let fake = Arc::new(Fake::default());
        let files = Files::Carried(Arc::new(|name| match name {
            "phone.html" => Some(b"the phone's page".to_vec()),
            "index.html" => Some(b"the window's page".to_vec()),
            "assets/phone.js" => Some(b"its script".to_vec()),
            _ => None,
        }));
        let wanted = Wanted {
            listen: Ipv4Addr::LOCALHOST,
            port: 0,
            hosts: vec!["127.0.0.1:0".into(), "mac.example".into()],
        };
        Ok((open(Arc::clone(&fake) as Arc<dyn Keeps>, files, &wanted)?, fake))
    }

    /// Sends `head`, a request without its `Host`, under the door's own name, and answers the status and the body.
    fn ask(door: &Door, head: &str, body: &str) -> Result<(String, String)> {
        ask_as(door, &format!("127.0.0.1:{}", door.at().port()), head, body)
    }

    fn ask_as(door: &Door, host: &str, head: &str, body: &str) -> Result<(String, String)> {
        let mut stream = TcpStream::connect(door.at())?;
        stream.set_read_timeout(Some(Duration::from_secs(10)))?;
        write!(stream, "{head}\r\nHost: {host}\r\nContent-Length: {}\r\n\r\n{body}", body.len())?;
        let mut answer = String::new();
        stream.read_to_string(&mut answer)?;
        let (head, body) =
            answer.split_once("\r\n\r\n").context("an answer has a head and a body")?;
        let status =
            head.lines().next().and_then(|line| line.strip_prefix("HTTP/1.1 ")).unwrap_or_default();
        Ok((status.to_owned(), body.to_owned()))
    }

    fn post(route: &str, token: Option<&str>) -> String {
        let shown =
            token.map(|token| format!("\r\nAuthorization: Bearer {token}")).unwrap_or_default();
        format!("POST {route} HTTP/1.1\r\nContent-Type: application/json{shown}")
    }

    #[test]
    fn the_door_gives_the_phones_page_and_nothing_else_of_the_interface() -> Result<()> {
        let (door, _) = door()?;
        assert_eq!(ask(&door, "GET / HTTP/1.1", "")?, ("200 OK".into(), "the phone's page".into()));
        assert_eq!(ask(&door, "GET /assets/phone.js HTTP/1.1", "")?.1, "its script");
        // The window's own page is there to read, and is not given.
        assert_eq!(ask(&door, "GET /index.html HTTP/1.1", "")?.0, "404 Not Found");
        assert_eq!(ask(&door, "GET /assets/../index.html HTTP/1.1", "")?.0, "404 Not Found");
        Ok(())
    }

    #[test]
    fn it_answers_only_under_the_names_it_was_given() -> Result<()> {
        let (door, fake) = door()?;
        assert_eq!(ask_as(&door, "mac.example", "GET / HTTP/1.1", "")?.0, "200 OK");
        assert_eq!(ask_as(&door, "evil.example", "GET / HTTP/1.1", "")?.0, "403 Forbidden");
        let sessions = r#"{"command":"sessions"}"#;
        assert_eq!(
            ask_as(&door, "evil.example", &post("/phone", Some(TOKEN)), sessions)?.0,
            "403 Forbidden"
        );
        assert_eq!(fake.asked.load(Ordering::Relaxed), 0);
        Ok(())
    }

    #[test]
    fn a_phone_not_paired_may_only_pair_and_a_paired_one_asks_what_a_phone_may() -> Result<()> {
        let (door, fake) = door()?;
        let sessions = r#"{"command":"sessions"}"#;
        let read = r#"{"command":"read","args":{"session":{"agent":"claude","id":"a"}}}"#;
        // No token, and one that is no paired phone's.
        for token in [None, Some("a-stranger")] {
            assert_eq!(ask(&door, &post("/phone", token), sessions)?.0, "401 Unauthorized");
            assert_eq!(ask(&door, &post("/chat", token), read)?.0, "401 Unauthorized");
        }
        assert_eq!(fake.asked.load(Ordering::Relaxed), 0);

        // A code that is not good is refused in the core's words, and a good one answers the
        // token. Where it came from is what the door saw, not what the phone says.
        let pair = |code: &str| {
            format!(
                r#"{{"command":"pair","args":{{"code":"{code}","name":"Phone","from":"100.64.0.9"}}}}"#
            )
        };
        let refused = ask(&door, &post("/phone", None), &pair("stale"))?;
        assert_eq!(
            refused,
            ("400 Bad Request".into(), r#"{"error":"That code is no longer good"}"#.into())
        );
        assert_eq!(
            ask(&door, &post("/phone", None), &pair("good"))?,
            ("200 OK".into(), format!(r#"{{"token":"{TOKEN}"}}"#))
        );

        assert_eq!(
            ask(&door, &post("/phone", Some(TOKEN)), sessions)?,
            ("200 OK".into(), r#"{"board":[]}"#.into())
        );
        assert_eq!(ask(&door, &post("/chat", Some(TOKEN)), read)?.0, "200 OK");
        // The window's own routes are none of a phone's, paired or not.
        assert_eq!(ask(&door, &post("/pane", Some(TOKEN)), "{}")?.0, "404 Not Found");
        assert_eq!(
            ask(&door, &post("/map", Some(TOKEN)), r#"{"command":"snapshot"}"#)?.0,
            "404 Not Found"
        );
        // What is not JSON is no request of the page's.
        assert_eq!(
            ask(&door, "POST /phone HTTP/1.1\r\nContent-Type: text/plain", sessions)?.0,
            "400 Bad Request"
        );
        Ok(())
    }

    #[test]
    fn a_strangers_body_is_read_no_further_than_a_pairing_takes() -> Result<()> {
        let (door, _) = door()?;
        let large = "x".repeat(PAIRING_MOST + 1);
        // Refused on its head alone: the answer comes though the body was never sent.
        let mut stream = TcpStream::connect(door.at())?;
        stream.set_read_timeout(Some(Duration::from_secs(10)))?;
        let host = format!("127.0.0.1:{}", door.at().port());
        write!(
            stream,
            "{}\r\nHost: {host}\r\nContent-Length: {}\r\n\r\n",
            post("/phone", None),
            large.len()
        )?;
        let began = Instant::now();
        let mut answer = String::new();
        stream.read_to_string(&mut answer)?;
        ensure!(
            answer.starts_with("HTTP/1.1 413"),
            "a stranger's large body was answered {answer:?}"
        );
        ensure!(began.elapsed() < READ_WITHIN, "the door waited for a stranger's body");
        // A paired phone's is read.
        assert_eq!(
            ask(
                &door,
                &post("/phone", Some(TOKEN)),
                &format!(r#"{{"command":"sessions","pad":"{large}"}}"#)
            )?
            .0,
            "200 OK"
        );
        Ok(())
    }

    #[test]
    fn a_crowd_at_the_door_is_turned_away_and_a_door_shut_answers_no_more() -> Result<()> {
        let (door, _) = door()?;
        // Each says nothing, and so holds its place until it is let go.
        let crowd =
            (0..AT_ONCE).map(|_| TcpStream::connect(door.at())).collect::<Result<Vec<_>, _>>()?;
        thread::sleep(Duration::from_millis(200));
        // One more is told the door is full, or finds it shut in its face: its request is never read.
        let turned = ask(&door, "GET / HTTP/1.1", "");
        ensure!(
            !matches!(&turned, Ok((status, _)) if status == "200 OK"),
            "one more than the door serves at once was served"
        );
        drop(crowd);
        thread::sleep(Duration::from_millis(200));
        assert_eq!(ask(&door, "GET / HTTP/1.1", "")?.0, "200 OK");

        // Shut, it listens no more from that moment: another opens on its very port.
        let at = door.at();
        drop(door);
        ensure!(TcpStream::connect(at).is_err(), "a door that was shut still listened");
        let again = Wanted { listen: Ipv4Addr::LOCALHOST, port: at.port(), hosts: Vec::new() };
        open(Arc::new(Fake::default()), Files::Carried(Arc::new(|_| None)), &again)?;
        Ok(())
    }
}
