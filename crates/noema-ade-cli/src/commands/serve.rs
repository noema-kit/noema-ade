//! The map served to a browser on this machine.
//!
//! A pane can type into an agent, so requests are held to two rules. The page
//! must be this server's own, which a page reached under another name is not.
//! And a request must be JSON, which a page from another site cannot send here
//! without asking first, and this server never grants that. A file the page
//! loads by itself, as a picture is, comes only under the address the core
//! gave for it.
//!
//! `scripts/test.mjs` serves the page this way to a headless browser, with
//! `NOEMA_ADE_TEST` naming a suite of tests: the page then runs it and tells
//! of each case as it ends, which the server prints, and the server exits
//! once the suite has ended.

use std::{
    fmt::Write as _,
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    process,
    sync::Arc,
    thread,
    time::Duration,
};

use anyhow::{Context, Result, ensure};
use noema_ade_core::{Ade, files, routine::Preview};
use serde::de::DeserializeOwned;
use serde_json::json;

use crate::testing;

/// The largest request body read. Requests are small; a file saved from the
/// side panel, up to the 4 MiB it opens, written as JSON, is the most.
const BODY_LIMIT: usize = 10 << 20;
/// How long a request may take to come, before whoever sends it is let go.
pub(crate) const READ_WITHIN: Duration = Duration::from_secs(2);

/// Where a server finds the interface's files.
#[derive(Clone)]
pub enum Files {
    /// A folder, as `scripts/ui.sh` builds it.
    Folder(PathBuf),
    /// Whatever carries them, as the window's own program does.
    Carried(Arc<Carrier>),
}

/// What gives a file of the interface by its name, where there is one.
pub type Carrier = dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync;

impl Files {
    /// The file called `name`, as `assets/main.js`, if there is one.
    pub(crate) fn read(&self, name: &str) -> Option<Vec<u8>> {
        match self {
            Self::Folder(folder) => fs::read(folder.join(name)).ok(),
            Self::Carried(carried) => carried(name),
        }
    }
}

/// Serves the interface in `ui` and answers its requests until stopped, and
/// runs the routines meanwhile. Port 0 takes any free port.
pub fn run(ade: Arc<Ade>, ui: &Path, port: u16) -> Result<()> {
    ensure!(
        ui.join("index.html").is_file(),
        "No interface in {}: build it with scripts/ui.sh",
        ui.display()
    );
    let listener =
        TcpListener::bind(("127.0.0.1", port)).with_context(|| format!("Listen on port {port}"))?;
    let port = listener.local_addr()?.port();
    println!("Serving the map at http://127.0.0.1:{port}");
    ade.schedule();
    if let Err(error) = ade.listen() {
        eprintln!("{error:#}");
    }
    let files = Files::Folder(ui.into());
    let server = Arc::new(Server { ade, files, port, suite: testing::suite() });
    for stream in listener.incoming() {
        let server = Arc::clone(&server);
        // A read waits for a pane's output, so each connection gets a thread.
        thread::spawn(move || {
            if let Err(error) = stream.map_err(Into::into).and_then(|stream| server.serve(&stream))
            {
                eprintln!("{error:#}");
            }
        });
    }
    Ok(())
}

struct Server {
    ade: Arc<Ade>,
    files: Files,
    port: u16,
    /// The suite of tests the page runs, if it runs one.
    suite: Option<String>,
}

/// The parts of a request a server reads.
pub(crate) struct Request {
    pub(crate) method: String,
    pub(crate) path: String,
    pub(crate) host: String,
    /// The part of a file asked for, if not the whole.
    pub(crate) range: Option<String>,
    pub(crate) is_json: bool,
    /// What the request shows to pass, after `Bearer`, where it shows any.
    pub(crate) token: Option<String>,
    /// How long it says its body is, in bytes.
    pub(crate) length: usize,
    pub(crate) body: Vec<u8>,
}

pub(crate) struct Response {
    pub(crate) status: &'static str,
    pub(crate) headers: Vec<(&'static str, String)>,
    pub(crate) body: Vec<u8>,
}

impl Response {
    pub(crate) fn new(status: &'static str, kind: &str, body: Vec<u8>) -> Self {
        Self { status, headers: vec![("Content-Type", kind.to_owned())], body }
    }

    pub(crate) fn text(status: &'static str) -> Self {
        Self::new(status, "text/plain", status.into())
    }

    /// What a route answered, as JSON: its answer, or why it could not, in
    /// the core's words.
    pub(crate) fn told(answer: Result<Vec<u8>>) -> Self {
        match answer {
            Ok(body) => Self::new("200 OK", "application/json", body),
            Err(error) => {
                let body = json!({ "error": format!("{error:#}") }).to_string().into();
                Self::new("400 Bad Request", "application/json", body)
            }
        }
    }

    /// Writes it to whoever asked, and ends the connection.
    pub(crate) fn send(&self, mut stream: &TcpStream) -> Result<()> {
        let mut head = format!(
            "HTTP/1.1 {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
            self.status,
            self.body.len()
        );
        for (name, value) in &self.headers {
            let _ = write!(head, "{name}: {value}\r\n");
        }
        write!(stream, "{head}\r\n")?;
        stream.write_all(&self.body)?;
        Ok(())
    }
}

/// The kind of file `name` is, as a browser is told it.
pub(crate) fn kind_of(name: &str) -> &'static str {
    match Path::new(name).extension().and_then(|extension| extension.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css",
        Some("js" | "mjs") => "text/javascript",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json",
        Some("wasm") => "application/wasm",
        _ => "application/octet-stream",
    }
}

