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
    let server = Arc::new(Server { ade, ui: ui.into(), port, suite: testing::suite() });
    for stream in listener.incoming() {
        let server = Arc::clone(&server);
        // A read waits for a pane's output, so each connection gets a thread.
        thread::spawn(move || {
            if let Err(error) = stream.map_err(Into::into).and_then(|stream| server.serve(stream)) {
                eprintln!("{error:#}");
            }
        });
    }
    Ok(())
}

struct Server {
    ade: Arc<Ade>,
    ui: PathBuf,
    port: u16,
    /// The suite of tests the page runs, if it runs one.
    suite: Option<String>,
}

/// The parts of a request this server reads.
struct Request {
    method: String,
    path: String,
    host: String,
    /// The part of a file asked for, if not the whole.
    range: Option<String>,
    is_json: bool,
    body: Vec<u8>,
}

struct Response {
    status: &'static str,
    headers: Vec<(&'static str, String)>,
    body: Vec<u8>,
}

impl Response {
    fn new(status: &'static str, kind: &str, body: Vec<u8>) -> Self {
        Self { status, headers: vec![("Content-Type", kind.to_owned())], body }
    }

    fn text(status: &'static str) -> Self {
        Self::new(status, "text/plain", status.into())
    }
}

impl Server {
    fn serve(&self, mut stream: TcpStream) -> Result<()> {
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;
        let response = self.answer(&read(&stream)?);
        let mut head = format!(
            "HTTP/1.1 {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
            response.status,
            response.body.len()
        );
        for (name, value) in &response.headers {
            let _ = write!(head, "{name}: {value}\r\n");
        }
        write!(stream, "{head}\r\n")?;
        stream.write_all(&response.body)?;
        Ok(())
    }

    fn answer(&self, request: &Request) -> Response {
        let own = [format!("127.0.0.1:{}", self.port), format!("localhost:{}", self.port)];
        if !own.contains(&request.host) {
            return Response::text("403 Forbidden");
        }
        match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/test") if self.suite.is_some() && request.is_json => tested(&request.body),
            ("POST", route) if request.is_json => match self.call(route, &request.body) {
                Ok(Some(body)) => Response::new("200 OK", "application/json", body),
                Ok(None) => Response::text("400 Bad Request"),
                Err(error) => {
                    let body = json!({ "error": format!("{error:#}") }).to_string().into();
                    Response::new("400 Bad Request", "application/json", body)
                }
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
            "/skills" => serde_json::to_vec(&noema_ade_core::skills::answer(parse(body)?)?),
            "/servers" => serde_json::to_vec(&noema_ade_core::mcp::answer(parse(body)?)?),
            "/schedule" => serde_json::to_vec(&Preview::of(&parse::<String>(body)?)?),
            _ => return Ok(None),
        };
        Ok(Some(answer?))
    }

    fn file(&self, path: &str) -> Response {
        let name = if path == "/" { "index.html" } else { path.trim_start_matches('/') };
        let kind = match Path::new(name).extension().and_then(|extension| extension.to_str()) {
            Some("html") => "text/html; charset=utf-8",
            Some("css") => "text/css",
            Some("js" | "mjs") => "text/javascript",
            Some("svg") => "image/svg+xml",
            Some("json") => "application/json",
            Some("wasm") => "application/wasm",
            _ => "application/octet-stream",
        };
        match fs::read(self.ui.join(name)) {
            // The page runs its suite once it has loaded, as the desktop
            // window has it do.
            Ok(html) if let (Some(suite), "index.html") = (&self.suite, name) => {
                Response::new("200 OK", kind, testing::page(&html, suite))
            }
            Ok(body) => Response::new("200 OK", kind, body),
            Err(_) => Response::text("404 Not Found"),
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
fn parse<T: DeserializeOwned>(body: &[u8]) -> Result<T> {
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

fn read(stream: &TcpStream) -> Result<Request> {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut words = line.split_whitespace().map(String::from);
    let (method, target) = (words.next().unwrap_or_default(), words.next().unwrap_or_default());
    let path = target.split('?').next().unwrap_or_default().to_owned();

    let (mut host, mut range, mut is_json, mut length) = (String::new(), None, false, 0);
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
            _ => {}
        }
    }
    ensure!(length <= BODY_LIMIT, "The request is too large");
    let mut body = vec![0; length];
    reader.read_exact(&mut body)?;
    Ok(Request { method, path, host, range, is_json, body })
}
