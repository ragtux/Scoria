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

use crate::workspace::{ViewMode, Workspace};
use gpui::{App, Global, WindowHandle};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

/// What opens a main window on a vault: the window options and the
/// workspace, as `main` builds them.
pub type Opener = Rc<dyn Fn(Option<PathBuf>, &mut App) -> anyhow::Result<WindowHandle<Workspace>>>;

/// The main window and what opens it again.
struct MainWindow {
    /// The main window: the open one, or the last one after it closed.
    handle: WindowHandle<Workspace>,
    /// The vault the main window last showed, which a window opened again
    /// shows. Updated as the workspace goes away, so a vault switched to
    /// in the window (`load_vault`) is the one that comes back.
    vault: Option<PathBuf>,
    open: Opener,
}

impl Global for MainWindow {}

/// Opens the first main window on `vault` and keeps `open` for the next.
pub fn init(
    vault: Option<PathBuf>,
    open: Opener,
    cx: &mut App,
) -> anyhow::Result<WindowHandle<Workspace>> {
    let handle = open(vault.clone(), cx)?;
    cx.set_global(MainWindow {
        handle,
        vault,
        open,
    });
    remember_vault(handle, cx);
    Ok(handle)
}

/// The main window's handle: the open window, or the last one once it has
/// closed, whose calls then fail with gpui's "window not found".
pub fn handle(cx: &App) -> Option<WindowHandle<Workspace>> {
    cx.try_global::<MainWindow>().map(|main| main.handle)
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
/// been closed, and brought to the front. `None` before [`init`] or when
/// the window cannot be opened.
pub fn ensure(cx: &mut App) -> Option<WindowHandle<Workspace>> {
    let main = cx.try_global::<MainWindow>()?;
    if is_open(cx) {
        return Some(main.handle);
    }
    let (open, vault) = (main.open.clone(), main.vault.clone());
    let handle = match open(vault.clone(), cx) {
        Ok(handle) => handle,
        Err(error) => {
            eprintln!("scoria: could not open the window again: {error}");
            return None;
        }
    };
    cx.global_mut::<MainWindow>().handle = handle;
    remember_vault(handle, cx);
    arrange(handle, vault.is_some(), cx);
    cx.activate(true);
    Some(handle)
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
