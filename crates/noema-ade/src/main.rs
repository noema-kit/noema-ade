//! `noema-ade`: the desktop window. Given a command, it is the command-line
//! tool instead, so one program serves both.
//!
//! The interface in `ui/` reaches the core through the commands below.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![expect(clippy::needless_pass_by_value, reason = "Tauri hands a command its arguments by value")]

use std::{
    env,
    path::{Path, PathBuf},
    sync::Arc,
};

use anyhow::Result;
use clap::Parser;
use noema_ade_cli::Cli;
use noema_ade_core::{
    Ade, Snapshot,
    chat::{Reply as ChatReply, Request as ChatRequest},
    control::{Request as ControlRequest, Waiting},
    files::{self, Reply as FilesReply, Request as FilesRequest, Target},
    host::{Reply as HostReply, Request as HostRequest},
    map::Request as MapRequest,
    pane::{Reply as PaneReply, Request as PaneRequest},
    routine::Preview,
    search::{Hit, Query},
    system::{
        fonts::{self, Font},
        monitor::{Request as MonitorRequest, Sample},
    },
    usage::{LimitsRequest, Plan, Report},
};
use parking_lot::Mutex;
#[cfg(target_os = "macos")]
use tauri::menu::{
    AboutMetadata, HELP_SUBMENU_ID, Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID,
};
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow, WindowEvent,
    webview::PageLoadEvent,
};
use tauri_plugin_dialog::{DialogExt, FilePath};

// Each command runs on a thread kept for work that waits: a map request may
// read every session from disk, a usage request every record of the agents, a
// limits request waits for the agents to answer, a first search reads what
// was said in every session, a monitor request measures
// for half a second, and a pane read waits up to twenty seconds for output.
// Run on the async runtime's few workers instead, a handful of open panes
// would leave every other request waiting in line.

#[tauri::command]
async fn map(ade: State<'_, Arc<Ade>>, request: MapRequest) -> Result<Snapshot, String> {
    waiting(&ade, move |ade| ade.map(request)).await
}

#[tauri::command]
async fn pane(ade: State<'_, Arc<Ade>>, request: PaneRequest) -> Result<PaneReply, String> {
    waiting(&ade, move |ade| ade.pane(request)).await
}

#[tauri::command]
async fn chat(ade: State<'_, Arc<Ade>>, request: ChatRequest) -> Result<ChatReply, String> {
    waiting(&ade, move |ade| ade.chat(request)).await
}

/// The calls other programs made of ADE, which the page answers.
#[tauri::command]
async fn control(
    ade: State<'_, Arc<Ade>>,
    request: ControlRequest,
) -> Result<Vec<Waiting>, String> {
    waiting(&ade, move |ade| Ok(ade.control(request))).await
}

#[tauri::command]
async fn usage(ade: State<'_, Arc<Ade>>) -> Result<Report, String> {
    waiting(&ade, Ade::usage).await
}

/// Each agent's plan limits, or one agent's. With `ask`, the agents are asked first.
#[tauri::command]
async fn limits(ade: State<'_, Arc<Ade>>, request: LimitsRequest) -> Result<Vec<Plan>, String> {
    waiting(&ade, move |ade| ade.limits(request)).await
}

/// The sessions in which the query's text was said.
#[tauri::command]
async fn search(ade: State<'_, Arc<Ade>>, request: Query) -> Result<Vec<Hit>, String> {
    waiting(&ade, move |ade| ade.search(&request)).await
}

/// Folders, files and a repository's changes, for the side panel. A folder
/// or a file to choose is asked for in the window's own panel, which opens on
/// it at once, where `osascript` would first start an app to show one.
#[tauri::command]
async fn files(
    window: WebviewWindow,
    ade: State<'_, Arc<Ade>>,
    request: FilesRequest,
) -> Result<FilesReply, String> {
    waiting(&ade, move |ade| match request {
        FilesRequest::Choose { folder, start } => {
            let chosen = files::choose(
                folder,
                &start,
                Some(&|folder, start| panel(&window, folder, start)),
            )?;
            Ok(FilesReply { chosen, ..FilesReply::default() })
        }
        request => ade.files(request),
    })
    .await
}

/// The window's panel, a sheet on it, for a folder or a file from `start`.
fn panel(window: &WebviewWindow, folder: bool, start: &Path) -> Result<Option<PathBuf>> {
    let dialog = window.dialog().file().set_directory(start).set_parent(window);
    let chosen = if folder { dialog.blocking_pick_folder() } else { dialog.blocking_pick_file() };
    Ok(chosen.map(FilePath::into_path).transpose()?)
}

/// Files and folders other programs asked the window to show, which the page
/// takes when it starts and whenever it hears of more.
#[derive(Default)]
struct Opened(Mutex<Vec<Target>>);

#[tauri::command]
fn opened(opened: State<'_, Opened>) -> Vec<Target> {
    std::mem::take(&mut *opened.0.lock())
}

/// The hosts reached over SSH: which are connected, and whether one answers.
#[tauri::command]
async fn hosts(ade: State<'_, Arc<Ade>>, request: HostRequest) -> Result<HostReply, String> {
    waiting(&ade, move |ade| ade.hosts(request)).await
}

/// What the machine is doing now.
#[tauri::command]
async fn monitor(ade: State<'_, Arc<Ade>>, request: MonitorRequest) -> Result<Sample, String> {
    waiting(&ade, move |ade| ade.monitor(&request)).await
}

