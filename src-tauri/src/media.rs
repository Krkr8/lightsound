//! The Windows media flyout (System Media Transport Controls) for LightSound itself.
//!
//! WebView2 runs with HardwareMediaKeyHandling off, so it publishes no session of its own (that
//! one showed "Unknown app" and no song). The page sends what it would give a browser media
//! session (`media_update`); flyout buttons and media keys come back as `media-action` events
//! with browser action names, so the page's existing handlers (src/lib/mediaSession.ts) run them.

// The mapping is used by the Windows-only SMTC code; on Linux only the tests use it.
#![cfg_attr(not(windows), allow(dead_code))]

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub struct Artwork {
    pub src: String,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub struct Metadata {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub artwork: Vec<Artwork>,
}

/// Seconds, as `navigator.mediaSession.setPositionState` takes them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
pub struct Position {
    pub duration: f64,
    pub position: f64,
}

/// What the page's media session holds (see RelaySession in src/lib/mediaSession.ts).
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaUpdate {
    pub metadata: Option<Metadata>,
    /// "none", "paused" or "playing".
    #[serde(default)]
    pub playback_state: String,
    pub position: Option<Position>,
}

impl MediaUpdate {
    pub fn playing(&self) -> bool {
        self.playback_state == "playing"
    }
}

/// A flyout or media-key request, independent of souvlaki so it can be tested anywhere.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Key {
    Play,
    Pause,
    Toggle,
    Stop,
    Next,
    Previous,
    /// Forward (true) or back by the page's default step.
    Step(bool),
    /// Forward (true) or back by this many seconds.
    StepBy(bool, f64),
    /// Seek to this many seconds.
    SetPosition(f64),
    Raise,
}

/// The `media-action` payload, with the browser's names and units.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaAction {
    pub action: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seek_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seek_offset: Option<f64>,
}

impl MediaAction {
    fn plain(action: &'static str) -> Self {
        MediaAction { action, seek_time: None, seek_offset: None }
    }
}

/// Raise is handled in Rust (show the window); everything else goes to the page.
pub fn action_for(key: Key, playing: bool) -> Option<MediaAction> {
    Some(match key {
        Key::Play => MediaAction::plain("play"),
        Key::Pause => MediaAction::plain("pause"),
        Key::Toggle => MediaAction::plain(if playing { "pause" } else { "play" }),
        Key::Stop => MediaAction::plain("stop"),
        Key::Next => MediaAction::plain("nexttrack"),
        Key::Previous => MediaAction::plain("previoustrack"),
        Key::Step(fwd) => MediaAction::plain(if fwd { "seekforward" } else { "seekbackward" }),
        Key::StepBy(fwd, secs) => MediaAction {
            seek_offset: Some(secs),
            ..MediaAction::plain(if fwd { "seekforward" } else { "seekbackward" })
        },
        Key::SetPosition(secs) => MediaAction { seek_time: Some(secs.max(0.0)), ..MediaAction::plain("seekto") },
        Key::Raise => return None,
    })
}

/// Only an https cover URL from Spotify's image hosts goes to Windows, which fetches it itself.
pub fn cover_url(m: &Metadata) -> Option<&str> {
    let src = m.artwork.first()?.src.as_str();
    let host = url::Url::parse(src).ok().filter(|u| u.scheme() == "https")?.host_str()?.to_string();
    let ours = host == "i.scdn.co" || host.ends_with(".scdn.co") || host.ends_with(".spotifycdn.com");
    ours.then_some(src)
}

#[cfg(windows)]
mod smtc {
    use std::sync::mpsc;
    use std::time::Duration;

    use souvlaki::{MediaControlEvent as E, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig, SeekDirection};
    use tauri::{AppHandle, Emitter as _, Manager as _};

    use super::{action_for, cover_url, Key, MediaUpdate};

    fn key(e: &E) -> Option<Key> {
        let fwd = |d: &SeekDirection| matches!(d, SeekDirection::Forward);
        Some(match e {
            E::Play => Key::Play,
            E::Pause => Key::Pause,
            E::Toggle => Key::Toggle,
            E::Stop => Key::Stop,
            E::Next => Key::Next,
            E::Previous => Key::Previous,
            E::Seek(d) => Key::Step(fwd(d)),
            E::SeekBy(d, by) => Key::StepBy(fwd(d), by.as_secs_f64()),
            E::SetPosition(MediaPosition(p)) => Key::SetPosition(p.as_secs_f64()),
            E::Raise => Key::Raise,
            _ => return None,
        })
    }

    fn publish(c: &mut MediaControls, u: &MediaUpdate) {
        let empty = super::Metadata::default();
        let m = u.metadata.as_ref().unwrap_or(&empty);
        let some = |s: &str| (!s.is_empty()).then(|| s.to_string());
        let (title, artist, album) = (some(&m.title), some(&m.artist), some(&m.album));
        let duration = u.position.filter(|p| p.duration > 0.0).map(|p| Duration::from_secs_f64(p.duration));
        let _ = c.set_metadata(MediaMetadata {
            title: title.as_deref(),
            artist: artist.as_deref(),
            album: album.as_deref(),
            cover_url: cover_url(m),
            duration,
        });
        let progress = u.position.map(|p| MediaPosition(Duration::from_secs_f64(p.position.max(0.0))));
        let _ = c.set_playback(match (u.metadata.is_some(), u.playing()) {
            (false, _) => MediaPlayback::Stopped,
            (true, true) => MediaPlayback::Playing { progress },
            (true, false) => MediaPlayback::Paused { progress },
        });
    }

