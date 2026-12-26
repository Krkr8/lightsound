# Fixes and additions after the 1.4.0 review

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`)
> syntax for tracking.

**Goal:** Fix the bugs found in the 1.4.0 review and add the features people used to Spotify's own
app will look for.

**Architecture:** Five phases, one branch and one pull request each, stacked in this order. The
rules live in `core/` (both apps run them); `electron/` and `src-tauri/` only add what a page or
`core/` can't do. The page tests of phase 2 run the preview, so later phases can be tested without
a Spotify account.

**Tech Stack:** Svelte 5, TypeScript, vitest, castLabs Electron (Linux), Tauri 2 (Windows).

**Spec:** [`docs/superpowers/specs/2026-12-26-review.md`](../specs/2026-12-26-review.md). Ids in
brackets, such as [b-copy], are the findings there.

## Global Constraints

- Never add `--no-sandbox` or `--no-zygote` anywhere: code, launcher, packaging or scripts.
- `core/` imports nothing from Node, Electron or Tauri (a test enforces it).
- Automatic Web API calls stay under about 150 an hour. New background calls go through `Budget`
  with `automatic: true`.
- No new runtime dependencies. Development dependencies only if they clearly pay for themselves.
- Interface text is short and plain, in sentence case, in English.
- Never commit Client IDs, tokens or anything from a real account.
- `npm test`, `npm run check` and (from phase 2) `npm run test:ui` pass at the end of every task.
- Signed-in launches are few: one Client ID was blocked for 9.5 hours after about 25 in a morning.
  Everything that can be checked with the preview is checked there.
- Versions aren't raised here: releasing stays a separate, manual step.

## Review Focus

1. A list whose later pages fail halfway through "load everything" (offline, limited): the songs
   already there stay, the page says how many it searched, and nothing loops. Pinned in 2.2.
2. The same song twice in a playlist: "Remove from this playlist" must not take both without
   saying so. Pinned in 3.2.
3. A playlist changed on another device between opening the page and removing or moving a song: the
   change must hit the song that was clicked. Pinned in 3.2 (`snapshot_id`).
4. A limit saved on disk with a wrong clock: the app must not stay blocked for days. Pinned in 4.1.
5. A remembered song when a phone is playing: the phone's song wins. Pinned in 4.2.

---

## Phase 1: small repairs (branch `small-repairs`)

### Task 1.1: Time limits [r-timeout]

**Files:** `core/webapi.ts`, `core/auth.ts`, `core/metadata/client.ts`, `src-tauri/src/tokens.rs`; tests next to them.

**Produces:** `REQUEST_MS = 15_000` in `core/webapi.ts` and `core/metadata/client.ts`; `TOKEN_MS = 30_000` in `core/auth.ts`.

- [x] Tests: every request passes an `AbortSignal`; a request that never answers rejects as `network`, and a
  read is tried once more on a fresh connection; a stuck token refresh rejects and the next caller starts a new one.
- [x] Pass `signal: AbortSignal.timeout(…)` to each `fetch`. Tokens get 30 s: an answer that is thrown away may hold the
  only copy of the new refresh token. Rust: `reqwest::Client::builder().timeout(30 s)`.

### Task 1.2: The Windows sign-in listener [r-signin]

**Files:** `src-tauri/src/signin.rs`, `src-tauri/Cargo.toml` (tokio `rt`).

- [x] Test `a_silent_connection_does_not_block_the_answer`: connect and say nothing, then send the callback on a second
  connection; the code arrives within a second.
- [x] Handle each connection in a `JoinSet` task; one that sends no request line within 5 s is dropped.

### Task 1.3: Electron 45.5.0 and dependencies [s-electron, s-deps]

**Files:** `package.json`, `package-lock.json`, `electron-builder.yml`, `src-tauri/Cargo.lock`, `docs/architecture.md`.

- [x] Raise castLabs Electron to `v45.5.0+wvcus`, run `npm audit fix`, `cargo update -p serde_json`.
- [x] Check with the real account: Widevine loads and a song plays.

### Task 1.4: The setup screen [b-copy, b-setup]

**Files:** `electron/security.ts`, `src/components/Onboarding.svelte`, `src/lib/ui` tests.

- [x] Test: `allowPermission("clipboard-sanitized-write", app, app)` is true and false for any other origin.
- [x] Name both boxes ("Web API" and "Web Playback SDK"); the dashboard address and the setup guide are buttons that open
  the browser; a failed copy says "Couldn't copy. Select the address and copy it by hand."

### Task 1.5: "Recently added" in playlists [b-added]

**Files:** `core/models.ts`, `core/commands.ts`, `core/metadata/client.ts`, `src/lib/ipc.ts`, `src/lib/saved.ts`, `src/pages/PlaylistPage.svelte`.

**Produces:** `type PlaylistTrack = Track & { added_at: string | null }`; `playlist_tracks` returns `Paging<PlaylistTrack>`
from both routes (metadata: item field 2, attribute field 2, milliseconds).

- [x] Tests: both routes keep the date; sorting by "added" puts the newest first.
- [x] The page shows the "Date added" column when any song has a date. `FORMAT` in `saved.ts` becomes 2.

### Task 1.6: Errors in plain words [b-errors]

**Files:** `core/webapi.ts`, `core/limitText.ts` (new; `limitMessage(until: number): string`), `src/lib/rateLimit.ts`, `src/lib/saved.ts`, `src/pages/PlaylistPage.svelte`.

- [x] Tests, exact texts: 404 with `NO_ACTIVE_DEVICE` → "No Spotify device is active. Start a song here or open Spotify on
  another device."; 403 with "Restriction violated" → "Spotify doesn't allow that right now."; 5xx → "Spotify has a problem
  right now (503). Try again in a moment."; other JSON errors → "Spotify said: <message> (404)"; a limit →
  "Spotify is limiting requests until 23:10"; no connection → "Couldn't reach Spotify. Check your internet connection."
- [x] `isOffline(e: unknown): boolean` replaces the two searches for "Network error".

### Task 1.7: Home, devices, stale data, sliders [b-chips, b-devices, b-stale, a-sliders]

**Files:** `src/pages/HomePage.svelte`, `src/components/panel/DevicesView.svelte`, `src/lib/library.svelte.ts`, `src/lib/home.svelte.ts`, `src/App.svelte`, `src/components/Slider.svelte` and its users, `src/lib/format.ts`.

**Produces:** `library.freshen(): void` (loads again when the last load is over 30 minutes old); `Slider` prop
`says?: (v: number) => string`; `spokenTime(ms: number): string`.

- [x] Remove the two chips from Home.
- [x] The device list is read again when the window gets the focus (at most every 5 s) and by a "Look again" button.
- [x] `library.freshen()` runs when the page becomes visible; Home's top lists are read again after their 12 hours.
- [x] Sliders say "61 percent" and "1 minute 29 seconds of 2 minutes 22 seconds".

### Task 1.8: Library calls [b-library]

**Files:** `core/webapi.ts`.

- [x] Test: `PUT` and `DELETE /me/library` carry `uris` in the address, 40 at a time, and have no body.
- [x] Check with the real account, on a playlist made for it.

---

## Phase 2: page tests and lists (branch `lists-and-page-tests`)

### Task 2.1: Page tests [p-ui, p-ci]

**Files:** `tests/ui/browser.ts`, `tests/ui/*.test.ts`, `vitest.ui.config.ts`, `package.json` (`test:ui`), `.github/workflows/ci.yml`, `CONTRIBUTING.md`.

**Produces:** `open(query?: string): Promise<Page>` with `click`, `rightClick`, `type`, `press`, `text`, `count`, `until`,
`eval`, `calls()` (what the page asked the backend for) and `close`.

- [x] A small DevTools client over Node's own `WebSocket` drives an installed Chromium or Chrome (`CHROME_PATH`, the usual
  names, Playwright's cache). No browser is downloaded and nothing new is installed except `axe-core`.
- [x] First tests: every page opens without a console error; axe finds nothing serious on seven pages.
- [x] CI: `npm run build`, `npm run test:ui`, the measuring script's tests, and `cargo clippy` on Windows.

### Task 2.2: Search and sort whole lists [b-search]

**Files:** `src/lib/songList.svelte.ts` (new), `src/pages/LikedPage.svelte`, `src/pages/PlaylistPage.svelte`.

**Produces:** `class SongList<T>` with `items`, `total`, `complete`, `loading`, `error`, `more()`, `all()`, `start()`,
`restart()`; `load(offset)` is passed in. `all()` loads page after page and stops at the first error.

- [x] Tests: `all()` ends at the last page; an error keeps what is there and a second `all()` goes on from there; a
  restart drops answers on their way.
- [x] Typing in the search box or picking a sort order that needs every song calls `all()`; until then the page says
  "Searched 150 of 474 songs…".
- [x] A list that has loaded completely is kept whole (up to 2,000 songs), so the next search costs one request.

### Task 2.3: Play what the page shows [b-order, b-liked]

**Files:** `core/playList.ts` (new), `core/commands.ts`, `src/lib/ipc.ts`, both list pages.

**Produces:** `around(uris: string[], start: string | null, shuffle: boolean, max = 100): string[]`; command
`play_liked { startUri, uris }`; `play_tracks` cuts lists over 100 with `around`.

- [x] Tests: a short list is unchanged; a long one keeps 19 songs before the chosen one; near the end it is still 100 long;
  with shuffle on it is the chosen song and 99 random ones.
- [x] Liked Songs start as `spotify:user:<id>:collection`; if Spotify refuses, as a list. (A real account plays it, starts at
  the song asked for, goes on in order and reports that address as the context.)
- [x] A sorted or searched list is sent as a list, the untouched playlist as itself.

### Task 2.4: Know what is playing [b-pause]

**Files:** `core/models.ts`, `core/commands.ts`, `core/poller.ts`, `src/lib/sdkState.ts`, `src/lib/nowFrom.ts` (new), list, album and artist pages, `QueueView.svelte`, `LibraryList.svelte`, `src/dev/preview.ts`.

**Produces:** `PlayerState.contextUri: string | null`; `play_tracks { from?: string }` names the page a plain list came
from; `isFrom(state, uri): boolean`; `contextName(uri): string | null`.

- [x] Tests: both sources fill `contextUri`; a plain list started from a page counts as that page while one of its songs plays.
- [x] A page shows Pause only while it is what plays. The queue heading names the playlist, album, artist or Liked Songs.
  The library marks the item that is playing.

### Task 2.5: Back [b-back]

**Files:** `src/lib/router.svelte.ts`, `src/lib/keepScroll.ts` (new), `src/App.svelte`, list and search pages.

**Produces:** `router.entry: { route: Route; scroll: number; kept: Map<string, unknown> }`; entries more than 10 steps away
drop `kept`.

- [x] Tests: Back finds the same entry; a new visit starts empty; far entries are emptied.
- [x] Page test: scroll Liked Songs, open an artist, go back: same position, no new request. Search: no second request.

### Task 2.6: Keyboard and screen readers in lists [a-tabs, a-search]

**Files:** `src/components/TrackTable.svelte`, `ArtistLinks.svelte`, `ResultRow.svelte`, `src/pages/SearchPage.svelte`, `src/lib/tooltip.ts`.

- [x] A song list is one Tab stop; ArrowUp/Down, Home, End, PageUp/Down move between songs (also outside the rendered
  rows), Tab then reaches the buttons of that song only.
- [x] Search rows are a list; the artist links aren't inside the row's button. The tooltip has a role only while it shows.
- [x] Page tests: 17 songs take at most 8 Tab stops; axe is clean on Search.

---

## Phase 3: playlists and menus (branch `playlists-and-menus`)

### Task 3.1: Commands [m-playlists]

**Files:** `core/webapi.ts`, `core/commands.ts`, `src/lib/ipc.ts`, `src/dev/preview.ts`.

**Produces:** `edit_playlist { id, name, description }` (`PUT /playlists/{id}`), `remove_from_playlist { id, uris, snapshotId }`
(`DELETE /playlists/{id}/items`, body `{ items: [{ uri }], snapshot_id }`, 100 at a time) and
`move_in_playlist { id, from, to, snapshotId }` (`PUT /playlists/{id}/items`); the last two return the new snapshot id.

- [x] Tests for paths, bodies and chunks.
- [x] Checked with a real account on 2026-12-26: all three work. Removing a song takes out every copy of it, also when
  `positions` names one. An empty description is ignored; a single space clears it.

### Task 3.2: The playlist page [m-playlists, m-follow]

**Files:** `src/pages/PlaylistPage.svelte`, `src/components/EditPlaylistDialog.svelte` (new), `src/lib/playlistEdit.svelte.ts` (new), `src/lib/library.svelte.ts`, `src/lib/songList.svelte.ts`.

- [x] Own playlists: "…" with Edit details, Copy link, Delete (asks first). Clicking the title opens the same dialog.
- [x] Other people's: the save button of the album page.
- [x] A song's menu gets "Remove from this playlist". When the song is in the list more than once, the entry says so before
  the click: "Remove from this playlist (all 2 copies)".
- [x] Songs can be dragged into another place while the order is "Custom order" and nothing is searched for; Alt+ArrowUp/Down does the same.

### Task 3.3: Song menu and picker [m-add]

**Files:** `src/lib/actions.ts`, `src/lib/addMenu.svelte.ts`, `src/components/AddMenu.svelte`.

- [x] "Add to playlist…" for every song, liked or not. The picker's "Liked Songs" row shows whether it is liked.
- [x] Own playlists whose songs are known and that hold the song say "Already added"; a click asks before adding again.

### Task 3.4: Menus for everything else, and links [m-menus, m-links]

**Files:** `src/lib/itemMenu.ts` (new), `Card.svelte`, `LibraryList.svelte`, `src/lib/links.ts` (new), `TopBar.svelte`, `core/webapi.ts` (`track`), `electron/main.ts`, `electron-builder.yml`, `SettingsPage.svelte`.

**Produces:** `parseLink(text: string): { kind: "track" | "album" | "artist" | "playlist"; id: string } | null`;
`webLink(uri: string): string`.

- [x] Albums, artists and playlists: Play, Add to queue (albums and playlists up to 50 songs), Save or Remove, Copy link. Songs get Copy link.
- [x] A Spotify link pasted into the search box opens what it points to.
- [x] Linux: "Open Spotify links in LightSound" in Settings; links reach the running app. Windows isn't part of this.

### Task 3.5: Several songs at once [m-select]

**Files:** `src/lib/selection.ts` (new), `src/components/TrackTable.svelte`, `src/lib/actions.ts`.

**Produces:** `select(sel: Selection, i: number, keys: { ctrl: boolean; shift: boolean }): Selection`.

- [x] Ctrl and Shift click, Ctrl+A, Escape. The menu then works on all of them: queue (up to 50), playlist, like, remove.

---

## Phase 4: running for days (branch `long-running`)

### Task 4.1: Respect a long limit [r-limit]

**Files:** `core/budget.ts`, `core/webapi.ts`, `core/settings.ts`, `electron/main.ts`, `src/platform/tauri.ts`, `src/lib/saved.ts`.

**Produces:** `Budget.block(until, group?)`, `Budget.blocked(group): number | null`; setting `limits: Record<string, number>`.

- [x] Limits belong to a group of addresses (`me/tracks`, `playlists`, …), as Spotify counts them in buckets. While one is
  blocked, its requests are refused here; automatic ones all rest.
- [x] Limits survive a restart; one more than 48 hours ahead is ignored.
- [x] A wait of up to 60 s is waited out in full, with a message from 10 s. `QUOTA_EXCEEDED` isn't retried.
- [x] Saved answers are shown while limited, however old.

### Task 4.2: Pick up where you left off [m-resume]

**Files:** `src/lib/resume.ts` (new), `core/commands.ts` (`resume`), `src/App.svelte`, `src/lib/ui.svelte.ts`, `electron/main.ts`, `core/settings.ts`.

- [x] The last song comes back paused, with its playlist and position; Play goes on from there. A device that is playing wins.
- [x] The right panel, its tab, and List or Compact are remembered; on Linux the window's size and place too.

### Task 4.3: Say what is wrong [r-logs, r-keyring, r-config]

**Files:** `core/report.ts` (new), `core/bridge.ts`, `core/commands.ts`, `electron/tokens.ts`, `electron/configDir.ts` (new), `SettingsPage.svelte`, `Onboarding.svelte`.

- [x] "Copy details for a bug report": version, system, requests per hour, limits and the last 50 errors, without tokens, ids or names. A test feeds it secrets.
- [x] Without a keyring, setup and Settings say that the sign-in won't be remembered.
- [x] One folder for everything (`$XDG_CONFIG_HOME/lightsound`); an existing sign-in moves once.

### Task 4.4: Tray, start with the computer, old settings [m-tray, p-old]

**Files:** `electron/tray.ts`, `electron/autostart.ts` (new), `src-tauri/src/tray.rs`, `core/settings.ts`.

- [x] The tray's tooltip and the top of its menu show the song. Linux: "Start with the computer", hidden in the tray.
- [x] `bitrate`, `normalisation`, `cache_size_mb` and `engine` go.

### Task 4.5: Full screen, episodes, formats [m-full, m-podcasts, m-language]

**Files:** `FullScreen.svelte`, `src/components/LyricsView.svelte` (from `LyricsPage.svelte`), `core/models.ts`, `src/lib/format.ts`.

- [x] Full screen has lyrics, like and volume.
- [x] Podcast episodes show in playlists, the queue and the player bar (title, podcast, cover).
- [x] Dates and numbers follow the computer's region, still in English.

---

## Phase 5: trust and releases (branch `trust`)

### Task 5.1: Signed Linux updates [s-linux]

**Files:** `core/minisign.ts` (new, pure), `electron/verifyUpdate.ts` (new), `electron/updater-backend.ts`, `.github/workflows/release.yml`.

**Produces:** `verifyMinisign(digest, signature, publicKey, ed25519): { file, version }`, which throws when the signature doesn't match.

- [x] The release job signs the deb and rpm with the key that already signs the Windows files (`tauri signer sign`); the
  app checks the `.sig` against the public key in `tauri.conf.json` before it installs. No new key or secret.
- [x] Tests: a signature made with a throwaway key; a changed byte, a wrong key and a missing `.sig` are refused. Check
  against the published 1.4.0 Windows signature.

### Task 5.2: Tighter shell and release job [s-frame, s-actions]

**Files:** `electron/main.ts`, `electron/security.ts`, `electron-builder.yml`, both workflows, `.github/dependabot.yml`.

- [x] Commands are accepted only from the main frame. Unused Electron features ("fuses") are off.
- [x] Outside actions are pinned to a commit; Dependabot keeps npm, cargo and actions current.

### Task 5.3: The project page [p-page]

**Files:** `README.md`, `docs/screenshot.webp`, `.github/ISSUE_TEMPLATE/bug.yml`.

- [x] A picture of the preview, a bug form that asks for the copied details, and texts that match Spotify's December rules.

---

## Not in these phases

- **A package repository or a Windows certificate** [p-install]: needs an account or money, so it is the owner's decision.
- **Translations** [m-language] and **a podcast library** [m-podcasts]: projects of their own.
- **Windows:** `spotify:` links, starting with the computer and the window's place. They need Tauri plugins that should be
  tried on a real PC first.
- **Dragging songs onto a playlist in the library:** the picker covers it.
- **A linter:** the type checks run in CI; clippy joins them for Rust.