/// Runs `work` on the runtime's threads for blocking work.
async fn waiting<T: Send + 'static>(
    ade: &Arc<Ade>,
    work: impl FnOnce(&Ade) -> Result<T> + Send + 'static,
) -> Result<T, String> {
    let ade = Arc::clone(ade);
    let done = tauri::async_runtime::spawn_blocking(move || work(&ade)).await;
    done.map_err(|error| error.to_string())?.map_err(|error| format!("{error:#}"))
}

/// A routine's schedule in a few words, and the next time it runs.
#[tauri::command(async)]
fn schedule(request: String) -> Result<Preview, String> {
    Preview::of(&request).map_err(|error| format!("{error:#}"))
}

/// The installed typefaces, for Settings.
#[tauri::command(async)]
fn fonts() -> &'static [Font] {
    fonts::installed()
}

/// Tells the person, under ADE's own name, that an agent waits or finished
/// while the window was away. Only macOS is told.
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) {
    // A self-test's agents are stand-ins, and nobody is to be told of them.
    if env::var_os("NOEMA_ADE_SELFTEST").is_some() {
        return;
    }
    #[cfg(target_os = "macos")]
    std::thread::spawn(move || {
        // Named once; later calls are refused, and change nothing.
        let _ = mac_notification_sys::set_application(&app.config().identifier);
        let _ = mac_notification_sys::Notification::new()
            .title(&title)
            .message(&body)
            .asynchronous(true)
            .send();
    });
    #[cfg(not(target_os = "macos"))]
    let _ = (app, title, body);
}

/// Ends a self-test: prints what the interface reported and exits.
#[tauri::command]
fn selftest_done(app: AppHandle, report: String, failed: bool) {
    println!("{report}");
    app.exit(i32::from(failed));
}

fn main() -> Result<()> {
    // ADE starts this program again to keep each pane.
    noema_ade_core::pane::keep_if_asked();
    // And `ssh` starts it to ask for a host's password.
    noema_ade_core::host::answer_if_asked();
    let cli = Cli::parse();
    if let Some(command) = cli.command {
        return noema_ade_cli::run(cli.store.as_deref(), command, cli.json);
    }

    let ade = Ade::open(cli.store.as_deref())?;
    ade.schedule();
    // Without calls the window still works, so a socket it cannot take is only told of.
    if let Err(error) = ade.listen() {
        eprintln!("{error:#}");
    }
    // `scripts/selftest.sh` sets this, along with fixtures for everything the
    // app reads.
    let selftest = env::var("NOEMA_ADE_SELFTEST").ok();
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        if event.id() == "hide" {
            let _ = app.hide();
        }
    });
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(ade)
        .manage(Opened::default())
        .on_page_load(move |webview, payload| {
            if payload.event() == PageLoadEvent::Finished {
                tell_full_screen(webview.app_handle(), webview.label());
            }
            if let (Some(mode), PageLoadEvent::Finished) = (&selftest, payload.event()) {
                let start = match mode.as_str() {
                    "perf" => "perf()",
                    "hold" => "run(true)",
                    _ => "run(false)",
                };
                // The window says a page has finished before the page's own
                // script has run, so the self-test waits for the page to
                // load. One that cannot start says why, and does not leave
                // the window waiting.
                let script = format!(
                    "(async () => {{
                        if (document.readyState !== 'complete') await new Promise((loaded) => addEventListener('load', loaded));
                        return (await adeTest()).{start};
                    }})().catch((error) => window.__TAURI__.core.invoke('selftest_done',
                        {{ report: `The self-test did not start: ${{error}}`, failed: true }}))"
                );
                let _ = webview.eval(script);
            }
        })
        .invoke_handler(tauri::generate_handler![
            map,
            pane,
            chat,
            control,
            usage,
            limits,
            search,
            monitor,
            hosts,
            files,
            opened,
            fonts,
            schedule,
            notify,
            selftest_done
        ])
        .build(tauri::generate_context!())?;
    app.run(|app, event| match event {
        // The Finder's Open With hands the window `file://` addresses, and
        // `noema-ade open` and links elsewhere hand it ADE's own.
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            let targets = urls.iter().filter_map(|url| Target::from_address(url.as_str()));
            app.state::<Opened>().0.lock().extend(targets);
            let _ = app.emit("opened", ());
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }
        RunEvent::WindowEvent { label, event: WindowEvent::Resized(_), .. } => {
            tell_full_screen(app, &label);
        }
        _ => {}
    });
    Ok(())
}

/// The menu bar on macOS: Tauri's own, less Close Window. Its ⌘W would close
/// the only window, and with it every session, so the page takes ⌘W to close
/// a pane instead; the window's own button still closes the window.
#[cfg(target_os = "macos")]
fn menu<R: tauri::Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        ..AboutMetadata::default()
    };
    let line = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                info.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app, None, Some(about))?,
                    &line()?,
                    &PredefinedMenuItem::services(app, None)?,
                    &line()?,
                    // Hide without its ⌘H, which shows and hides the session list.
                    &MenuItem::with_id(
                        app,
                        "hide",
                        format!("Hide {}", info.name),
                        true,
                        None::<&str>,
                    )?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &line()?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &line()?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "View",
                true,
                &[&PredefinedMenuItem::fullscreen(app, None)?],
            )?,
            &Submenu::with_id_and_items(
                app,
                WINDOW_SUBMENU_ID,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::maximize(app, None)?,
                ],
            )?,
            &Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[])?,
        ],
    )
}

/// Tells the page whether its window fills the screen. Full screen hides the
/// window's buttons, so the page takes back the room it keeps for them.
fn tell_full_screen(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.emit("fullscreen", window.is_fullscreen().unwrap_or(false));
    }
}
