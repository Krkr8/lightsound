# LightSound on Electron: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild LightSound as a castLabs Electron app: the 0.x Svelte interface and the Spotify
Web Playback SDK in one sandboxed page, a TypeScript core in the main process, deb and rpm
packages, and in-app updates.

**Architecture:**
- **Main process (Node, TypeScript, `electron/`):** sign-in, Web API, metadata, lyrics,
  settings, poller, tray, updater, and a loopback static server for the interface.
- **Preload:** exposes `window.lightsound.invoke(cmd, args)` and `.listen(event, cb)`.
- **Renderer (`src/`):** the 0.x Svelte app, with the SDK running in the same page.
- **Interface code stays as it is.** `src/lib/ipc.ts` keeps its command names and argument
  shapes; only the transport underneath changes.

**Tech Stack:**
- castLabs Electron `v45.2.1+wvcus`; Node 24; TypeScript 6.
- Svelte 5 and Vite 8 (interface); esbuild (main and preload bundles).
- vitest, svelte-check, electron-builder, electron-updater.

**Spec:** `docs/superpowers/specs/2026-12-01-electron-rewrite-design.md` (read it first).

**Behavioural source:** LightSound 0.x, private repo `Krkr8/lightsound-legacy`, a local checkout, **branch `m7-volume-icon`**. "Port X" means: same
behaviour and the same user-facing text, and its Rust/TS tests become vitest tests.

## Global Constraints

- **Sandbox:**
  - `BrowserWindow` uses `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
  - Never pass `--no-sandbox` or `--no-zygote` anywhere: code, launcher, packaging or scripts.
  - Run every manual launch from this environment as `env -u CHROME_DESKTOP …`
    (castlabs/electron-releases#165).
- **Paths:** settings live in `~/.config/lightsound/settings.json`, 0.x format and keys
  (`client_id`, `bitrate`, `normalisation`, `cache_size_mb`, `close_to_tray`, `volume`, `engine`,
  `device_name`). Electron's `userData` is `~/.config/lightsound`.
- **Sign-in:**
  - Redirect URI exactly `http://127.0.0.1:8989/callback`.
  - Metadata sign-in redirect `http://127.0.0.1:8989/login`, using the Spotify desktop Client
    ID that 0.x's librespot sign-in uses.
- **Packaging:**
  - Package name `light-sound`; command `lightsound`; `productName` `LightSound`.
  - App id `io.github.krkr8.lightsound`; version `1.0.0`.
  - Outputs: deb and rpm, x86_64.
- **Launcher:** `/usr/bin/lightsound` is a shell script: `unset CHROME_DESKTOP` then `exec` the
  binary with `"$@"`.
- **Web API budget:** at most ~150 automatic calls an hour during steady use (spec *Polling*).
  Poller intervals:
  - 45 s while visible and idle;
  - 60 s while this computer plays;
  - 5 s for 60 s after the Devices panel opens or playback is transferred;
  - paused while hidden and idle.
- **Look:** the spec's *Look* section's exact colours; Poppins font, bundled through `@fontsource`.
- **Quota while developing:**
  - Don't launch the signed-in app in loops. Interface work uses preview mode
    (`preview.html`, made-up data).
  - Before any batch of real launches, check `GET /me`; on a 429, stop and report.
- **Privacy:**
  - Never commit Client IDs, tokens, names, e-mail addresses or home paths.
  - Committed `.md` files are written for a public reader.
- **Commits:** end every message with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Work on a branch per milestone and
  merge to `main` locally when its tests pass.

## Review Focus

1. **Started from another Electron app's terminal** (`CHROME_DESKTOP` set): the installed app
   still starts sandboxed. Task 4 checks the launcher; Task 18 checks it by hand.
2. **Spotify quota exhausted (429 with a long Retry-After):**
   - The app shows "Spotify is limiting requests until HH:MM" once. It stops automatic calls
     until then and doesn't crash or log the user out.
   - Covered by the Task 8 test `stops automatic calls until Retry-After`, and by the Task 13
     test `poller pauses while rate-limited`.
