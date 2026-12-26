# How LightSound works

LightSound is an [Electron](https://www.electronjs.org) app, built on the
[castLabs](https://github.com/castlabs/electron-releases) release (45.5.0, Chromium 156), which
ships Widevine. The interface is a [Svelte 5](https://svelte.dev) web app. Spotify's Web Playback
SDK runs in the same page, so one Chromium shows the interface and plays the music. The main
process, written in TypeScript, does everything else: sign-in, talking to Spotify, polling,
media keys, the tray icon and updates.

That is the Linux app. The Windows app runs the same interface and the same `core/` code in a
Tauri window instead; [Windows](#windows) says what differs.

```
┌─ Main process (Node, electron/) ─────────┐        ┌─ Renderer (one sandboxed page) ─────┐
│ auth, tokens, Web API client, lyrics,    │ ◀────▶ │ Svelte interface (src/)             │
│ poller, settings, tray, updater          │ bridge │ Web Playback SDK (src/lib/sdk.ts)   │
│ static server on 127.0.0.1:18989         │        │ Media Session (media keys, MPRIS)   │
└───────┬───────────────┬──────────────┬───┘        └───────────────┬─────────────────────┘
        │ HTTPS         │ HTTPS        │ HTTPS                      │ HTTPS, websocket
        ▼               ▼              ▼                            ▼
 Spotify Web API     LRCLIB      GitHub Releases          Spotify (SDK script, audio)
```

## The two halves

- **Interface (`src/`).** Pages, the player bar, the side panels and dialogs. It never talks to
  the Web API directly: every action is a command (`src/lib/ipc.ts` lists them all), and the
  main process pushes updates back as events. In a plain browser, `preview.html` swaps the
  transport for made-up data.
- **Main process (`electron/` and `core/`).** `electron/main.ts` wires everything up at
  startup. `core/commands.ts` holds the command registry, `core/bridge.ts` dispatches calls
  to it, and `preload.ts` exposes
  `window.lightsound.invoke` and `.listen` to the page, and nothing else.

`core/` holds everything that doesn't need Node or Electron (a test enforces it), so the
Windows build can run the same code in its page; `electron/` adds what Linux needs on top.

| Module | Job |
|---|---|
| `core/webapi.ts` | Spotify Web API client: requests, retries, response models. |
| `core/auth.ts`, `core/oauth.ts` | Token refresh, scopes, authorize URLs and callback parsing (shared). |
| `electron/signIn.ts`, `electron/oauthServer.ts` | PKCE sign-in and the one-shot local callback server (Linux). |
| `electron/tokens.ts` | Token store, encrypted with the desktop keyring. |
| `core/budget.ts` | Counts Web API calls per hour and keeps Spotify's limits, also across restarts. |
| `core/lastSong.ts` | Saves the last song with its playlist and position, and brings it back after a start. |
| `core/report.ts` | The text for a bug report, and the filter that keeps private data out of it. |
| `core/poller.ts` | Checks whether another device is playing, on an adaptive schedule. |
| `core/connect.ts` | Puts the queue in another order (moving songs, "Shuffle queue") through Spotify Connect. |
| `core/shuffleQueue.ts` | The same without the optional sign-in: the upcoming songs are started again as one list. |
| `core/playList.ts`, `core/runtime.ts` | Lists of songs too long for one request, and which page a list was started from. |
| `src/lib/songList.svelte.ts` | A list that Spotify hands out page by page (Liked Songs, a playlist). |
| `src/lib/playlistEdit.ts` | Changes to an own playlist, shown at once and sent one after the other. |
| `src/lib/itemMenu.ts`, `src/lib/actions.ts` | The menus of albums, artists, playlists and songs, and what their entries do. |
| `core/links.ts`, `electron/links.ts` | Reads Spotify links; `spotify:` links from the Linux desktop. |
| `src/lib/router.svelte.ts` | Pages visited, each with its scroll position and loaded data, for Back. |
| `src/lib/saved.ts` | Spotify's last answers, kept in the page's IndexedDB so pages open at once. |
| `core/metadata/client.ts` | Spotify's internal metadata service: top tracks, followed playlists, total plays, monthly listeners. |
| `core/recent.ts` | Short-lived memory of albums, artists and similar results. |
| `core/lyrics.ts` | LRCLIB lookups and a per-song cache. |
| `core/settings.ts`, `electron/settingsFile.ts` | Settings model (shared) and `settings.json` in the config folder (Linux). |
| `electron/configDir.ts`, `electron/migrate.ts` | The config folder, and one-time moves of an older profile or sign-in into it. |
| `core/updater.ts`, `electron/updater-backend.ts` | Update checks and installs on top of electron-updater. |
| `core/minisign.ts`, `electron/verifyUpdate.ts` | Checks the signature of a downloaded Linux package before it is installed. |
| `electron/server.ts` | The static server for the interface, with its Content-Security-Policy. |
| `electron/security.ts` | Permission and navigation rules. |
| `electron/tray.ts`, `core/trayText.ts` | Tray icon, its menu, and the song shown in both. |
| `electron/autostart.ts`, `electron/windowPlace.ts` | Starting with the computer; where the window opens. |

## Security

- The window uses `sandbox: true`, `contextIsolation: true` and `nodeIntegration: false`. The
  Chromium sandbox is always on; no `--no-sandbox` or `--no-zygote` appears in the code, the
  launcher or the packaging.
- The preload script forwards only commands in the registry; unknown names are rejected. The main
  process accepts them only from the window's main frame at the app's own address, not from Spotify's
  player frame inside it.
- The packaged app turns off Electron features it doesn't use (`electronFuses` in
  `electron-builder.yml`): running as plain Node, `NODE_OPTIONS`, the Node inspector's options and extra
  rights for `file:` pages. It loads its code only from its own archive.
- The Content-Security-Policy allows scripts from the app itself and `https://sdk.scdn.co`, and
  connections only to the app and Spotify's hosts. The page can't navigate away, and new
  windows open in the system browser.
- Widevine needs a secure context, so the interface is served from
  `http://127.0.0.1:18989` by a small server that only serves the packaged files. The port stays
  the same because Chromium keeps the page's own settings (library view, panel widths) per
  address; if it is taken, the app uses any free one for that run.
- Only the media-key-system permission is granted to Spotify's SDK; fullscreen is granted to the
  app's own page.

### The launcher and `CHROME_DESKTOP`

castLabs 44 and 45 crash at start when the `CHROME_DESKTOP` environment variable is set, which
happens when the app is started from another Electron app's environment, such as a terminal in
VS Code. The sandbox's zygote process resolves that desktop entry through GLib, which starts a
thread and fails Chromium's single-thread check
([castlabs/electron-releases#165](https://github.com/castlabs/electron-releases/issues/165)).
So `/usr/bin/lightsound` is a shell script (`build/lightsound.sh`) that unsets `CHROME_DESKTOP`
and then runs the binary; the package's install script points the menu entry at it. castLabs 46
fixes the crash, and the app moves to it once it's stable. The install script also gives
`chrome-sandbox` the setuid bit the sandbox needs on systems that restrict unprivileged user
namespaces.

## Signing in

An app in Spotify's Personal tier (development mode until December 2026) works for its owner and up
to five people they add, so setup asks for the user's own Client ID (see [setup.md](setup.md)).

1. The main process opens Spotify's sign-in page in the default browser, using OAuth with PKCE,
   so no client secret exists anywhere.
2. Spotify redirects to `http://127.0.0.1:8989/callback`, where LightSound briefly listens for
   the one response, then stops listening.
3. The access token (valid for an hour) and refresh token are encrypted with Electron's
   `safeStorage` and stored in the profile folder. The main process refreshes the access token
   shortly before it expires. When Spotify rejects the refresh token (`invalid_grant`), the
   interface shows a reconnect banner.

A second, optional sign-in ("artist and playlist details") uses the client ID of Spotify's own
desktop app, with the redirect `http://127.0.0.1:8989/login`. Its token is stored and refreshed
the same way. It exists to read an artist's top tracks and
monthly listeners, songs' total plays, and the contents of playlists the Web API won't list
from Spotify's internal endpoints. The Web API lists other people's playlists again since
December 2026, so it is asked first. The sign-in also puts the queue in another order
(see [The queue](#the-queue)). That path is unofficial. Nothing else depends on it.

Logging out restarts the app, so nothing of one account is left in the page for the next.

0.x users: on first start the app reads the old settings file, which keeps its place and format,
and moves the old keyring entry into `safeStorage` once. If either step fails, it shows the
sign-in screen.

## Playback

The SDK (`src/lib/sdk.ts`) runs in the interface page, asks the main process for a current
access token, and shows up in Spotify as a Connect device named **LightSound**. It reports its
state directly to the interface's player store. While this computer is the active device,
play, pause, skip, seek and volume go straight to the SDK player and cost no Web API call.
Starting an album, playlist or song, shuffle and repeat are Web API calls aimed at this device,
and every control goes through the Web API when another device is playing. The volume slider
follows a curve (`gain = position^1.66`) so its middle sounds about half as loud.

`contextUri` in the player state says what the music plays from: an album, playlist or artist, or
Liked Songs (which Spotify calls `spotify:user:<id>:collection`). The Pause button of a page, the
mark in the library and the heading of the queue follow it. A page that is sorted or searched is
sent as a plain list of songs, at most 100 of them around the chosen one (`core/playList.ts`).
Spotify reports no context for such a list, so `core/runtime.ts` remembers which page it came from
and fills that in while one of its songs plays.

`core/lastSong.ts` saves the song that plays here: after every change, every 30 seconds while it plays,
and on quitting. The next start shows it paused (`runtime.resume`). The SDK player hasn't loaded it then, so
Play sends a Web API request with the playlist, the song and the position; seeking, shuffle and repeat only
change what that request will say. A device that is active elsewhere takes the bar as usual.

Podcast episodes are handled as songs, with the podcast in place of artist and album. Playlists and the
player ask for them with `additional_types=track,episode`. Playlists read through the metadata service
still leave them out.

The time and the progress bar move once per second of the song, and synced lyrics wake exactly
when the next line starts (`src/lib/songClock.ts`); both rest while the window is hidden. So do
the lookups made for each new song (queue, heart, plays, artist, lyrics): they follow the song on
screen (`player.shown`), and catch up when the window opens again.

Renaming the device restarts LightSound: a second SDK player in the same page registers the new
name with Spotify but never becomes playable. The app disconnects its player, relaunches itself
(without `CHROME_DESKTOP`, so the new process keeps the sandbox), and the volume comes back from
the settings.

Chromium exposes a Media Session as MPRIS, so media keys and the desktop's media widget work
without a native module. Chromium shows the session of the frame that plays the audio, which is
the SDK's own iframe on `sdk.scdn.co`. The main process injects a small script into that frame
(`core/mediaShim.ts`); the interface sends it the title, artist, album, cover and position,
and it hands the widget's buttons (play, pause, stop, next, previous, seek) back to the
interface, which runs them as normal commands, so they also control another device.

## Other devices and the request budget

Because the SDK reports this computer's playback, polling only exists to notice another device
playing. If one is (a phone, a speaker), the player bar shows it ("Playing on …") and the
controls go to that device.

| Situation | Interval |
|---|---|
| Window visible, nothing playing here | 45 s |
| This computer is playing | 60 s |
| One minute after the Devices panel opens or playback moves | 5 s |
| Another device's song should have ended (window visible) | once, 1 s after |
| Window hidden or minimized, nothing playing | paused |

The target is about 150 automatic Web API calls an hour in steady use, counting the poller, the
heart check on each new track, the Devices panel while it's open, and token refreshes. Calls you
trigger by browsing or searching don't count. All Web API traffic goes through the main process,
which counts calls per hour; start the app with `LIGHTSOUND_LOG_BUDGET=1` to print that count
every minute.

A 429 response says how long to wait (`Retry-After`):

| Wait | What happens |
|---|---|
| up to 60 s | The request is sent once more after that time; from 10 s on, a message says so. A player command isn't sent again after more than 5 s. |
| longer, or the answer says `QUOTA_EXCEEDED` | "Spotify is limiting requests until HH:MM" is shown once, and nothing more is sent to that group of addresses until then. |

A group is the first part of the address (`albums`, `playlists`) or two parts under `me` (`me/tracks`),
because Spotify limits them separately. Reading and changing count apart, so Pause works while asking what
plays is limited. Automatic calls rest while any group is limited. The limits are in `settings.json`
(`limits`), so a restart doesn't forget them. Another Client ID starts without any, because it can belong to another
account; if it doesn't, Spotify's first answer sets them again, since it counts all Client IDs of an
account together. Pages show their
saved answers meanwhile, however old they are.

## Library and pages

Everything you browse comes from the Spotify Web API: playlists, albums, artists, Liked Songs,
search, the queue and the device list. Creating playlists, adding songs and liking songs are Web
API calls too. Every request ends after 15 seconds (token requests after 30), because a connection can die without a word. The home page is built from what the API still offers: recently played, your top
artists and songs, and your playlists.

`core/metadata/client.ts` asks the internal service for up to 100 songs in one request (song
details, or total plays). If a batch fails it looks the songs up one by one, 8 at a time. A
playlist's song order is downloaded when its first page opens and reused for the later pages.
Monthly listeners come from the artist's "about" data, one request per artist.

### Saved answers

The interface keeps Spotify's last answers in IndexedDB (`src/lib/saved.ts`, the 200 written
last) and shows them at once, also after a restart. What it asks Spotify then depends on how the
data changes:

| What | Asked again |
|---|---|
| Your playlists, followed artists | every start; the page changes only if the answer differs |
| Liked Songs, saved albums | one request for the newest item. Anything added changes that item and anything removed changes the total, so if both are the same, so is the list |
| A playlist's songs | its `snapshot_id` with every visit; the songs only if that changed |
| Recently played | only what was played since the newest known song; all of it once a day |
| Hearts of songs | kept as long as Liked Songs hasn't changed (`src/lib/likes.svelte.ts`) |
| Your top artists and songs | after 12 hours |
| Artists, their releases, popular songs and listeners; your profile | after a day |
| Albums | after 7 days |

A playlist or Liked Songs that has loaded to its end is kept whole, up to 2,000 songs; before that,
its first page is. Songs are only loaded as far as the page is scrolled, unless a search or a sort
order needs them all. When Liked Songs has changed, its new first page is joined to the rest of the
kept list if the numbers still add up.

Playlists and Liked Songs are downloaded in full again after 7 days in any case. Logging out, or
connecting your library again, deletes everything kept. Raise `FORMAT` in `saved.ts` when the
shape of something kept changes. While the app runs, `core/recent.ts` also remembers albums,
artists and later pages of releases for 30 minutes.

### Changing playlists

Spotify takes songs out of a playlist by their address and removes every copy of a song, even when
the request names one position; the menu says so before the click. A song is moved by its position,
which counts entries the page can't show, such as songs Spotify has removed, so each song carries
its own position. Every change names the version of the playlist it was made on (`snapshot_id`) and
returns the next one. If one fails, the list is read again and the changes after it are dropped.

## The queue

The queue panel reads Spotify's queue once (at most 20 songs) and then follows along by itself
(`src/lib/queue.svelte.ts`): when the next song is the one it expected, it only moves the list up.
It asks again when another song plays, when fewer than 8 songs are left, after shuffle or repeat
is switched, or after 10 minutes.

The Web API can't change the order of the queue. Spotify's own apps can: they send the device
that is playing a new list (Connect's `set_queue`). `core/connect.ts` does the same with the token
of the optional sign-in. It opens a websocket to `dealer.spotify.com` for a connection id, reads
the state of the playing device, and sends the list back in the new order. The song that is
playing isn't touched, songs you added yourself can be moved too, and the playlist carries on
after the list. The socket closes 25 seconds after the last change. This is unofficial, so
when it fails, or without that sign-in, the app does what the Web API allows: it starts the
same song again at the same position with the upcoming songs in the new order
(`core/shuffleQueue.ts`). That skips for about a third of a second, takes at most 100 songs, and
leaves songs you added yourself in front.

Rows are dragged with pointer events (`src/components/panel/QueueList.svelte`), because Tauri's
window takes HTML drag and drop for itself on Windows. The list shows a move at once; moves made
while one is being sent go out together after it.

## Lyrics

The main process asks [LRCLIB](https://lrclib.net) for the song by artist, title, album and
length. If there's no exact match, it searches by artist and title and takes the result closest
in length (within 3 seconds). Results are cached per song while the app runs. Time-synced
lyrics come as LRC text, which the interface parses (`src/lib/lrc.ts`) and follows as the song
plays.

## Colours

Album, playlist and lyrics pages take their colour from the cover. The interface shrinks the
cover to 32×32 pixels, groups the pixels by hue, and picks the most vivid hue
(`src/lib/coverColor.ts`). It works in the OKLCH colour space so different hues come out equally
bright: the header starts at that hue and fades into a dark shade of it.

## Updates

The main process asks [electron-updater](https://www.electron.build/auto-update) to check this
repository's GitHub Releases from time to time, and
the release's `latest-linux.yml` says what's newest. When there is a newer version, an update
button appears in the top bar; Settings → About has the same check by hand. The package carries
a stamp saying whether it is a deb or an rpm, so the updater picks the right file. Installing
runs through the system's package manager and asks for your password through polkit; the app
then restarts.

Between download and install, `electron/verifyUpdate.ts` fetches the package's `.sig` from the same
release and checks it against the public key in `tauri.conf.json`, the one the Windows app uses. The
signature also names the version and the file, so an older signed package can't be passed off as a
new one. Without a valid signature nothing is installed. This stops someone who can change the files
of a release, but not someone who can run the release workflow, because the private key is one of its
secrets. The format is minisign's: Ed25519 over a BLAKE2b hash. Electron's crypto has no BLAKE2b, so
`core/minisign.ts` brings its own.

## Windows

The Windows app is a [Tauri](https://tauri.app) 2 shell (`src-tauri/`) around the system's
WebView2, which plays Widevine-protected audio, so the installer carries no browser.

- **The backend runs in the page.** `src/platform/tauri.ts` builds the same command registry
  from `core/` that the Electron main process uses and installs the same `window.lightsound`
  the preload script exposes, so the interface doesn't know which app it is in. Web API,
  metadata and LRCLIB requests go through Tauri's HTTP plugin, limited to those hosts in
  `src-tauri/capabilities/main.json`.
- **Rust does only what a page can't** (`src-tauri/src/`): tokens in Windows Credential
  Manager (`tokens.rs`; the page only ever gets access tokens, never a refresh token), the
  PKCE sign-in with its loopback server (`signin.rs`), `settings.json` (`settings.rs`), the
  tray (`tray.rs`), the media flyout through the System Media Transport Controls
  (`media.rs`), and removing the data 0.x left behind (`legacy.rs`). Each command is a Tauri
  permission; the page may call only the ones listed in the capability file.
- **Media controls.** WebView2's own media session is turned off; the page sends what it
  would give `navigator.mediaSession` to Rust, which publishes it under the app's id
  (`io.github.krkr8.lightsound`), so the flyout shows "LightSound". Flyout buttons and media
  keys come back as the same actions the browser would send.
- **First song in the tray.** Closing to the tray or minimizing also hides the page, so it
  rests. Chromium doesn't load music in a hidden page that has never played anything, so when
  a first song starts there (from a phone, say), `src/lib/firstPlay.ts` makes the page visible
  behind the closed window (`page_wake`) until the song moves.
- **Memory in the tray.** While the page is hidden, WebView2 is asked to keep its memory low
  (`set_page_shown` in `lib.rs`); music goes on.
- **Updates.** Tauri's updater plugin reads `latest.json` from the latest GitHub release.
  Updates are signed with LightSound's release key, and the app checks the signature against
  the public key in `tauri.conf.json` before it runs the installer.
- **Files.** Settings in `%APPDATA%\lightsound\settings.json`, sign-ins in Credential Manager
  (`webapi.lightsound`, `metadata.lightsound`), the WebView2 profile in
  `%LOCALAPPDATA%\io.github.krkr8.lightsound\`, the app in `%LOCALAPPDATA%\LightSound\`.

## Keyboard shortcuts

One key listener (`src/lib/shortcutActions.ts`) handles Spotify's shortcut set, matched on
physical keys so they work with any keyboard layout. It ignores typing keys while a text field
has focus.

## Files on your computer

| What | Where |
|---|---|
| Settings and Client ID | `~/.config/lightsound/settings.json` |
| Encrypted sign-ins, Chromium profile (including Widevine) | `~/.config/lightsound/` |
| The last song | `~/.config/lightsound/last-song.json` |
| Starting with the computer | `~/.config/autostart/lightsound.desktop`, while it is on |
| Downloaded updates | the updater's cache folder, removed after install |

With `XDG_CONFIG_HOME` set, all of it is in that folder. Up to 1.4 only the settings followed the
variable; the rest is moved over at the first start.

Chromium's cache in the profile holds played songs (encrypted) and covers. Settings → Disk space
for played songs limits it (`disk_cache_mb`, 150 MB unless changed). Chromium takes the limit as
`--disk-cache-size` when it starts, so a new one applies after a restart; `electron/main.ts` and
`create_main` in `src-tauri/src/lib.rs` pass it. One file may take at most an eighth of it, which
is why the smallest choice is 100 MB: a long song has to fit. On Linux a cache over the limit is trimmed
as the app starts. On Windows Chromium waits five minutes first, or starts an empty cache if it is
more than 80 MB over.

## Measuring memory

Two scripts measure the same thing on each platform: the app's private memory, summed over all
of its processes and grouped by process type, plus the CPU time each type used while sampling.
Neither changes the app; set up the state first, then sample.

- **Linux:** `tools/measure-memory.py` reads `/proc/<pid>/smaps_rollup` and reports private
  memory (USS: `Private_Clean` + `Private_Dirty`) and the proportional set size (PSS) per
  process type. Without `--pid` it starts the app, waits for the "player engine ready" log
  line, samples, quits the app and reports how much memory that freed; with `--pid` it samples
  an app that's already running. Its tests run with
  `python3 -m unittest discover -s tools -p 'test_*.py'`.
- **Windows:** `tools/measure-memory.ps1` (Windows PowerShell 5.1) samples a running app: the
  private working set of `LightSound.exe` and the WebView2 processes it starts, the figure Task
  Manager's Details tab shows. PSS doesn't exist on Windows.

Both take 6 samples 5 seconds apart by default and report the average. Each run starts the app
once, signed in, and goes through the four states in this order:

| State | Set-up | Sampled |
|---|---|---|
| idle | Home page | 60 s after start |
| playing | a song started from Liked Songs | 60 s later |
| hidden | the window closed to the tray while playing | 30 s later, 12 samples (CPU over 55 s) |
| browse | playback paused; Liked Songs scrolled to the end until every song has loaded; three albums opened; back to Home | right away |

On Linux, the runs behind the figures below, all four states, used `--ozone-platform=x11`
(XWayland): under Wayland a window that other windows cover gets no frames, so its scroll
handlers never run and the browse state stalls.

Medians of three runs for 1.1 (private memory, MB; Linux PSS in brackets). The Windows column
was measured in a Windows 11 virtual machine with no graphics card, where WebView2 draws in
software. On a PC with a graphics card the GPU and renderer processes use more: the README has
those figures (about 263 MB idle, about 300 MB in use). Use the virtual machine's figures to
compare versions with each other.

| State | Linux | Windows 11 |
|---|---|---|
| idle | 257 (402) | 163 |
| playing | 318 (476) | 196 |
| hidden | 324 (480) | 200 |
| browse | 340 (497) | 232 |

Windows' browse figure depends on when garbage collection last ran: 213–243 MB over the three
runs.

Idle, by process type (private memory, MB):

| Process type | Linux | Windows 11 |
|---|---|---|
| widevine-cdm | 81.0 | 57.6 |
| main (Electron's Node.js process; LightSound.exe on Windows) | 79.4 | 7.1 |
| renderer ×2 (the interface and Spotify's player frame) | 50.4 | 50.8 |
| gpu | 28.6 | 11.8 |
| network | 15.9 | 7.6 |
| webview-browser (WebView2's browser process) | — | 23.5 |
| zygote (Linux); storage and crashpad-handler (Windows) | 1.4 | 4.5 |
| **Total** | **256.8** | **162.9** |

For comparison, 1.0 on Linux, installed from the rpm and idle, measured about 413 MB PSS; the
0.x version, which ran a window and a hidden browser, about 700 MB.
