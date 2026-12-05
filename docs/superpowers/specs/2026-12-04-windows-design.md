# LightSound on Windows (design)

## Why

LightSound 1.0 runs on Linux only: castLabs Electron brings its own Chromium with Widevine, and on
Windows that Chromium would need castLabs' VMP signing (EVS) before Spotify grants a licence.
Windows 11, and most Windows 10 machines, already ship a Chromium with Widevine: WebView2, the
Edge engine that Tauri draws in. If Spotify plays inside WebView2, a Tauri build gives Windows
users a 5–10 MB installer instead of a 90–100 MB one, with no EVS account in the release path.

## What the spike proved (2026-12-04)

A WebView2 window (runtime 158) in a Windows 11 VM loaded a test page from
`https://spike.localhost`, started the Web Playback SDK with a token from the user's own Client
ID, and played a track:

| Check | Result |
|---|---|
| EME | `com.widevine.alpha` at no robustness and `SW_SECURE_CRYPTO` (L3); no `SW_SECURE_DECODE` or hardware levels; no PlayReady; ClearKey yes |
| SDK | `connect` true, `ready` with a device id, `PUT /me/player/play` 204 |
| Licence and decoding | position 7.5 s → 22.5 s in 15 s: Spotify's licence server accepts WebView2 |
| Windows media flyout | the session shows up; its pause and play buttons work |
| Keyboard play/pause key | works |
| Next key | does nothing (the test page set no media session handlers) |
| Memory while playing | about 212 MB private working set over the test's ten WebView2 processes |

Problems it showed, each with a fix in *Fixes for the spike's problems*:

1. The flyout names the app "Unknown app" and shows the window title instead of the song.
2. The spike passed `--autoplay-policy=no-user-gesture-required` so the SDK could start sound
   without a click; without it, playback started by a command would likely stay silent.
3. Microsoft doesn't document Widevine in WebView2, and the runtime updates itself with Edge.

## Goals