3. **0.x user upgrading:**
   - Settings are kept and the keyring token is migrated.
   - If migration fails, they get the sign-in screen, not an error.
   - Task 6 test `missing keyring entry falls back to sign-in`.
4. **Token expires while idle for hours:** the SDK's `getOAuthToken` gets a refreshed token, and
   a refresh failure with `invalid_grant` shows the reconnect banner. Task 7 test
   `refresh failure revokes once`.
5. **Rename while playing:** LightSound restarts under the new name (a second SDK player in the
   same page, or a page reload, registers the name but never becomes playable), the restarted
   process keeps the sandbox, and the volume comes back from settings. Tests: `rename_device`
   tests in `electron/commands.test.ts` and `player bar starts at the saved volume`.

---

## Milestone 1: Shell (branch `m1-shell`)

### Task 1: Repository scaffold with the 0.x interface on a neutral transport

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts`,
  `svelte.config.js`, `.gitignore`, `LICENSE` (MIT, "LightSound contributors").
- Copy from legacy `m7-volume-icon`: `src/**`, `index.html`, `preview.html`, `assets/icon.svg`
  and the legacy `src/**/*.test.ts`.
- Create: `src/lib/transport.ts`, `src/lib/transport.test.ts`.
- Modify: `src/lib/ipc.ts`, `src/components/FullScreen.svelte`,
  `src/components/panel/DevicesView.svelte`, `src/components/UpdateButton.svelte`,
  `src/pages/SettingsPage.svelte`, `src/dev/preview.ts`. Each drops `@tauri-apps/*`.

**Interfaces:**
- Produces `src/lib/transport.ts`:
  - `invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>`
  - `listen<T>(event: string, cb: (payload: T) => void): Promise<() => void>`
  - `openExternal(url: string): Promise<void>`
  - `appVersion(): Promise<string>`
  - `setFullscreen(on: boolean): Promise<void>`
  - `installMockTransport(handler: (cmd: string, args: Record<string, unknown>) => Promise<unknown>): { emit(event: string, payload: unknown): void }`
- Routing: use `window.lightsound` when present. Otherwise use the installed mock. With
  neither, reject with `"No backend"`.
- `window.lightsound` shape, declared in `src/global.d.ts`:
  - `invoke(cmd, args): Promise<unknown>`
  - `listen(event, cb): () => void`
  - `openExternal(url): Promise<void>`
  - `version(): Promise<string>`
  - `setFullscreen(on): Promise<void>`

- [ ] **Step 1:** Scaffold `package.json`:
  - `"name": "light-sound"`, `"productName": "LightSound"`, `"version": "1.0.0"`, `"main": "dist-electron/main.cjs"`.
  - Dependencies: `@fontsource/poppins`, `@lucide/svelte`, `electron-updater`.
  - Dev dependencies: `electron` = `github:castlabs/electron-releases#v45.2.1+wvcus`, `esbuild`,
    `electron-builder`, `vite`, `@sveltejs/vite-plugin-svelte`, `svelte`, `svelte-check`,
    `typescript`, `vitest`, `@types/node`.
  - Scripts:
    - `test` = `vitest run`
    - `check` = `svelte-check && tsc -p tsconfig.node.json --noEmit`
    - `build` = `vite build && node build/esbuild.mjs`
    - `start` = `npm run build && electron .`
    - `dist` = `npm run build && electron-builder --linux deb rpm`
  - `postinstall`: `node node_modules/electron/install.js` (npm 11 skips install scripts).
- [ ] **Step 2:** Copy the legacy interface files listed above, and drop `@fontsource-variable/figtree`.
- [ ] **Step 3:** Write the failing `transport.test.ts`, three cases:
  - `uses the preload bridge when present`: invoke and listen route to a fake `window.lightsound`.
  - `falls back to the mock transport`: the handler gets cmd and args, and `emit` reaches a
    listener.
  - `rejects without a backend`.
- [ ] **Step 4:** Implement `transport.ts`. Switch `ipc.ts`, the four components and
  `preview.ts` to it; `preview.ts` uses `installMockTransport` instead of `mockIPC`.
- [ ] **Step 5:** Run `npm test` and `npm run check`. Expected: every legacy interface test plus
  the new ones pass; 0 errors.
- [ ] **Step 6:** `npx vite` then open `/preview.html`. Expected: the 0.x interface with made-up
  data, and no console errors.
- [ ] **Step 7:** Commit `feat: interface on a neutral transport`.

### Task 2: The reference look

**Files:**
- Modify: `src/styles/tokens.css`, `src/styles/base.css`, `src/main.ts` (font import), and the
  component styles named below.
- Create: `src/styles/theme.test.ts`, which parses `tokens.css` and asserts the exact values.

**Interfaces:**
- Produces these CSS tokens, which later tasks only consume:
  - surfaces: `--bg #000000`, `--panel #080808`
  - text: `--text #ffffff`, `--text-2 #9b9b9b`, `--text-3 #5d5d5d`
  - search field: `--search-bg #f1f1f1`, `--search-text #000000`
  - player: `--progress #0c1b6a`, `--slider-track #414141`
  - liked: `--liked #f21c2c`
  - tiles: `--tile-1 #c30dd2`, `--tile-2 #c71b1b`, `--tile-3 #7d25ed`, `--tile-4 #207c29`,
    `--tile-5 #121f4a`, `--tile-6 #35827d`
  - panel corners: `--radius 16px`
  - brand accent: `--accent #3d5afe`, `--accent-hover #5c74ff`, `--accent-ink #ffffff`
  - type: `--font "Poppins", system-ui, sans-serif`

- [ ] **Step 1:** Failing `theme.test.ts`: every token above is present with exactly that value.
- [ ] **Step 2:** Update the tokens and load Poppins weights 400, 500, 600 and 700.
- [ ] **Step 3:** Style changes, all in existing component styles; no layout changes:
  - **TopBar:** the search input uses `--search-bg` and `--search-text`, with a grey
    placeholder and a dark search icon.
  - **PlayerBar:** a 3 px `--progress` line along the top edge, showing the playback position.
  - **Play buttons:** white circles with black icons.
  - **Slider:** volume track `--slider-track`, white knob.
  - **SavedIcon:** filled hearts use `--liked`.
  - **Coloured cards:** Search's browse cards (and any coloured tiles) cycle through
    `--tile-1` to `--tile-6`, with white bold labels.
  - **Panels:** `--panel` with `--radius`.
- [ ] **Step 4:** Run `npm test` and `npm run check`, which must pass. Screenshot the preview
  (Home, album, search, settings) and compare it with the reference description in the spec.
  Save the shots outside the repo.
- [ ] **Step 5:** Commit `feat(ui): reference look`.

### Task 3: Main process, sandboxed window, loopback server and bridge

**Files:**
- Create: `electron/main.ts`, `electron/server.ts`, `electron/bridge.ts`, `electron/preload.ts`,
  `electron/commands.ts` (registry), `build/esbuild.mjs`.
- Tests: `electron/server.test.ts`, `electron/bridge.test.ts`.

**Interfaces:**
- Produces `startServer(root: string): Promise<{ port: number; close(): Promise<void> }>`:
  - Binds `127.0.0.1:0`.
  - Serves only files under `root`; `..` and absolute paths get 404.
  - Sets MIME types for html, js, css, woff2, svg and png.
  - Every response carries `Content-Security-Policy`:
    - `default-src 'self'`
    - `script-src 'self' https://sdk.scdn.co`
    - `connect-src 'self' https://*.spotify.com https://*.scdn.co wss://*.spotify.com wss://*.spotify.com:*`
    - `img-src 'self' data: blob: https://i.scdn.co https://*.scdn.co https://*.spotifycdn.com`
    - `media-src 'self' blob: https://*.scdn.co https://*.spotifycdn.com`
    - `frame-src https://sdk.scdn.co`
    - `style-src 'self' 'unsafe-inline'`
    - `font-src 'self' data:`
- Produces `type Command = (args: Record<string, unknown>, ctx: Ctx) => Promise<unknown>`, and
  `registry: Record<string, Command>` in `commands.ts`.
  - The bridge rejects any command not in `registry` with `Unknown command: <name>`.
  - `Ctx`: `{ emit(event: string, payload: unknown): void; settings: SettingsStore; window: BrowserWindow | null }`.
    `SettingsStore` comes from Task 6; until then, a stub with `get()`.
- **Preload:** exposes exactly the `window.lightsound` shape from Task 1, and nothing else.
- **Main:**
  - `app.setPath('userData', ~/.config/lightsound)` before `ready`.
  - Single-instance lock; a second launch focuses and restores the window.
  - `await components.whenReady()` before loading the page.
  - Window: 1280×800, minimum 900×600, background `#000000`, title `LightSound`.
  - `webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload }`.
  - `will-navigate` and `setWindowOpenHandler` both deny, and send `http(s)` URLs to
    `shell.openExternal`.
  - Production loads `http://127.0.0.1:<port>/index.html`; with `LIGHTSOUND_DEV_URL` set, loads
    that instead.

- [ ] **Step 1:** Failing tests, two files:
  - `server.test.ts`:
    - `serves index.html with the CSP header`
    - `refuses path traversal`, covering `/../package.json` and `/%2e%2e/x`
    - `404 for missing files`
  - `bridge.test.ts`:
    - `dispatches known commands with args and ctx`
    - `rejects unknown commands`
    - `passes command errors through as strings`
- [ ] **Step 2:** Implement server, bridge, commands registry (only `get_settings` for now),
  preload, main and `build/esbuild.mjs`:
  - `electron/main.ts` and `electron/preload.ts` become `dist-electron/*.cjs`.
  - Platform node, external `electron`.
- [ ] **Step 3:** Run `npm test`. Expected: PASS.
- [ ] **Step 4:** Smoke test. `env -u CHROME_DESKTOP npx electron .` with `LIGHTSOUND_DEV_URL`
  pointing at the preview build:
  - The interface shows.
  - `pgrep -af -- '--type=zygote'` lists zygote processes, and no process has `--no-sandbox`.
  - In the page, `typeof process` and `typeof require` are both `undefined`.
- [ ] **Step 5:** Commit `feat: sandboxed Electron shell`.

### Task 4: Packaging and launcher

**Files:**
- Create: `electron-builder.yml`, `build/lightsound.sh` (launcher), `build/after-install.sh`,
  `build/icons/` (generated from `assets/icon.svg`, 16 to 512 px PNG).
- Test: `build/launcher.test.ts`. It runs the launcher with a fake binary and asserts that
  `CHROME_DESKTOP` is unset and the arguments pass through.

**Interfaces:**
- Produces `npm run dist`, which writes `release/light-sound-1.0.0.x86_64.rpm` and
  `release/light-sound_1.0.0_amd64.deb`.
- **electron-builder:**
  - `appId io.github.krkr8.lightsound`, `productName LightSound`, `executableName lightsound`.
  - `electronDist: node_modules/electron/dist`, `electronVersion: 45.2.1` (castLabs binaries,
    not stock).
  - `linux.category Audio`, `linux.packageCategory sound`, `linux.desktop.Name LightSound`.
  - The deb and rpm `afterInstall` script installs the launcher to `/usr/bin/lightsound` and
    sets `chrome-sandbox` to root:root 4755.
  - `publish: github Krkr8/lightsound`.

- [ ] **Step 1:** Write the failing `launcher.test.ts`.
- [ ] **Step 2:** Implement the launcher, the builder config, the after-install script and the
  icons (generated with `magick` from the SVG).
- [ ] **Step 3:** `npm run dist`, then check the result:
  - `rpm -qlpv release/*.rpm | grep -E 'chrome-sandbox|bin/lightsound'` shows both.
  - `rpm -qp --scripts` shows the after-install script.
- [ ] **Step 4:** Run the tests; commit `build: deb and rpm with sandbox-safe launcher`;
  merge `m1-shell` into `main`.

## Milestone 2: Core (branch `m2-core`)

### Task 5: Prove the metadata sign-in (gate)

**Files:**
- Create: `electron/core/metadata/probe.ts`, a dev-only script, not shipped.

- [ ] **Step 1:** Port 0.x's librespot OAuth parameters (Spotify desktop Client ID and scopes,
  from the legacy code that starts librespot's OAuth) into a PKCE sign-in on
  `127.0.0.1:8989/login`.
- [ ] **Step 2:** Have **the user** complete the sign-in once. This is interactive; ask first.
  With the token:
  - `GET https://spclient.wg.spotify.com/metadata/4/artist/<gid>` returns the artist with top
    tracks.
  - `GET https://spclient.wg.spotify.com/playlist/v2/playlist/<id>` returns a playlist the user
    follows but doesn't own.
  - Record which headers were needed.
- [ ] **Step 3:**
  - **If both return 200:** note the request shapes in the probe file's header, and continue.
  - **If not:** stop and report to the user before Task 11.

### Task 6: Settings and migration from 0.x

**Files:**
- Create: `electron/core/settings.ts`, `electron/core/migrate.ts`, plus tests.

**Interfaces:**
- Produces `class SettingsStore`:
  - `get(): Settings`
  - `update(patch: Partial<Settings>): Settings` (atomic write: temp file, then rename)
  - `settingsPath(): string`
- `Settings` has the fields from Global Constraints, with 0.x's defaults.
- Produces `migrateFromLegacy(io: { secretTool(args: string[]): Promise<string | null>; rmrf(p: string): Promise<void> }, tokens: TokenStore): Promise<'migrated' | 'none' | 'failed'>`:
  - Reads keyring item `service lightsound username webapi` once.
  - Stores it in `TokenStore` (Task 7).
  - Deletes `~/.cache/lightsound/engine-profile`.
  - Records `migrated_from_legacy: true` in the settings, so it runs once.

- [ ] **Step 1:** Failing tests:
  - Ported from legacy `settings.rs`: `missing file gives defaults`, `roundtrip`,
    `corrupt file gives defaults`, `partial file fills defaults`.
  - Ported from legacy `settings.rs`: `device names` (`clean_device_name`: trim, empty → null,
    control characters rejected, max 64 characters).
  - `migrates the keyring token once`.
  - `missing keyring entry falls back to sign-in`, which returns `'none'` and leaves no partial
    state.
- [ ] **Step 2:** Implement; port `clean_device_name` as `cleanDeviceName`.
- [ ] **Step 3:** Tests pass; commit `feat(core): settings and migration from 0.x`.

### Task 7: Sign-in and tokens

**Files:**
- Create: `electron/core/auth.ts`, `electron/core/oauth.ts`, `electron/core/tokens.ts`, plus
  tests.

**Interfaces:**
- Produces `class TokenStore`:
  - `load(kind: 'webapi' | 'metadata'): Token | null`
  - `save(kind, t: Token): void`
  - `clear(kind?): void`
  - Storage: encrypted with `safeStorage` in `userData/tokens.bin`.
  - In tests: an injected cipher.
- `Token = { access: string; refresh: string; expiresAt: number; scopes: string[] }`
  (the 0.x shape, camelCase).
- Produces `signIn(opts: { clientId: string; scopes: string[]; redirectPath: '/callback' | '/login'; open(url: string): Promise<void>; cancel: AbortSignal }): Promise<Token>`.
  - PKCE flow ported from `oauth.rs` and `webapi/auth.rs`.
  - Same scopes as 0.x, plus the SDK scopes.
- Produces `class Auth`:
  - `accessToken(kind): Promise<string>`: refreshes 60 s before expiry; concurrent callers share
    one refresh.
  - `onRevoked(cb)`: on `invalid_grant`, clears the token and emits `auth-revoked` once.

- [ ] **Step 1:** Failing tests:
  - Ported from `oauth.rs` and `auth.rs`: PKCE verifier and challenge, `invalid_grant` maps to
    revoked, refresh keeps the old refresh token when none is returned, `port busy` error,
    `cancel frees the port`.
  - `concurrent callers share one refresh`.
  - `refresh failure revokes once`.
- [ ] **Step 2:** Implement with `node:http` and `fetch`.
- [ ] **Step 3:** Tests pass; commit `feat(core): sign-in and token refresh`.

### Task 8: Web API client and call budget

**Files:**
- Create: `electron/core/webapi.ts`, `electron/core/models.ts`, `electron/core/budget.ts`, plus
  tests. Use recorded JSON fixtures under `electron/core/fixtures/`, taken from the legacy
  model tests.

**Interfaces:**
- Produces `class WebApi` with the same method list as legacy `webapi/mod.rs`:
  `me`, `myPlaylists`, `playlist`, `playlistItems`, `search`, `savedTracks`, `savedAlbums`,
  `followedArtists`, `album`, `albumTracks`, `artist`, `artistAlbums`, `recentlyPlayed`,
  `topArtists`, `topTracks`, `queue`, `addToQueue`, `devices`, `transferPlayback`,
  `libraryContains`, `saveToLibrary`, `removeFromLibrary`, `currentPlayback`, `playOn`,
  `pauseOn`, `nextOn`, `previousOn`, `seekOn`, `volumeOn`, `shuffleOn`, `repeatOn`,
  `createPlaylist`, `addToPlaylist`.
  - Every request takes `{ automatic?: boolean }`.
  - The legacy helpers come along: `chunksOf40`, `playBody`, `withDevice`, `volumePercent`,
    `retryAfterSecs`, `fillAlbum`.
- Produces `class Budget`:
  - `record(automatic: boolean, at: number)`
  - `perHour(now): { automatic: number; user: number }`
  - `blockedUntil: number | null`
  - On a 429 with Retry-After over 60 s, it sets `blockedUntil`, emits `rate-limited`
    `{ until }`, and rejects automatic calls until then with `RateLimited`.

- [ ] **Step 1:** Failing tests:
  - All of legacy `webapi/mod.rs` and `models.rs`'s tests, ported.
  - `counts automatic and user calls per hour`.
  - `stops automatic calls until Retry-After`.
  - `user calls still go through while rate-limited, and surface the 429 message`.
- [ ] **Step 2:** Implement with `fetch` and a base URL injectable for tests.
- [ ] **Step 3:** Tests pass; commit `feat(core): Web API client with call budget`.

### Task 9: Commands

**Files:**
- Modify: `electron/commands.ts`.
- Create: `electron/core/target.ts`, plus tests.

**Interfaces:**
- Consumes: Tasks 6–8, and later Task 11 for `artist_top_tracks` and `playlist_tracks`.
- Produces every command in `src/lib/ipc.ts`'s `api`, same names and argument shapes:
  - Commands about the local player emit `engine-command` to the renderer, with
    `{ op: 'toggle' | 'next' | 'prev' | 'seek' | 'volume', value?: number }`, when the target is
    this computer's SDK device. That costs no Web API call. Otherwise they use the Web API on the
    active device.
  - `play_context`, `play_tracks`, `set_shuffle` and `set_repeat` always use the Web API, aimed
    at the SDK device.
  - New `engine_ready({ deviceId })` and `engine_gone()`, called by the renderer.
  - New `access_token()`, which returns the Web API token for the SDK.
  - `auth_status`: `streaming` means "metadata sign-in done"; `streamingSaved` likewise;
    `needsReconnect` means the Web API token is missing the SDK scopes.
  - `connect_playback` runs the metadata sign-in (Task 7, `/login`).
  - `rename_device({ name })` stores `cleanDeviceName(name)` and emits `device-renamed`
    `{ name }`, with the effective name (`LightSound` when unset). The renderer recreates the
    SDK player (Task 12).
  - `update_settings` drops the `engine` field; there's one engine now.
- Port `choose_target` and `is_own_device` from legacy `commands.rs`, with their tests.

- [ ] **Step 1:** Failing tests: the ported `choose_target` and `is_own_device` tests;
  `local controls go to the renderer`; `remote controls use the Web API on the active device`;
  `every api command in ipc.ts has a registry entry` (parse `ipc.ts` for the `invoke` names).
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Tests pass; commit `feat(core): commands`.

### Task 10: Lyrics

- Port legacy `lyrics.rs` to `electron/core/lyrics.ts` with its tests:
  - User-Agent `LightSound/<version> (https://github.com/Krkr8/lightsound)`.
  - Exact lookup, then search fallback within 3 s.
  - Cache of 500.
- Command `lyrics`. Commit `feat(core): lyrics`.

### Task 11: Metadata client

**Files:**
- Create: `electron/core/metadata/client.ts`, `electron/core/metadata/proto.ts` (a minimal
  protobuf reader: varint, length-delimited, fixed32/64), plus tests with captured binary
  fixtures from Task 5.

**Interfaces:**
- Produces `artistTopTracks(id: string): Promise<Track[]>` and
  `playlistTracks(id: string, offset: number, limit: number): Promise<Paging<Track>>`, mapped to
  the same `Track` model as the Web API.
- Base-62 ⇄ gid conversion, ported from legacy `player/meta.rs`.
- `playlist_tracks` keeps 0.x's decision logic (`playlist_source`, ported with its test): Web API
  first; this client on an empty first page or 403/404.

- [ ] **Step 1:** Failing tests: `decodes artist top tracks fixture`;
  `decodes playlist fixture with paging`; `id ⇄ gid roundtrip`; ported `playlist_source` tests.
- [ ] **Step 2:** Implement. Tests pass; commit `feat(core): metadata client`; merge `m2-core`.

## Milestone 3: Player (branch `m3-player`)

### Task 12: SDK in the page

**Files:**
- Create: `src/lib/sdk.ts`, `src/lib/sdkState.ts` (pure mapping), plus tests.
- Modify: `src/lib/engine.svelte.ts` (its status now comes from the SDK) and `src/App.svelte`
  (start the SDK when the app is ready).

**Interfaces:**
- Produces `sdkStateToPlayerState(s: SdkState, nowMs: number, volume: number): PlayerState`,
  ported from legacy `engine/mod.rs` with its tests.
- Produces `class SdkPlayer`:
  - `start(name: string, volume: number)`
  - `rename(name: string)`: disconnect, then a new player under the new name, keeping the volume.
  - `apply(cmd: EngineCommand)`
  - `setSliderVolume(v: number)`: gain = `(v / 65535) ** 1.66`, as in legacy `slider_gain`.
  - `stop()`
- Loads `https://sdk.scdn.co/spotify-player.js` once. Reports `engine_ready`, `engine_gone` and
  state to the player store.

- Interface copy that no longer applies goes:
  - In Settings, the "Playback engine" choice and its restart notice.
  - In Onboarding and in the engine status messages, every mention of installing Brave, Chrome
    or Widevine: the app carries its own.
  - The setup's "Connect playback" step becomes "Connect artist and playlist details
    (optional)", with a Skip button.
- [ ] **Step 1:** Failing tests:
  - Ported `sdk_state_to_player_state` and `slider_gain` tests.
  - `rename recreates the player with the new name and keeps volume`, using a fake
    `Spotify.Player`. (Superseded in Task 17: a rename restarts the app; see Review Focus 5.)
  - `apply maps engine commands to SDK calls`.
- [ ] **Step 2:** Implement. Tests pass; commit `feat(player): Spotify SDK in the window`.

### Task 13: Poller

**Files:**
- Create: `electron/core/poller.ts`, plus tests.

**Interfaces:**
- Produces `nextPollDelay(s: { visible: boolean; localPlaying: boolean; burstUntil: number; blockedUntil: number | null; now: number }): number | null`:
  - `null` means paused.
  - The intervals from Global Constraints.
- Produces `class Poller` with `start()`, `burst()` (called by `devices` and
  `transfer_playback`), `setVisible(v)` and `setLocalPlaying(v)`.
  - It emits `player-state` for remote devices, ported from legacy `start_poller`.
- `DevicesView.svelte`: its 10 s self-poll is removed; it asks `devices` once on open, and the
  poller bursts.

- [ ] **Step 1:** Failing tests: one per interval rule; `poller pauses while rate-limited`;
  `remote device state replaces local state, and local returns when remote stops`.
- [ ] **Step 2:** Implement. Tests pass; commit `feat(core): adaptive poller`.

### Task 14: Media keys, tray and window behaviour

**Files:**
- Create: `src/lib/mediaSession.ts` (set metadata and handlers from the player store, plus
  tests), `electron/tray.ts`.
- Modify: `electron/main.ts` (close to tray).

**Behaviour:**
- **Media Session:**
  - Title, artist, album and artwork from the player state.
  - Handlers for `play`, `pause`, `nexttrack`, `previoustrack` and `seekto`.
  - On Linux these appear as MPRIS automatically.
- **Tray:** port legacy `tray.rs`. Items: Play/Pause, Next, Previous, `Show LightSound`, Quit.
  Clicking the icon shows the window.
- **Close to tray:** with `close_to_tray` on, closing the window hides it; otherwise it quits.

- [ ] **Step 1:** Failing tests: `media session mirrors the player state`;
  `handlers call the player actions`; ported `tray_action` mapping test.
- [ ] **Step 2:** Implement. Tests pass.
- [ ] **Step 3:** Manual check (one signed-in launch):
  - Media keys and the GNOME media widget control playback.
  - The tray works.
  - A second launch focuses the window.
- [ ] **Step 4:** Commit `feat: media keys, tray, close to tray`; merge `m3-player`.

## Milestone 4: Release (branch `m4-release`)

### Task 15: Updater

**Files:**
- Create: `electron/core/updater.ts`, plus tests.

**Interfaces:**
- Produces commands `check_update` (returns legacy `UpdateInfo`) and `install_update` (emits
  `update-progress` `{ stage, downloaded, total }`; on success `quitAndInstall`):
  - `UpdateInfo` = `{ current, latest, available, notes, pageUrl, kind, canInstall }`.
  - `kind`: `'deb'` or `'rpm'`, from electron-updater's detected package type.
- Keep legacy `updateLabel` and `isBusy` and their tests.
- Check timing: first check after 8 s, then every 6 h, unchanged.

- [ ] **Step 1:** Failing tests: `maps electron-updater info to UpdateInfo`;
  `progress events map to stages`; `dev build (not packaged) cannot install`.
- [ ] **Step 2:** Implement. Tests pass; commit `feat: updates through electron-updater`.

### Task 16: CI, docs and tools

**Files:**
- Create: `.github/workflows/ci.yml` (npm ci, test, check on push and pull request) and
  `.github/workflows/release.yml` (on `v*` tags: build deb and rpm, publish a draft GitHub
  release with `latest-linux.yml`).
- Create: `README.md`, `docs/architecture.md`, `CONTRIBUTING.md`, `THIRD-PARTY-NOTICES.md`
  (castLabs Electron and Widevine terms, Poppins OFL, Lucide ISC, Svelte MIT),
  `tools/measure-memory.py` (from the spike's `mem2.py`, without personal paths).
- Docs are written for a public reader. Rewrite them from the 0.x docs, with the new
  architecture, setup and privacy sections (the app now talks to Spotify, LRCLIB and GitHub).

- [ ] **Step 1:** Write them; run `npm test` and `npm run check`; commit
  `docs: README, architecture, CI`.

### Task 17: Verification and release

- [ ] **Step 1:** `npm run dist`; install the rpm (ask the user for sudo).
- [ ] **Step 2:** Check that the install upgrades over `light-sound` 0.1.0 and the settings
  remain. Launch from the app menu and from a terminal with `CHROME_DESKTOP` set: both start
  sandboxed.
- [ ] **Step 3:** **With the user's OK** (it plays on their account), one session covering:
  - playback, pause, skip, seek, volume and scroll volume;
  - the heart, device rename (shows in Spotify's list), lyrics, and the media keys;
  - the Popular tracks section and a followed playlist (metadata).
- [ ] **Step 4:** `tools/measure-memory.py` idle, 3 runs, sandboxed. Record against the target
  of 420 MB; report to the user if it's above.
- [ ] **Step 5:** One hour of normal use. The budget log's automatic calls should be 150 or
  fewer. Report the number.
- [ ] **Step 6:** Merge `m4-release`. With the user's go-ahead: push `main` to
  `Krkr8/lightsound`, tag `v1.0.0`, and let CI produce the draft release.
