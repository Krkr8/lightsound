//! 0.x played through librespot and kept its data in `dirs::cache_dir()/lightsound`, which on
//! Windows is also where the per-user installer puts the app. 1.1.0 doesn't use any of it, and
//! `credentials.json` is a reusable Spotify login, so it is removed on start (as the Linux app
//! removes the old profile). Only these names are touched; the app's own files stay.

// Only the Windows build runs it; on Linux only the tests use it.
#![cfg_attr(not(windows), allow(dead_code))]

use std::path::{Path, PathBuf};

/// What 0.x wrote there: librespot's login, its device id, its audio cache and the hidden
/// WebView2 profile of its engine.
const LEFTOVERS: [&str; 4] = ["credentials.json", "device_id", "audio", "engine-profile"];

pub fn dir() -> Option<PathBuf> {
    dirs::cache_dir().map(|d| d.join("lightsound"))
}

/// Removes what's left and returns the names it removed. A failure leaves that entry for
/// the next start.
pub fn remove_in(dir: &Path) -> Vec<&'static str> {
    let mut removed = Vec::new();
    for name in LEFTOVERS {
        let p = dir.join(name);
        // symlink_metadata: a link is removed as a link, never followed.
        let Ok(meta) = std::fs::symlink_metadata(&p) else { continue };
        let ok = if meta.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
        match ok {
            Ok(()) => removed.push(name),
            Err(e) => eprintln!("could not remove 0.x data {name}: {e}"),
        }
    }
    removed
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn removes_the_0x_data_and_nothing_else() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path();
        fs::write(p.join("credentials.json"), "{}").unwrap();
        fs::write(p.join("device_id"), "x").unwrap();
        fs::create_dir_all(p.join("audio/files/ab")).unwrap();
        fs::write(p.join("audio/files/ab/cd"), "x").unwrap();
        fs::create_dir_all(p.join("engine-profile/EBWebView")).unwrap();
        fs::write(p.join("lightsound.exe"), "x").unwrap();
        fs::write(p.join("uninstall.exe"), "x").unwrap();
        fs::create_dir(p.join("other")).unwrap();

        let mut removed = remove_in(p);
        removed.sort();
        assert_eq!(removed, ["audio", "credentials.json", "device_id", "engine-profile"]);
        let mut left: Vec<_> = fs::read_dir(p).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["lightsound.exe", "other", "uninstall.exe"]);
    }

    #[test]
    fn nothing_there_is_fine() {
        let d = tempfile::tempdir().unwrap();
        assert!(remove_in(d.path()).is_empty());
        assert!(remove_in(&d.path().join("missing")).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_removed_not_followed() {
        let d = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        fs::write(target.path().join("keep"), "x").unwrap();
        std::os::unix::fs::symlink(target.path(), d.path().join("audio")).unwrap();
        assert_eq!(remove_in(d.path()), ["audio"]);
        assert!(target.path().join("keep").exists());
    }
}