    /// Registers LightSound's session on the main window and returns where updates go.
    pub fn start(app: &AppHandle) -> Option<mpsc::Sender<MediaUpdate>> {
        let hwnd = app.get_webview_window("main")?.hwnd().ok()?.0 as usize;
        let (tx, rx) = mpsc::channel::<MediaUpdate>();
        let app = app.clone();
        std::thread::spawn(move || {
            let config = PlatformConfig { dbus_name: "lightsound", display_name: "LightSound", hwnd: Some(hwnd as *mut std::ffi::c_void) };
            let mut controls = match MediaControls::new(config) {
                Ok(c) => c,
                Err(e) => return eprintln!("media controls unavailable: {e:?}"),
            };
            let playing = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            let (p2, app2) = (playing.clone(), app.clone());
            let attached = controls.attach(move |event| {
                let Some(k) = key(&event) else { return };
                if k == Key::Raise {
                    crate::show_main(&app2);
                } else if let Some(a) = action_for(k, p2.load(std::sync::atomic::Ordering::Relaxed)) {
                    let _ = app2.emit_to("main", "media-action", a);
                }
            });
            if let Err(e) = attached {
                return eprintln!("media controls unavailable: {e:?}");
            }
            while let Ok(u) = rx.recv() {
                playing.store(u.playing(), std::sync::atomic::Ordering::Relaxed);
                publish(&mut controls, &u);
            }
        });
        Some(tx)
    }
}

/// Where `media_update` sends the page's state; empty off Windows or when SMTC is unavailable.
#[derive(Default)]
pub struct Media(pub std::sync::Mutex<Option<std::sync::mpsc::Sender<MediaUpdate>>>);

pub fn start(app: &tauri::AppHandle) {
    #[cfg(windows)]
    {
        use tauri::Manager as _;
        if let Some(tx) = smtc::start(app) {
            *app.state::<Media>().0.lock().unwrap() = Some(tx);
        }
    }
    #[cfg(not(windows))]
    let _ = app;
}

#[tauri::command]
pub fn media_update(media: tauri::State<'_, Media>, update: MediaUpdate) {
    if let Some(tx) = media.0.lock().unwrap().as_ref() {
        let _ = tx.send(update);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_become_browser_actions() {
        assert_eq!(action_for(Key::Next, true).unwrap().action, "nexttrack");
        assert_eq!(action_for(Key::Previous, true).unwrap().action, "previoustrack");
        assert_eq!(action_for(Key::Play, true).unwrap().action, "play");
        assert_eq!(action_for(Key::Pause, false).unwrap().action, "pause");
        assert_eq!(action_for(Key::Raise, true), None);
    }

    #[test]
    fn toggle_follows_what_is_playing() {
        assert_eq!(action_for(Key::Toggle, true).unwrap().action, "pause");
        assert_eq!(action_for(Key::Toggle, false).unwrap().action, "play");
    }

    #[test]
    fn seeks_carry_seconds() {
        let a = action_for(Key::SetPosition(42.5), true).unwrap();
        assert_eq!(serde_json::to_value(&a).unwrap(), serde_json::json!({ "action": "seekto", "seekTime": 42.5 }));
        let a = action_for(Key::StepBy(false, 30.0), true).unwrap();
        assert_eq!(serde_json::to_value(&a).unwrap(), serde_json::json!({ "action": "seekbackward", "seekOffset": 30.0 }));
        assert_eq!(serde_json::to_value(action_for(Key::Step(true), true).unwrap()).unwrap(), serde_json::json!({ "action": "seekforward" }));
    }

    #[test]
    fn update_parses_the_page_shape() {
        let u: MediaUpdate = serde_json::from_str(
            r#"{"metadata":{"title":"T","artist":"A, B","album":"Al","artwork":[{"src":"https://i.scdn.co/image/x"}]},
                "playbackState":"playing","position":{"duration":98.0,"position":10.5,"playbackRate":1}}"#,
        )
        .unwrap();
        assert!(u.playing());
        assert_eq!(u.metadata.as_ref().unwrap().artist, "A, B");
        assert_eq!(u.position.unwrap().position, 10.5);
        let none: MediaUpdate = serde_json::from_str(r#"{"metadata":null,"playbackState":"none","position":null}"#).unwrap();
        assert!(!none.playing() && none.metadata.is_none());
    }

    #[test]
    fn only_spotify_https_covers_reach_windows() {
        let m = |src: &str| Metadata { artwork: vec![Artwork { src: src.into() }], ..Default::default() };
        assert!(cover_url(&m("https://i.scdn.co/image/x")).is_some());
        assert!(cover_url(&m("https://mosaic.scdn.co/640/x")).is_some());
        assert!(cover_url(&m("https://image-cdn-fa.spotifycdn.com/image/x")).is_some());
        assert!(cover_url(&m("file:///C:/Windows/win.ini")).is_none());
        assert!(cover_url(&m("http://i.scdn.co/image/x")).is_none());
        assert!(cover_url(&m("https://evil.example/x.jpg")).is_none());
        assert!(cover_url(&Metadata::default()).is_none());
    }
}