impl Server {
    fn serve(&self, stream: &TcpStream) -> Result<()> {
        stream.set_read_timeout(Some(READ_WITHIN))?;
        let mut reader = BufReader::new(stream);
        let mut request = read_head(&mut reader)?;
        ensure!(request.length <= BODY_LIMIT, "The request is too large");
        read_body(&mut reader, &mut request)?;
        self.answer(&request).send(stream)
    }

    fn answer(&self, request: &Request) -> Response {
        let own = [format!("127.0.0.1:{}", self.port), format!("localhost:{}", self.port)];
        if !own.contains(&request.host) {
            return Response::text("403 Forbidden");
        }
        match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/test") if self.suite.is_some() && request.is_json => tested(&request.body),
            ("POST", route) if request.is_json => match self.call(route, &request.body).transpose()
            {
                Some(answer) => Response::told(answer),
                None => Response::text("400 Bad Request"),
            },
            ("GET", path) if let Some(address) = path.strip_prefix("/file/") => {
                shown(address, request.range.as_deref())
            }
            ("GET", path) if !path.contains("..") => self.file(path),
            _ => Response::text("400 Bad Request"),
        }
    }

    /// The answer to a request on `route`, or `None` for a route there is not.
    fn call(&self, route: &str, body: &[u8]) -> Result<Option<Vec<u8>>> {
        let ade = &self.ade;
        let answer = match route {
            "/map" => serde_json::to_vec(&ade.map(parse(body)?)?),
            "/pane" => serde_json::to_vec(&ade.pane(parse(body)?)?),
            "/chat" => serde_json::to_vec(&ade.chat(parse(body)?)?),
            "/control" => serde_json::to_vec(&ade.control(parse(body)?)),
            "/usage" => serde_json::to_vec(&ade.usage()?),
            "/limits" => serde_json::to_vec(&ade.limits(parse(body)?)?),
            "/search" => serde_json::to_vec(&ade.search(&parse(body)?)?),
            "/monitor" => serde_json::to_vec(&ade.monitor(&parse(body)?)?),
            "/files" => serde_json::to_vec(&ade.files(parse(body)?)?),
            "/fonts" => serde_json::to_vec(noema_ade_core::system::fonts::installed()),
            "/hosts" => serde_json::to_vec(&ade.hosts(parse(body)?)?),
            "/phone" => serde_json::to_vec(&ade.phone(parse(body)?)?),
            "/door" => serde_json::to_vec(&ade.door(parse(body)?)?),
            "/schedule" => serde_json::to_vec(&Preview::of(&parse::<String>(body)?)?),
            _ => return Ok(None),
        };
        Ok(Some(answer?))
    }

    fn file(&self, path: &str) -> Response {
        let name = if path == "/" { "index.html" } else { path.trim_start_matches('/') };
        let kind = kind_of(name);
        match self.files.read(name) {
            // The page runs its suite once it has loaded, as the desktop
            // window has it do.
            Some(html) if let (Some(suite), "index.html") = (&self.suite, name) => {
                Response::new("200 OK", kind, testing::page(&html, suite))
            }
            Some(body) => Response::new("200 OK", kind, body),
            None => Response::text("404 Not Found"),
        }
    }
}

/// A file a person opened, or the `range` of it a player asks for.
fn shown(address: &str, range: Option<&str>) -> Response {
    let files::Answer { status, headers, body } = files::answer(address, range);
    let status = match status {
        200 => "200 OK",
        206 => "206 Partial Content",
        413 => "413 Content Too Large",
        416 => "416 Range Not Satisfiable",
        _ => return Response::text("404 Not Found"),
    };
    Response { status, headers, body }
}

/// A request's body, as the route takes it.
pub(crate) fn parse<T: DeserializeOwned>(body: &[u8]) -> Result<T> {
    serde_json::from_slice(body).context("Invalid request")
}

/// Prints what the page under test reports, and exits once its suite has
/// ended, failing if a case failed.
fn tested(body: &[u8]) -> Response {
    let Ok(event) = serde_json::from_slice(body) else {
        return Response::text("400 Bad Request");
    };
    if let Some(failed) = testing::report(&event) {
        process::exit(i32::from(failed));
    }
    Response::text("200 OK")
}

/// Reads a request as far as its body, which `read_body` then reads: who may
/// send how much is the server's to say once it knows who asks.
pub(crate) fn read_head(reader: &mut BufReader<&TcpStream>) -> Result<Request> {
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut words = line.split_whitespace().map(String::from);
    let (method, target) = (words.next().unwrap_or_default(), words.next().unwrap_or_default());
    let path = target.split('?').next().unwrap_or_default().to_owned();

    let (mut host, mut range, mut is_json, mut length) = (String::new(), None, false, 0);
    let mut token = None;
    loop {
        line.clear();
        reader.read_line(&mut line)?;
        let Some((name, value)) = line.trim_end().split_once(':') else {
            break;
        };
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "host" => value.clone_into(&mut host),
            "range" => range = Some(value.to_owned()),
            "content-type" => is_json = value.starts_with("application/json"),
            "content-length" => length = value.parse()?,
            "authorization" => {
                token = value.strip_prefix("Bearer ").map(|token| token.trim().to_owned());
            }
            _ => {}
        }
    }
    Ok(Request { method, path, host, range, is_json, token, length, body: Vec::new() })
}

/// Reads the body a request said it has.
pub(crate) fn read_body(reader: &mut BufReader<&TcpStream>, request: &mut Request) -> Result<()> {
    request.body = vec![0; request.length];
    reader.read_exact(&mut request.body)?;
    Ok(())
}
