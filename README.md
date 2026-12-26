<img src="assets/icon.svg" width="64" height="64" alt="">

# LightSound

A lightweight desktop player for your Spotify library, for Linux and Windows. It follows the layout of
Spotify's desktop app, with its own name, icon, colours and font (Poppins).

LightSound is an independent project. It is not made, endorsed or supported by Spotify.

![A playlist in LightSound, with the library on the left and the playing song on the right](docs/screenshot.webp)

The picture shows the interface with made-up music.

## What it does

- Your library: playlists, albums, artists and Liked Songs, with sorting, filtering and list or
  grid views. Create, edit and delete playlists; add, remove and reorder their songs, also several
  at once.
- Search for songs, artists, albums and playlists, or paste a Spotify link into the search box.
  On Linux, LightSound can also open `spotify:` links (Settings).
- Monthly listeners on artist pages, and total plays per song.
- Album, playlist and artist pages, a home page built from what you play, and a queue you can
  shuffle and drag into the order you want.
- Plays music on this computer, and controls your other Spotify devices (Spotify Connect).
- Time-synced lyrics from [LRCLIB](https://lrclib.net), when it has them.
- Page colours taken from the cover art.
- Spotify's keyboard shortcuts (press <kbd>Ctrl</kbd> <kbd>/</kbd> to see them), scroll-wheel
  volume, media keys, a tray icon that shows the song, and a device name you can change. On Linux
  it can start with the computer.
- Starts with the song you stopped at, paused, with its playlist and position.
- Shows podcast episodes in playlists, the queue and the player bar.
- Updates itself: when a new release is out, an update button appears in the top bar.

## What you need

- **Spotify Premium.** Spotify only allows playback in third-party apps for Premium accounts.
- **Your own Spotify Client ID** (free, takes two minutes). An app in Spotify's Personal tier
  (called development mode until December 2026) works for its owner and up to five people they
  add, so everyone uses their own ID:
  1. Open [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and create
     an app.
  2. Tick **Web API** and **Web Playback SDK**, and add this redirect URI exactly:
     `http://127.0.0.1:8989/callback`
  3. Copy the app's Client ID and paste it into LightSound when it asks.

  The [setup guide](docs/setup.md) walks through it, with fixes for common problems.

You don't need a browser. On Linux, LightSound carries its own Chromium with Widevine, the
component that plays protected audio; Widevine itself is downloaded the first time the app
starts. On Windows it uses Microsoft Edge WebView2, which includes Widevine. LightSound is
tested on Windows 11, where WebView2 is built in. It may also work on Windows 10, which needs
WebView2 too: most Windows 10 PCs already have it, and the installer downloads it if it's
missing. Windows 10 hasn't been tested.

## Install

Download the `.deb` or `.rpm` from the
[Releases page](https://github.com/Krkr8/lightsound/releases) and install it with your package
manager (`sudo apt install ./light-sound_*.deb` or `sudo dnf install ./light-sound-*.rpm`). The
command is `lightsound`. Later versions arrive through the app's update button. It checks that
the package is signed by LightSound, then asks for your password to install it.

On Windows, download `LightSound_<version>_x64-setup.exe` from the same page and run it. It
installs for your user only. The installer isn't code-signed, so SmartScreen may stop it: click
**More info**, then **Run anyway**. Later versions arrive through the same update button.

Linux and Windows 11 on x86_64 are the supported platforms; Windows 10 may work but isn't
tested, and macOS isn't supported. There is no AppImage: it cannot carry the setuid
`chrome-sandbox` helper, so it would fail to start on distributions that restrict unprivileged
user namespaces, such as Ubuntu 24.04 and later.

If you used LightSound 0.x on Linux, installing 1.0 replaces it. Your settings stay, and the app
moves your Spotify sign-in over once. If that fails, it shows the sign-in screen. The optional
second sign-in (below) has to be done again.

## Sign-ins

LightSound asks for one sign-in: your Spotify account, through your own Client ID. A second,
optional sign-in, "artist and playlist details" in Settings, unlocks things Spotify's Web
API doesn't return to apps in the Personal tier: an artist's popular songs and monthly
listeners, how often a song has been played, and the few playlists it doesn't open to apps.
Other people's playlists work without it since December 2026. The second sign-in uses the client
ID of Spotify's own desktop app and Spotify's internal endpoints, an unofficial path that Spotify
may block or that its terms may not allow. Without it, the Artist page hides Popular, monthly
listeners and play counts are left out, and those playlists say "Connect artist and playlist
details in Settings to see this." Playback doesn't depend on it.

## Spotify's request limit

Spotify limits how many requests the apps of one developer account may send, all of that
account's Client IDs together, and doesn't publish the number. When it runs out, Spotify can refuse
requests for many hours, and a new Client ID doesn't help. LightSound keeps its own background requests to
about 150 an hour (the 0.x version made about 720): it checks for playback on other devices
every 45 seconds while the window is open and idle, when a song on another device ends, every 60 seconds while this computer plays,
and not at all while the window is hidden or minimized and nothing plays. If Spotify does limit requests, the
app says "Spotify is limiting requests until HH:MM" and stops background requests until then.

## Memory

These figures are the app's private memory: what all of its processes use that no other program
shares, which is what closing it gives back. On Linux that's the unique set size (USS); on
Windows it's the private working set, as in Task Manager's Details tab, added up over
`LightSound.exe` and the WebView2 processes it starts.

| | Idle | In use |
|---|---|---|
| Linux | 257 MB | 318–340 MB |
| Windows 11 | 263 MB | about 300 MB |

- **Linux:** medians of three runs, signed in: 60 seconds after start (idle), a minute after
  starting a song (318 MB), and after scrolling Liked Songs to the end and opening three albums
  (340 MB).
- **Windows:** one PC with an Intel Core i3-10100F and a GeForce GTX 1660 Ti, sampled every
  5 seconds for 10 minutes. The first 3 minutes were idle; after that the app played songs and
  went through every page. In use, the median was 307 MB and it ended at 300 MB. Loading a very
  long list all at once took it to about 450 MB for a few seconds, until garbage collection
  freed it.

The two platforms end up close. On Windows the main process is a small Rust program (about
10 MB, against about 80 MB for Electron's Node.js process on Linux). WebView2 uses about as much
more for drawing on a real graphics card. In a virtual machine with no graphics card, Windows
measured 163 MB idle and 196 MB playing. The [architecture notes](docs/architecture.md#measuring-memory)
keep those figures for comparing versions, because the virtual machine gives the same
conditions every time.

On Linux, the proportional set size (PSS), which earlier releases were compared in, is about
402 MB idle: 1.0 measured 413 MB, and 0.x, which ran a window plus a hidden browser, about
700 MB.

Measure your own with [`tools/measure-memory.py`](tools/measure-memory.py) on Linux or
[`tools/measure-memory.ps1`](tools/measure-memory.ps1) on Windows.

## Privacy

- **Where your sign-ins and settings are kept:**
  - **Linux:** your Spotify sign-ins are encrypted with the desktop keyring (through
    Electron's `safeStorage`) and stored in `~/.config/lightsound/`. Your Client ID and
    settings stay in `~/.config/lightsound/settings.json`.
  - **Windows:** your Spotify sign-ins are in Windows Credential Manager, as
    `webapi.lightsound` and `metadata.lightsound`. Your Client ID and settings are in `%APPDATA%\lightsound\settings.json`, and
    WebView2 keeps its page data in `%LOCALAPPDATA%\io.github.krkr8.lightsound\`.
- **What it remembers:** to open quickly, LightSound keeps the last answers from Spotify on your
  computer: your playlists, saved albums, newest Liked Songs, recently played songs, and pages
  you opened. They are not encrypted, stay in the same page data as the settings of the
  interface, and are deleted when you log out. So is the last song you played.
- **Bug reports:** "Copy details" in Settings puts the version, your system, request counts and
  recent errors on the clipboard, without sign-ins, names or music. Nothing is sent.
- LightSound connects to these places, on both platforms:
  - **Spotify:** the Web API and sign-in, the player script from `sdk.scdn.co`, and the audio
    streams. Spotify sees your account and what you play, as with any Spotify app.
  - **LRCLIB:** the song's title, artist, album and length, only when you open lyrics.
  - **GitHub:** update checks. GitHub sees your IP address and the app's version.
  - **Google's Widevine servers (Linux only):** the first start downloads the Widevine
    component (through castLabs' component updater). That request carries the usual details of
    a download, such as your IP address. On Windows, Widevine comes with WebView2, which
    Windows keeps up to date along with Microsoft Edge; LightSound downloads nothing for it.

  The app has no analytics, and it contacts no other servers of its own.
- **Isolation:**
  - **Linux:** the Chromium sandbox is always on. The interface runs in a sandboxed page with
    context isolation and no Node.js access, and can only call a fixed list of commands.
  - **Windows:** the interface runs in WebView2's sandboxed page. It can only call the
    commands listed in the app's permission file, and it never receives a refresh token: those
    stay in the app's own process.
- **Removing everything:** uninstalling removes the app but keeps your sign-ins and settings,
  so a reinstall picks up where you left off. To remove those too:
  - **Linux:** delete `~/.config/lightsound/`, and `~/.config/autostart/lightsound.desktop` if
    you turned on "Start with the computer". The keyring also keeps the key that encrypted
    your sign-ins, as a "Chromium Safe Storage" entry for LightSound; you can delete it in your
    keyring app (such as Seahorse or KWalletManager).
  - **Windows:** delete `%APPDATA%\lightsound\` and `%LOCALAPPDATA%\io.github.krkr8.lightsound\`,
    and remove `webapi.lightsound` and `metadata.lightsound` under *Windows Credentials* in
    Credential Manager.

## Build from source

You need Node.js 24.

```sh
npm ci
npm start              # build, then run in development
npm run dist           # build the deb and rpm into release/
```

Building the rpm needs `rpmbuild` (package `rpm`). Tests and type checks:

```sh
npm test
npm run check
npm run test:ui        # clicks through the interface; needs Chrome or Chromium
```

`npm run dev` serves the interface alone in a normal browser; open `/preview.html` for it with
made-up data, no Spotify account needed.

If you start the app from a terminal inside another Electron app (VS Code, for example), that
terminal sets `CHROME_DESKTOP`, and the castLabs build then crashes at start
([castlabs/electron-releases#165](https://github.com/castlabs/electron-releases/issues/165)).
The installed `lightsound` command is a small launcher that clears it first. From a source
checkout, run `env -u CHROME_DESKTOP npm start`.

## How it works

[docs/architecture.md](docs/architecture.md) explains it in detail. Design notes and plans are
in [`docs/superpowers/`](docs/superpowers/). To help out, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

LightSound is released under the [MIT License](LICENSE). The Poppins font it bundles is under
the SIL Open Font License 1.1. Other components, including the castLabs build of Electron and
Widevine, are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Created in [T3 Code](https://t3.codes).
