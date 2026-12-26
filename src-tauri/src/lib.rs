//! LightSound's Windows shell. The page runs the shared TypeScript backend (`core/`);
//! this crate only does what a page can't: the app identity, one instance, and (in later
//! modules) tokens, sign-in, the settings file, the tray and the media flyout.

mod legacy;
mod media;
mod settings;
mod signin;
mod tokens;
mod tray;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::Manager;

/// Must match `identifier` in tauri.conf.json: the Start menu shortcut carries the same
/// id, so Windows shows "LightSound" with its icon in the media flyout and taskbar.
pub const APP_ID: &str = "io.github.krkr8.lightsound";

#[cfg(windows)]
fn set_app_user_model_id() {
    use windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
    let wide: Vec<u16> = APP_ID.encode_utf16().chain(std::iter::once(0)).collect();
    // Failure only costs the name in the media flyout; the app still works.
    unsafe {
        SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
}

/// Creates the window from tauri.conf.json (`create` is false there), adding the cache limit from
/// the settings: WebView2 takes its arguments only at creation.
fn create_main(app: &tauri::AppHandle) -> tauri::Result<()> {
    let conf = app.config().app.windows.iter().find(|w| w.label == "main").expect("main window in tauri.conf.json");
    let args = browser_args(conf.additional_browser_args.as_deref(), settings::disk_cache_mb_in(&settings::dir()));
    tauri::WebviewWindowBuilder::from_config(app, conf)?.additional_browser_args(&args).build()?;
    Ok(())
}

fn browser_args(configured: Option<&str>, disk_cache_mb: u64) -> String {
    format!("{} --disk-cache-size={}", configured.unwrap_or_default(), disk_cache_mb * 1024 * 1024).trim_start().to_string()
}

/// Shows or hides the page inside the window. Hidden, WebView2 is also asked to keep its memory low
/// (music goes on; memory it needs again comes back by itself).
fn set_page_shown(w: &tauri::WebviewWindow, shown: bool) {
    let page = w.as_ref();
    let _ = if shown { page.show() } else { page.hide() };
    #[cfg(windows)]
    let _ = w.with_webview(move |view| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;
        let level = if shown { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW };
        // Older WebView2 versions don't have it; then nothing changes.
        unsafe {
            if let Ok(core) = view.controller().CoreWebView2().and_then(|c| c.cast::<ICoreWebView2_19>()) {
                let _ = core.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

pub(crate) fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        set_page_shown(&w, true);
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Whether the main window was minimized at its last resize.
static MINIMIZED: AtomicBool = AtomicBool::new(false);

/// Close to tray. Hiding only the window leaves WebView2 treating the page as on screen; hiding
/// the webview too makes the page `hidden`, so the poller rests while paused, as on Linux.
fn hide_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
        set_page_shown(&w, false);
    }
}

/// Makes the page visible while its window stays closed or minimized, and hides it again. A page
/// that never played anything loads its first song only while visible (src/lib/firstPlay.ts).
#[tauri::command]
fn page_wake(window: tauri::WebviewWindow, on: bool) {
    if on {
        set_page_shown(&window, true);
    } else if !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false) {
        // The window may have been opened meanwhile; then the page stays.
        set_page_shown(&window, false);
    }
}

pub fn run() {
    // Before any window exists, or Windows has already picked an id for us.
    #[cfg(windows)]
    set_app_user_model_id();

    tauri::Builder::default()
        // First, so a second launch exits before anything else starts.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show_main(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(tokens::Tokens::new(Box::new(tokens::KeyringVault)))
        .manage(signin::SignIn::default())
        .manage(media::Media::default())
        .invoke_handler(tauri::generate_handler![
            tokens::token_get,
            tokens::token_access,
            tokens::token_clear,
            signin::sign_in,
            signin::sign_in_cancel,
            settings::settings_read,
            settings::settings_write,
            media::media_update,
            tray::tray_song,
            page_wake,
        ])
        .setup(|app| {
            create_main(app.handle())?;
            // No tray (some shells have none) only means closing quits, as on Linux.
            if let Err(e) = tray::build(app.handle()) {
                eprintln!("tray unavailable: {e}");
            }
            media::start(app.handle());
            #[cfg(windows)]
            std::thread::spawn(|| {
                if let Some(d) = legacy::dir() {
                    legacy::remove_in(&d);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let has_tray = window.app_handle().tray_by_id("main").is_some();
                if has_tray && settings::close_to_tray_in(&settings::dir()) {
                    api.prevent_close();
                    hide_main(window.app_handle());
                }
            }
            // WebView2 also keeps a minimized page `visible`: hide the webview while minimized.
            tauri::WindowEvent::Resized(_) => {
                let minimized = window.is_minimized().unwrap_or(false);
                if MINIMIZED.swap(minimized, Ordering::Relaxed) != minimized {
                    if let Some(w) = window.app_handle().get_webview_window("main") {
                        set_page_shown(&w, !minimized);
                    }
                }
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running LightSound");
}

#[cfg(test)]
mod tests {
    #[test]
    fn app_id_matches_config() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], super::APP_ID);
    }

    #[test]
    fn the_cache_limit_joins_the_configured_arguments() {
        assert_eq!(super::browser_args(Some("--a --b=c"), 150), "--a --b=c --disk-cache-size=157286400");
        assert_eq!(super::browser_args(None, 100), "--disk-cache-size=104857600");
    }
}
