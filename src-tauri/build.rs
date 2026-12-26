// Declaring the app's commands makes each one a permission (allow-token-get, ...), so only the
// windows and origins listed in capabilities/ can call them.
const COMMANDS: &[&str] = &["token_get", "token_access", "token_clear", "sign_in", "sign_in_cancel", "settings_read", "settings_write", "media_update", "page_wake", "tray_song"];

fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("tauri-build failed");
}
