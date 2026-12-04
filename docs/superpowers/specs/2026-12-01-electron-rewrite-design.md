# LightSound on Electron (design)

## Why

LightSound 0.x was a Tauri app: a WebKitGTK window for the interface, a Rust core, and Spotify's
Web Playback SDK running in a separate, hidden Brave or Chrome. Two browser engines ran side by
side. A measurement spike put the interface *and* the Spotify player into one Chromium (castLabs
Electron, which ships Widevine): idle memory for the whole app went from about **707 MB to about
390–400 MB**, with the real interface. The decision is to rebuild LightSound on that model.

What the user gets:

- Roughly 300 MB less memory, and no separate browser to install.
- The same interface, features and keyboard shortcuts as 0.x.
- Fewer Spotify Web API calls, so the developer-mode daily quota of the user's own Client ID
  lasts all day (0.x polled every 5 s, about 720 calls an hour, which used up the quota after
  about four hours of use).

## Goals

1. Feature parity with LightSound 0.2 on Linux, including an artist's Popular tracks and the
   songs of playlists the user follows but doesn't own. Plus the features finished for 0.3:
   scroll-wheel volume, device rename, single instance and the new icon.
2. The Chromium sandbox stays on. Never ship `--no-sandbox` (a hard requirement).
3. Idle memory at or below about 420 MB for the whole app, **sandboxed**, measured with the
   spike's script (proportional set size over every process, 60 s idle, 3 runs), which moves into
   this repository as `tools/measure-memory.py`. This is a target, not a release gate (my call):
   if the sandboxed build lands above it, the numbers go to the user before release, and nothing
   is traded away for security to reach it (no site-isolation or sandbox changes).
4. At most about 150 Web API calls an hour during steady use (see *Polling*).
5. In-app updates from this public repository's GitHub Releases.
6. Users of 0.x keep their settings and stay signed in.

## Non-goals

- Windows and macOS in 1.0. Widevine there needs castLabs' EVS signing service; that comes later.
- librespot. The SDK in the window replaces both 0.x playback engines. The two metadata lookups
  librespot also did are rewritten in TypeScript (see *Metadata* below).
- AppImage (my call). An AppImage can't carry the setuid `chrome-sandbox` helper, so on
  distributions that restrict unprivileged user namespaces (Ubuntu 24.04 and later) it couldn't
  start sandboxed. 1.0 ships rpm and deb, whose install scripts handle the helper.
- New features beyond the 0.3 list.

## Anti-goals (a failure even if it works)

- Running without the sandbox, or with Node.js reachable from the page that loads Spotify's
  script.
- Committing a Client ID, token or anything personal.
- An app that quietly uses up the user's Spotify quota.

## Constraints and facts from the spike

- **Electron build:** castLabs `v45.2.1+wvcus` (Chromium 156). Widevine comes through
  `components.whenReady()`; the first start downloads it into the profile.
