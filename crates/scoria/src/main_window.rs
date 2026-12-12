//! The main window, and opening it again once it has closed.
//!
//! On Linux and Windows gpui quits when the last window closes, so the main
//! window and the process end together. On macOS an app outlives its
//! windows: the red button closes the window and leaves the app running in
//! the Dock, which is the platform's convention and gpui's default there
//! (`QuitMode::Default`). The app then has to answer two things with a new
//! window, or it can never be shown again (GitHub issue #63):
//!
//! - **Launching it again from the Dock or the Finder.** macOS does not
//!   start a second process for a running app; it sends the running one
//!   `applicationShouldHandleReopen:hasVisibleWindows:`, which gpui hands to
//!   `Application::on_reopen` when no window is open. `main` points that at
//!   [`ensure`].
//! - **A second `scoria` from a terminal**, which hands its arguments over
//!   the vault's socket ([`scoria_cli::instance`]) and exits. The socket is
//!   still bound, since the process is still running; each call on it that
//!   should show the person something ([`scoria_control::reopens_window`])
//!   goes through [`ensure`] first (see `control::start`).
//!
//! A window opened again shows the vault the last one showed, and is
//! arranged as a launch with no flags arranges one.
//!
//! gpui opens a window from a task of its own (`open_window` answers with
//! one), so the window comes some time after it is asked for. While it is
//! on its way, [`MainWindow::waiting`] holds everyone waiting for it: a
//! second reopen event or handover call in that gap joins the wait rather
//! than opening a second window, as a second Settings or Help command does
//! (see `Workspace::settings_opening`).

use crate::workspace::{ViewMode, Workspace};
use futures::channel::oneshot;
use futures::future::{self, FutureExt, LocalBoxFuture};
use gpui::{App, Global, Task, WindowHandle};
use std::future::Future;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

/// What opens a main window on a vault: the window options and the
/// workspace, as `main` builds them. gpui opens the window in the task this
/// returns; dropping the task before it is done cancels the window.
pub type Opener =
    Rc<dyn Fn(Option<PathBuf>, &mut App) -> Task<anyhow::Result<WindowHandle<Workspace>>>>;

/// The main window and what opens it again.
struct MainWindow {
    /// The main window: the open one, or the last one after it closed.
    /// `None` until the first one is open.
    handle: Option<WindowHandle<Workspace>>,
    /// The vault the main window last showed, which a window opened again
    /// shows. Updated as the workspace goes away, so a vault switched to
    /// in the window (`load_vault`) is the one that comes back.
    vault: Option<PathBuf>,
    open: Opener,
    /// While gpui opens a main window: everyone waiting for it, answered
    /// with its handle (`None` when it could not be opened) once it is up.
    /// `Some` is what makes a second request wait instead of opening.
    waiting: Option<Vec<oneshot::Sender<Option<WindowHandle<Workspace>>>>>,
}

impl Global for MainWindow {}

/// Opens the first main window on `vault` and keeps `open` for the next.
/// Resolves to the window once gpui has opened it, or `None` (with the
/// reason printed) when it could not.
pub fn init(
    vault: Option<PathBuf>,
    open: Opener,
    cx: &mut App,
) -> impl Future<Output = Option<WindowHandle<Workspace>>> + 'static {
    cx.set_global(MainWindow {
        handle: None,
        vault,
        open,
        waiting: None,
    });
    wait(false, cx)
}

/// The main window's handle: the open window, or the last one once it has
/// closed, whose calls then fail with gpui's "window not found".
pub fn handle(cx: &App) -> Option<WindowHandle<Workspace>> {
    cx.try_global::<MainWindow>().and_then(|main| main.handle)
}

/// Whether the main window is open. Read from the app's window list rather
/// than the window itself, which cannot be read while it is being updated.
pub fn is_open(cx: &App) -> bool {
    handle(cx).is_some_and(|handle| {
        let id = handle.window_id();
        cx.windows().iter().any(|w| w.window_id() == id)
    })
}

