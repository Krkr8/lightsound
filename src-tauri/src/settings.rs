//! The settings file, %APPDATA%\lightsound\settings.json (the same file 0.x used). The page owns
//! its contents (core/settings.ts); Rust only reads and writes the text, and reads
//! `close_to_tray` when the window is closed.

use std::path::{Path, PathBuf};

/// Settings are a few hundred bytes; anything far bigger is not ours to write.
const MAX_BYTES: usize = 64 * 1024;

pub fn dir() -> PathBuf {
    dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("lightsound")
}

pub fn read_in(dir: &Path) -> Option<String> {
    std::fs::read_to_string(dir.join("settings.json")).ok()
}

/// Writes via a temporary file and a rename, so a crash never leaves half a file.
pub fn write_in(dir: &Path, text: &str) -> Result<(), String> {
    if text.len() > MAX_BYTES {
        return Err("settings are too large".into());
    }
    match serde_json::from_str::<serde_json::Value>(text) {
        Ok(serde_json::Value::Object(_)) => {}
        _ => return Err("settings must be a JSON object".into()),
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join("settings.json.tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, dir.join("settings.json")).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

/// Whether closing the window should hide it to the tray. Anything unreadable means no.
pub fn close_to_tray_in(dir: &Path) -> bool {
    read_in(dir)
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("close_to_tray").and_then(|b| b.as_bool()))
        .unwrap_or(false)
}

/// The cache limits the settings page offers, and the default (`DISK_CACHE_MB` in core/settings.ts).
const DISK_CACHE_MB: [u64; 5] = [100, 150, 300, 500, 1000];
const DISK_CACHE_DEFAULT_MB: u64 = 150;

/// Most disk space WebView2's cache may use, in MB.
pub fn disk_cache_mb_in(dir: &Path) -> u64 {
    read_in(dir)
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("disk_cache_mb").and_then(|n| n.as_u64()))
        .filter(|n| DISK_CACHE_MB.contains(n))
        .unwrap_or(DISK_CACHE_DEFAULT_MB)
}

#[tauri::command]
pub fn settings_read() -> Option<String> {
    read_in(&dir())
}

#[tauri::command]
pub fn settings_write(text: String) -> Result<(), String> {
    write_in(&dir(), &text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn missing_file_reads_none() {
        let d = temp();
        assert_eq!(read_in(&d.path().join("lightsound")), None);
    }

    #[test]
    fn settings_roundtrip() {
        let d = temp();
        let dir = d.path().join("lightsound");
        write_in(&dir, r#"{"close_to_tray": true}"#).unwrap();
        assert_eq!(read_in(&dir).as_deref(), Some(r#"{"close_to_tray": true}"#));
    }

    #[test]
    fn settings_write_is_atomic() {
        let d = temp();
        write_in(d.path(), "{}").unwrap();
        write_in(d.path(), r#"{"a":1}"#).unwrap();
        let names: Vec<String> = std::fs::read_dir(d.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, ["settings.json"]);
    }

    #[test]
    fn write_refuses_non_objects_and_keeps_the_old_file() {
        let d = temp();
        write_in(d.path(), r#"{"ok":true}"#).unwrap();
        for bad in ["", "not json", "[]", "null", "42"] {
            assert!(write_in(d.path(), bad).is_err(), "{bad:?}");
        }
        assert!(write_in(d.path(), &format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_BYTES))).is_err());
        assert_eq!(read_in(d.path()).as_deref(), Some(r#"{"ok":true}"#));
    }

    #[test]
    fn disk_cache_is_one_of_the_offered_limits() {
        let d = temp();
        assert_eq!(disk_cache_mb_in(d.path()), 150);
        write_in(d.path(), r#"{"disk_cache_mb":500,"cache_size_mb":1024}"#).unwrap();
        assert_eq!(disk_cache_mb_in(d.path()), 500);
        for bad in ["7", "-1", "\"300\"", "300.5"] {
            write_in(d.path(), &format!(r#"{{"disk_cache_mb":{bad}}}"#)).unwrap();
            assert_eq!(disk_cache_mb_in(d.path()), 150, "{bad}");
        }
    }

    #[test]
    fn disk_cache_limits_match_the_settings_page() {
        let ts = include_str!("../../core/settings.ts");
        let list = DISK_CACHE_MB.map(|n| n.to_string()).join(", ");
        assert!(ts.contains(&format!("DISK_CACHE_MB: readonly number[] = [{list}]")));
        assert!(ts.contains(&format!("disk_cache_mb: {DISK_CACHE_DEFAULT_MB},")));
    }

    #[test]
    fn close_to_tray_reads_the_flag() {
        let d = temp();
        assert!(!close_to_tray_in(d.path()));
        write_in(d.path(), r#"{"close_to_tray":true,"volume":3}"#).unwrap();
        assert!(close_to_tray_in(d.path()));
        write_in(d.path(), r#"{"close_to_tray":"yes"}"#).unwrap();
        assert!(!close_to_tray_in(d.path()));
        std::fs::write(d.path().join("settings.json"), "{ broken").unwrap();
        assert!(!close_to_tray_in(d.path()));
    }
}