- **The sandbox and `CHROME_DESKTOP`:** castLabs 44 and 45 crash at start when the
  `CHROME_DESKTOP` environment variable is set, which happens when they're launched from another
  Electron app's environment (for example a terminal inside VS Code). The zygote resolves that
  desktop entry through GLib before locking down, which starts a thread and fails Chromium's
  single-thread check (castlabs/electron-releases#165). The installed launcher must
  `unset CHROME_DESKTOP` before starting the binary. castLabs 46 fixes it; move to 46 once it's
  stable.
- **Secure context:** the SDK and Widevine need one. `http://127.0.0.1:<port>` worked in the
  spike.
- **Sign-in:** Spotify sign-in is OAuth with PKCE and the redirect URI
  `http://127.0.0.1:8989/callback`, which users have already registered. Keep it exactly.
- **Quota:** developer-mode Client IDs have an undocumented daily quota. Running out returns 429
  with a Retry-After of many hours.

## Approaches considered

For the metadata lookups (the user chose the first):

- A second sign-in plus a TypeScript client for Spotify's internal endpoints. Parity with 0.x,
  all in one language, the most work.
- A small Rust helper reusing 0.x's librespot code, started on demand. The least work, but a
  second language.
- Drop both features.

For the core as a whole:

1. **Keep the Rust core as a helper process** next to Electron. It reuses tested code and costs
   about 4–15 MB, but means two languages and an extra IPC layer.
2. **Rewrite the core in TypeScript inside Electron's main process (chosen by the user).** One
   language, one process tree, no helper. The porting effort is larger, but the code is
   mechanical (HTTP calls, JSON, settings).
3. Keep Tauri and only trim Brave (option 1, shipped in 0.2). This saves about 70 MB, against
   about 300 MB for the rewrite.

## Architecture

```
Electron main process (Node, TypeScript)              Renderer (one sandboxed page)
├─ auth: PKCE sign-in, token refresh, token store     ├─ Svelte interface (from 0.x, mostly unchanged)
├─ webapi: Spotify Web API client (port of Rust)      ├─ player: Spotify Web Playback SDK, in the same page
├─ lyrics: LRCLIB client + in-memory cache            ├─ volume: SDK setVolume with the 0.x loudness curve
├─ settings: JSON in ~/.config/lightsound/            └─ media session: metadata + actions → MPRIS
├─ poller: other-device check, adaptive interval
├─ tray, single-instance lock, window state           preload (contextBridge): exposes the same
├─ updater: electron-updater on GitHub Releases       invoke/listen surface the interface used with Tauri
└─ local server 127.0.0.1:<random>: serves the UI     (`window.lightsound.invoke(cmd, args)`, `.listen(event, cb)`)
```

- **Interface:** the Svelte 5 code from 0.x is kept. `src/lib/ipc.ts` keeps its `api` and
  `events` objects, so pages and components don't change; only the transport moves from
  `@tauri-apps/api` to the preload bridge. Command names and argument shapes stay the same, so
  the existing preview mode (`preview.html` with made-up data) and its tests keep working.
- **Player:** the SDK code from 0.x's `player.html` moves into the interface (`src/lib/sdk.ts`).
  It talks to the main process for its token and reports state directly to the interface's
  player store, so there's no HTTP event loop and no hidden page. Renaming the device restarts the
  app under the new name. (The first plan, a second SDK player in the same page, registered the
  name but never became playable; see the plan's Review Focus 5.)
- **Security:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`. The preload
  only forwards whitelisted commands. Content-Security-Policy: scripts from `'self'` and
  `https://sdk.scdn.co`; images from Spotify's image hosts; connections to `'self'` and the
  hosts the SDK needs. The page can't navigate away (`will-navigate` is blocked), and new windows
  open in the system browser.
- **Serving the interface:** a small static server on `127.0.0.1:<random port>`, serving only
  the packaged interface files, as in the spike, because EME needs a secure context. If a custom
  `app://` scheme registered as secure turns out to work with Widevine, it may replace the server
  (builder's call; keep whichever plays).
- **Sign-in and tokens:** PKCE flow ported from Rust (local callback server on port 8989,
  browser opened with `shell.openExternal`). Tokens are encrypted with Electron's `safeStorage`
  (backed by the desktop keyring) and stored in the profile folder.
- **Moving from 0.x:** on first start, read `~/.config/lightsound/settings.json`, which keeps its
  location and format. Read the old keyring entry (service `lightsound`, user `webapi`) once with
  `secret-tool`, and move it into `safeStorage`. If either step fails, the user signs in again.
  The old `~/.cache/lightsound/engine-profile` is deleted.
- **Polling (quota):** the SDK reports this computer's playback, so the poller only exists to
  notice another device playing:
  - every 45 s while the window is visible and nothing plays here;
  - every 60 s while this computer plays;
  - every 5 s for one minute after the user opens the device panel or switches devices;
  - paused while the window is hidden and nothing plays.
  **Budget (my call):** at most about 150 calls an hour during steady use. That counts every Web
  API call the app makes on its own: the poller, the heart check on each new track, the Devices
  panel's refresh (only while it's open), and token refreshes. Calls the user triggers by opening
  pages or searching don't count. All Web API traffic goes through the main process, which
  counts calls per hour (shown in a debug log) so the budget can be checked. The SDK's own
  traffic doesn't use Web API endpoints.
- **Media keys and the GNOME media widget:** Chromium exposes the page's Media Session as MPRIS.
  The interface sets `navigator.mediaSession` metadata and the play, pause, next, previous and
  seek handlers. No native module is needed. The tray keeps Play/Pause, Next, Previous, Show and
  Quit.
- **Metadata (the user's choice):** the 2026 Web API no longer gives developer-mode apps an
  artist's top tracks, and returns nothing (or 403/404) for playlists the user follows but
  doesn't own. 0.x got both through librespot and a second sign-in with Spotify's own desktop
  Client ID (redirect `http://127.0.0.1:8989/login`).
  - 1.0 keeps that optional second sign-in (the "Connect" step in setup) and replaces librespot
    with a small TypeScript client (`metadata/`). It reads the artist record (top tracks) and the
    playlist contents from Spotify's internal "spclient" endpoints, decoding protobuf with a
    hand-written schema for the few fields used.
  - Its tokens are stored and refreshed like the main sign-in.
  - Playback no longer depends on it. Without it, the Artist page hides Popular and those
    playlists show "Connect in Settings to load this playlist".
  - **First task of milestone 2:** prove that an OAuth token from that sign-in is accepted by the
    spclient endpoints. If it isn't (for example if a login5 exchange is needed), report back
    before building the rest.
  - This uses Spotify's internal servers, the same Terms-of-Service grey zone as 0.x.
  - `AuthStatus.streaming` comes to mean "metadata sign-in done". 0.x's librespot credentials
    can't be reused, so 0.x users do this step once more.
- **Single instance:** `app.requestSingleInstanceLock()`; a second launch focuses the window.
- **Updates:** `electron-updater` with the GitHub provider on this public repository (deb
  and rpm). The update button and Settings → About row from 0.x stay; their backend
  becomes `autoUpdater`.

## Look (the user's choice)

The layout of the sections stays as in 0.x (Spotify's arrangement of library, main view, right
panel and player bar). The look changes to match a reference design the user supplied:

- **Backgrounds:** pure black page (`#000000`); panels in near-black `#080808` with large rounded
  corners (about 16 px) and generous padding; no borders.
- **Type:** Poppins, bundled locally like Figtree was. Bold white headings; secondary text
  `#9B9B9B`, tertiary `#5D5D5D`.
- **Search field:** light (`#F1F1F1`) with dark text and a grey placeholder. It's the one light
  element on the page.
- **Controls:** the white round play button with a black icon; secondary icons white. A thin
  navy (`#0C1B6A`) progress line runs along the top edge of the player bar; the volume slider has
  a grey (`#414141`) track and a white knob.
- **Colour accents:**
  - Liked is a red heart (`#F21C2C`).
  - Genre and browse tiles use saturated blocks with white bold labels: magenta `#C30DD2`, red
    `#C71B1B`, purple `#7D25ED`, green `#207C29`, navy `#121F4A`, teal `#35827D`.
  - The brand accent becomes a brighter navy, so focus rings and selected states stay visible on
    black. The violet `#7C5CFF` is retired from the interface; the icon keeps it.
- **How it's built:** the change is done through the design tokens (`tokens.css`) and a few
  component styles, so the layout code stays as it is.

## Packaging

- `electron-builder` builds deb and rpm for x86_64 (no AppImage, see *Non-goals*).
- **Package name `light-sound`, command `lightsound`, version 1.0.0**, so `dnf` and `apt`
  upgrade an installed 0.x in place instead of installing a second app beside it.
- `/usr/bin/lightsound` is a launcher script that unsets `CHROME_DESKTOP` and runs the binary.
  On setups without unprivileged user namespaces, `chrome-sandbox` must be setuid root;
  electron-builder's deb and rpm scripts handle that.
- The icon is the "Wave into light" artwork from 0.3 (`assets/icon.svg`).
- Expected size: about 100 MB installed, against about 25 MB for 0.x. That's the cost of
  carrying Chromium; nobody has to install Brave or Chrome any more.

## Testing

- **Unit tests (vitest):** the Web API client against recorded responses, PKCE and token
  refresh, the settings migration, the poller's schedule, the lyrics client, the update-version
  logic, and the interface tests carried over from 0.x.
- **Type checks:** `svelte-check` and `tsc`.
- **Manual checks on Linux:**
  - It starts sandboxed (zygote processes present, no `--no-sandbox`) from the app menu and from
    a VS Code terminal.
  - Playback, pause, skip, seek, volume, the media keys and the GNOME widget all work.
  - Device rename shows in Spotify's device list.
  - Updating from 0.x keeps you signed in.
  - Idle memory measured with the spike's method.
  - Web API calls counted for one hour.
- **API budget during development:** reuse one running instance for manual checks; launch
  sparingly, since every launch spends quota.

## Delivery

One branch per milestone, merged to `main` locally when tests pass:

1. **Shell:** Electron, castLabs 45.2.1, sandbox, local server, the 0.x interface in preview mode
   through the bridge, packaging, and the launcher script.
2. **Core:** settings and migration, sign-in and tokens, the Web API client, every interface
   command, and lyrics.
3. **Player:** SDK in the page, controls, volume curve, Media Session/MPRIS, tray, single
   instance, device rename, and the poller.
4. **Release:** updater, CI (tests on push, installers on tags), README and docs, the 1.0.0 tag
   and a draft release.

## Left to the builder

- The exact `electron-builder` configuration (rpm/deb scripts and the launcher).
- `app://` versus the loopback server (keep whichever plays with Widevine).
- How the poller's intervals are wired, within the budget above.
- The folder layout inside the repository.
