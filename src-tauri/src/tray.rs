//! Tray icon with the same menu as the Linux app (electron/tray.ts). Playback items go to the
//! page as a `tray-command` event, where the shared command registry runs them.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter as _};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TrayAction {
    /// A command name from core/commands.ts.
    Command(&'static str),
    Show,
    Quit,
}

pub fn tray_action(id: &str) -> Option<TrayAction> {
    Some(match id {
        "toggle" => TrayAction::Command("toggle_play"),
        "next" => TrayAction::Command("next"),
        "prev" => TrayAction::Command("prev"),
        "show" => TrayAction::Show,
        "quit" => TrayAction::Quit,
        _ => return None,
    })
}

fn perform(app: &AppHandle, a: TrayAction) {
    match a {
        TrayAction::Command(c) => {
            let _ = app.emit_to("main", "tray-command", c);
        }
        TrayAction::Show => crate::show_main(app),
        TrayAction::Quit => app.exit(0),
    }
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
    let menu = Menu::with_items(
        app,
        &[
            &item("toggle", "Play / pause")?,
            &item("next", "Next")?,
            &item("prev", "Previous")?,
            &PredefinedMenuItem::separator(app)?,
            &item("show", "Show LightSound")?,
            &item("quit", "Quit")?,
        ],
    )?;
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("LightSound")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if let Some(a) = tray_action(event.id().as_ref()) {
                perform(app, a);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                crate::show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_items_map_to_actions() {
        assert_eq!(tray_action("toggle"), Some(TrayAction::Command("toggle_play")));
        assert_eq!(tray_action("next"), Some(TrayAction::Command("next")));
        assert_eq!(tray_action("prev"), Some(TrayAction::Command("prev")));
        assert_eq!(tray_action("show"), Some(TrayAction::Show));
        assert_eq!(tray_action("quit"), Some(TrayAction::Quit));
        assert_eq!(tray_action("other"), None);
    }
}