/// The main window, opened again on the vault it last showed when it has
/// been closed, and brought to the front. Resolves at once when the window
/// is open, and otherwise once gpui has opened it again, which is when a
/// call against it can run; a request while a window is already on its way
/// waits for that one. `None` before [`init`] or when the window cannot be
/// opened. A caller with nothing to run against the window drops the
/// future: the window opens all the same.
pub fn ensure(cx: &mut App) -> LocalBoxFuture<'static, Option<WindowHandle<Workspace>>> {
    let Some(main) = cx.try_global::<MainWindow>() else {
        return future::ready(None).boxed_local();
    };
    if main.waiting.is_none() && is_open(cx) {
        return future::ready(main.handle).boxed_local();
    }
    wait(true, cx).boxed_local()
}

/// Joins the wait for the main window gpui is opening, and asks gpui for
/// one first when none is on its way. `again` is a window opened after the
/// last one closed, which is arranged and brought forward once it is up.
fn wait(
    again: bool,
    cx: &mut App,
) -> impl Future<Output = Option<WindowHandle<Workspace>>> + 'static {
    let (tx, rx) = oneshot::channel();
    let main = cx.global_mut::<MainWindow>();
    if let Some(waiting) = main.waiting.as_mut() {
        waiting.push(tx);
    } else {
        main.waiting = Some(vec![tx]);
        let (open, vault) = (main.open.clone(), main.vault.clone());
        let opening = open(vault.clone(), cx);
        cx.spawn(async move |cx| {
            let opened = opening.await;
            cx.update(|cx| {
                let handle = match opened {
                    Ok(handle) => Some(handle),
                    Err(error) if again => {
                        eprintln!("scoria: could not open the window again: {error}");
                        None
                    }
                    Err(error) => {
                        eprintln!("scoria: could not open the window: {error}");
                        None
                    }
                };
                let main = cx.global_mut::<MainWindow>();
                if handle.is_some() {
                    main.handle = handle;
                }
                let waiting = main.waiting.take().unwrap_or_default();
                if let Some(handle) = handle {
                    remember_vault(handle, cx);
                    if again {
                        arrange(handle, vault.is_some(), cx);
                        cx.activate(true);
                    }
                }
                // Answered last, so a handover call runs against a window
                // that is already arranged and in front.
                for tx in waiting {
                    let _ = tx.send(handle);
                }
            });
        })
        .detach();
    }
    async move { rx.await.ok().flatten() }
}

/// Keeps the vault the window shows when it goes, for the next [`ensure`].
fn remember_vault(handle: WindowHandle<Workspace>, cx: &mut App) {
    let Ok(workspace) = handle.entity(cx) else {
        return;
    };
    cx.observe_release(&workspace, |ws, cx| {
        let root = ws.vault_root();
        if root.is_some() && cx.has_global::<MainWindow>() {
            cx.global_mut::<MainWindow>().vault = root;
        }
    })
    .detach();
}

/// Arranges a window opened again the way `main` arranges the first one
/// when no flag asks for anything: once the vault has indexed, the vault's
/// default view mode and its first note unless `workspace.json` restored
/// the tabs, and then started, so `wait_loaded` answers for it. Keep this in
/// step with the startup loop in `main.rs`.
fn arrange(handle: WindowHandle<Workspace>, has_vault: bool, cx: &mut App) {
    cx.spawn(async move |cx| loop {
        cx.background_executor()
            .timer(Duration::from_millis(16))
            .await;
        let done = handle
            .update(cx, |ws, window, cx| {
                // A window with no vault has nothing to wait for: it shows
                // the empty state, and nothing would ever finish loading.
                if !has_vault {
                    ws.mark_started();
                    return true;
                }
                if !ws.is_loaded() {
                    return false;
                }
                if !ws.layout_restored() {
                    let mode: ViewMode = ws.default_mode();
                    ws.set_mode(mode, window, cx);
                    ws.open_first(cx);
                }
                ws.mark_started();
                true
            })
            .unwrap_or(true);
        if done {
            break;
        }
    })
    .detach();
}