1. LightSound on Windows 10 and 11 (x64) with the same interface and features as Linux 1.0.x,
   including the metadata sign-in features (an artist's Popular tracks, followed playlists).
2. One repository and one TypeScript backend for both systems: a feature written once works on
   both unless it touches the operating system.
3. The Windows media flyout shows LightSound's name, the song, artist and cover, and its
   previous/next buttons work.
4. In-app updates on Windows from the same GitHub Releases as Linux.
5. 0.1.0 Windows users upgrade in place and stay signed in.
6. Installer under 15 MB; memory while playing at or below about 350 MB private working set for
   the whole app (a target, measured on the VM; numbers go to the user before release if above).

## Non-goals

- Code signing (the user's choice for now). Installers are unsigned: SmartScreen shows
  "Windows protected your PC" → **More info → Run anyway** on first install. Revisit SignPath
  Foundation (free, weeks of review) or Certum Open Source (about €50–70 a year) later.
- macOS. WKWebView has no Widevine.
- ARM64 Windows and Windows 7/8.
- Moving Linux off Electron. WebKitGTK has no Widevine.

## Anti-goals (a failure even if it works)

- A refresh token reachable from the page that loads Spotify's script.
- Committing a Client ID, token, signing key or anything personal.
- A Windows build that quietly uses more of the user's Web API quota than Linux does.

## Approaches considered

| | Approach | Installer / installed | Memory (playing) | Cost now | Cost per later feature |
|---|---|---|---|---|---|
| A | castLabs Electron for Windows too, EVS-signed in CI | 90–100 MB / ~300 MB | ~380–450 MB | 4–6 sessions, EVS account | none |
| B1 | Tauri, backend rewritten in Rust (0.x style) | 5–10 MB / ~20 MB | ~250–300 MB | 6–9 sessions | every backend feature twice |
| **B2** | **Tauri, the TypeScript backend runs in the page; Rust only for OS work** | 5–10 MB / ~20 MB | ~250–300 MB | **5–7 sessions** | only OS-specific work |
| C | Hidden Edge as in 0.x | ~700 MB total | high | — | — |

**Chosen: B2.** The command layer (`electron/commands.ts`) already reaches everything through a
`Ctx` interface (events, settings, tokens, sign-in, updater, restart), and the core
(`electron/core/`: Web API client, budget, poller, models, metadata client, lyrics) uses only
`fetch`. B2 keeps that code shared and gives it a second `Ctx` built on Tauri. A stays the
fallback if Widevine leaves WebView2 (see *Risks*); it reuses the same shared core.

## Architecture

### Repository layout

```
core/            shared backend (moved from electron/core/, plus commands.ts and the media shim)
electron/        Linux: Electron main process, preload, tray, updater (Ctx for Electron)
src/             shared Svelte UI
src/platform/    tauri.ts: Ctx for Tauri and the window.lightsound bridge (loaded only on Windows)
src-tauri/       Windows: Rust shell (Cargo workspace member, tauri.conf.json, NSIS config)
```

The move from `electron/core/` to `core/` is a pure rename commit first, so later diffs stay
readable. Unit tests move with their files and keep running on Linux in CI.

### What runs where on Windows

- **Page (WebView2, `https://tauri.localhost`):** the Svelte UI, the Web Playback SDK, and the
  shared backend: `registry` commands, `WebApi`, `Budget`, `Poller`, `MetadataClient`, `Lyrics`.
  `transport.ts` already talks only to `window.lightsound`; `src/platform/tauri.ts` installs a
  `window.lightsound` whose `invoke` calls the registry directly and whose `listen` is an
  in-page event bus.
- **HTTP:** the backend's `fetch` is `@tauri-apps/plugin-http`'s fetch (Rust reqwest), scoped to
  `api.spotify.com`, `spclient.wg.spotify.com`, `accounts.spotify.com`, `lrclib.net` and
  `i.scdn.co`. That sidesteps CORS on spclient and lrclib.
- **Rust (`src-tauri/`), roughly 600–900 lines:**
  - *Tokens:* store, load and refresh both token kinds in Windows Credential Manager (`keyring`
    crate, the same entries 0.x used: service `lightsound`). The page asks for an access token
    and gets only `{ access_token, expires_at, scopes }`; refresh tokens never cross IPC.
  - *Sign-in:* PKCE loopback listener on `127.0.0.1:8989` (`/callback` and `/login`, the
    registered redirects), opens the system browser, swaps the code, stores the token.
  - *Settings:* read and write `%APPDATA%\lightsound\settings.json` (0.x's path) with the same
    JSON shape as Linux; `SettingsStore` gets a small IO interface so both platforms share it.
  - *Media flyout:* see below.
  - *Tray, single instance, restart:* Tauri's tray, `tauri-plugin-single-instance`,
    `tauri-plugin-process`.
  - *Updates:* `tauri-plugin-updater`.
- **Capabilities:** the page gets only the custom commands above plus scoped `http`,
  `updater`, `process` and `opener`; no `fs` or `shell`.

### Security model

As on Linux, Spotify's `spotify-player.js` runs in the app page. It already receives an access
token through `getOAuthToken`; under B2 it could also call the page's IPC. That's why the Rust
side keeps refresh tokens and the capability list stays minimal: the worst a hostile SDK script
could do is what an access token already allows, for under an hour. CSP (in `tauri.conf.json`):
`script-src 'self' https://sdk.scdn.co; frame-src https://sdk.scdn.co`, as in
`electron/server.ts`.

## Fixes for the spike's problems

### 1. "Unknown app" and missing song details in the flyout

Cause: WebView2 publishes the media session from its own `msedgewebview2.exe` process, which
Windows can't map to an app name; and Spotify's player iframe sets no metadata.

Fix (taken from 0.x, which did this with `souvlaki` 0.8 and the window's `HWND`):

1. Start WebView2 with `--disable-features=HardwareMediaKeyHandling` so it publishes no session.
2. Rust publishes LightSound's own session through `souvlaki` (System Media Transport Controls,
   tied to the main window's `HWND`). The page sends the same `media-state` it already builds for
   the Linux shim (title, artist, album, cover, position, playing) over IPC; flyout buttons come
   back as the same `media-action` events, routed through the normal commands.
3. Call `SetCurrentProcessExplicitAppUserModelID("io.github.krkr8.lightsound")` before the window
   is created, and give the NSIS Start-menu shortcut the same AppUserModelID, so Windows shows
   "LightSound" and its icon.

Plan B for this fix if step 1's flag stops WebView2 from playing or the ID doesn't take:
keep WebView2's own session and inject `core/mediaShim.ts` into the SDK frame with Tauri's
`initialization_script_for_all_frames` (guarded by `location.origin === "https://sdk.scdn.co"`),
which fixes the song details and buttons but may leave "Unknown app".

### 2. Autoplay

`app.windows[0].additionalBrowserArgs` in `tauri.conf.json`. Setting it replaces wry's defaults,
so the full value is:
`--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,HardwareMediaKeyHandling --autoplay-policy=no-user-gesture-required`.

### 3. Widevine in WebView2 is undocumented

- At start, the page checks `requestMediaKeySystemAccess("com.widevine.alpha", …)`. If it fails,
  the app shows a clear message ("This version of Microsoft Edge WebView2 can't play Spotify",
  with the runtime version) instead of a silent player.
- The fallback is approach A. Because the backend is shared, A means building the existing
  Electron app for Windows and adding EVS signing to CI, about 3–4 sessions.

### 4. Timers in a hidden window

Closing to the tray hides the window and WebView2 marks the page hidden. While audio plays,
Chromium doesn't throttle it. While paused and hidden, the poller pauses as it does on Linux when the window
is minimized, so timer throttling doesn't matter then. Checked on the VM.

Found on the VM: hiding the window alone, or minimizing it, left the page `visible` in WebView2,
so the poller kept its on-screen schedule. The shell now hides the webview too (tray and
minimize), which WebView2 reports as `hidden`. Measured after the fix: hidden and playing, about
one Web API call a minute plus a few at each song change, and the next song started on its own;
hidden or minimized and paused, no calls in five minutes.

## Upgrading from 0.x on Windows

- 0.1.0 shipped an NSIS installer (per-user) and an MSI, with identifier
  `io.github.krkr8.lightsound` and product name LightSound. The new NSIS installer keeps both, so
  it installs over the 0.x NSIS install. 0.1.0 had no updater: users download 1.1.0 by hand.
- MSI users (one download) must uninstall 0.x first; the release notes say so.
- Settings: same file, same JSON shape. Tokens: same Credential Manager entries; the 0.x
  `webapi` token is read as is. Data 0.x stored for librespot is ignored.

## Packaging and updates

- `tauri build` on `windows-latest` produces the NSIS installer
  (`LightSound_<version>_x64-setup.exe`, `installMode: currentUser`, WebView2 bootstrapper if the
  runtime is missing) and its updater signature.
- Updater: `tauri-plugin-updater` reads
  `https://github.com/Krkr8/lightsound/releases/latest/download/latest.json`. Updates are signed
  with a Tauri updater key (minisign, free, unrelated to Authenticode). The public key goes in
  `tauri.conf.json`; the private key and its password become the repository secrets
  `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- CI: the release workflow gains a Windows job (about +10–15 min): `npm ci`, `npm test`,
  `tauri-apps/tauri-action` uploading the installer, signature and `latest.json` to the same
  draft release the Linux job fills. A first job creates the draft so the two jobs don't race.
- Version: Windows joins at **1.1.0**; one tag builds both systems from then on.

## Testing

- Shared core and commands: the existing Vitest suites, unchanged, on Linux.
- New TypeScript (`src/platform/tauri.ts`, the `SettingsStore` IO split): unit tests with a fake
  Tauri IPC.
- Rust: unit tests for token storage (fake keyring), PKCE and redirect parsing, settings IO,
  media-state mapping; run on the Windows CI job.
- Manual checklist on the user's `win11` VM for every Windows release candidate: install over
  0.1.0, sign-in, play, flyout name/details/buttons, media keys, tray, single instance, rename and
  restart, update from the previous build, memory measurement, uninstall.

## Delivery

| Phase | Work | Sessions |
|---|---|---|
| 1 | Move `electron/core` and `commands.ts` to `core/`; split `SettingsStore` IO; Linux still green | 1 |
| 2 | `src-tauri/` shell: window, CSP, browser args, AUMID, tokens + sign-in, settings, single instance, tray | 1–2 |
| 3 | `src/platform/tauri.ts`: `Ctx` for Tauri, plugin-http fetch, media flyout via `souvlaki`, Widevine check | 1–2 |
| 4 | Packaging, updater key, CI job, 0.x upgrade test, VM checklist | 1 |
| 5 | Release 1.1.0 (both systems), notes with the SmartScreen step | ≤1 |

Total about 5–7 sessions. User tasks: approve this design; store the two updater-key secrets
(about 5 minutes; I generate the key, you keep the password); keep the `win11` VM for tests.

## Risks

| Risk | Effect | Answer |
|---|---|---|
| Microsoft removes or restricts Widevine in WebView2 | Windows stops playing after a runtime update | In-app message; fall back to approach A from the shared core |
| `HardwareMediaKeyHandling` flag ignored by a future WebView2 | Two sessions in the flyout | Detect on the VM per release; drop our `souvlaki` session and use the shim fallback |
| plugin-http changes headers spclient rejects | Popular tracks and followed playlists fail on Windows | Covered by the VM checklist; Rust command for those two calls if needed |
| Unsigned installer | SmartScreen warning, some users stop | Release notes explain; signing revisited later |

## Left to the builder

- Exact `souvlaki` version and whether 0.8's Windows backend still builds against current
  `windows` crates; if not, call the `windows` crate's SMTC APIs directly (about 150 lines).
- Whether `https://tauri.localhost` (`useHttpsScheme: true`) or the default `http://` origin is
  used; the spike used HTTPS and EME needs a secure context.
- Poller behaviour in a hidden, paused window, measured on the VM (fix 4).

## Sources

- Spike log, 2026-12-04, the user's `win11` VM, WebView2 158.0.4370.45.
- Tauri: `WebviewBuilder::initialization_script_for_all_frames` (docs.rs/tauri) and
  `additionalBrowserArgs` (tauri.app/reference/config), including the wry default flags.
- "Unknown app": [Obsidian forum report](https://forum.obsidian.md/t/windows-media-controls-show-obsidian-as-unknown-app/119966),
  [LastWave PR on a unified AppUserModelID](https://github.com/Clash-Projects/LastWave-Desktop/pull/47),
  [YtPlayer PR on an app's own flyout entry](https://github.com/sebgod/YtPlayer/pull/16),
  [Microsoft: Application User Model IDs](https://learn.microsoft.com/windows/win32/shell/appids).
- Widevine in WebView2: [OmniDeck spike](https://github.com/poli0981/OmniDeck/pull/13),
  [Scratter issue](https://github.com/scratterapp/scratter/issues/200),
  [Live Share SDK issue](https://github.com/microsoft/live-share-sdk/issues/14).
- 0.x: `src-tauri/src/media.rs` (souvlaki with the window `HWND`), `settings.rs`, `migrate.rs`.

## Release candidate check (1.1.0-rc.1, 2026-12-04)

Run on the `win11` VM (Windows 11, 6 GB) with the CI-built installer unless noted.

| Check | Result |
|---|---|
| Install over 0.1.0 (NSIS, running) | installer closes 0.1.0, exit 0; one Start-menu entry, one uninstall entry; `settings.json` byte-identical; still signed in, library and playback work with 0.1.0's tokens |
| 0.1.0's librespot data in the install folder | left behind by rc.1; removed on start since `fix(windows): remove the data 0.x left…` (checked with a local build) |
| Metadata sign-in after the upgrade | needed once (0.x kept that login in librespot's data); works |
| Memory while playing | 198, 195, 199 MB private working set, 10 processes (target ≤ 350) |
| Flyout and media keys | "LightSound" with icon, title, artist, cover; next and play/pause keys work; one SMTC session |
| Single instance | second launch shows the window, one process |
| Close to tray, tray Show | works; page hidden/visible as described in section 4 (local build) |
| Rename and restart | app restarts itself; Spotify lists the new name |
| Update | local rc.0 build (test key, feed on the host) → CI rc.1 installer: button appears, passive install, app restarts signed in, one entry |
| GitHub links in `latest.json` | API asset URLs download without auth with the updater's `Accept: application/octet-stream` |
| Uninstall | removes the app, shortcuts and entry; keeps settings, Credential Manager entries and the WebView2 profile |
| Not checked | Windows 10; the no-Widevine message on a real WebView2 without Widevine; MSI 0.x upgrade |

The memory row is the private working set *while playing*, not idle. For figures measured the
same way on both platforms (idle and playing), see *Memory* in the README; how they're measured
is under *Measuring memory* in `docs/architecture.md`.
