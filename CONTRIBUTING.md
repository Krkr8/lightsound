# Contributing to LightSound

Bug reports, fixes and small improvements are welcome. For a bigger change, open an issue first
so we can agree on the approach before you spend time on it.

## Getting started

You need Node.js 24. On Linux, building the rpm also needs `rpmbuild` (package `rpm`).

```sh
npm ci            # also downloads the castLabs Electron binary
npm start         # build and run
```

If your terminal belongs to another Electron app (VS Code, for example), run
`env -u CHROME_DESKTOP npm start`; see the README for why.

To run the real app you need a Spotify Premium account and your own Client ID
([setup guide](docs/setup.md)); every launch spends some of that Client ID's daily request
quota, so keep one instance running while you test. For interface work you can skip both:
`npm run dev`, then open the `/preview.html` page of the dev server for the interface with
made-up data.

### Windows

The Windows app needs Node.js 24, Rust (MSVC toolchain) and the Visual Studio C++ build tools
with a Windows SDK.

```sh
npm ci --ignore-scripts   # the Windows app needs no Electron download
npm run tauri dev         # run with the Vite dev server
npm run dist:win          # build the NSIS installer (src-tauri/target/release/bundle/nsis/)
cargo test --manifest-path src-tauri/Cargo.toml
```

A local `dist:win` needs the updater signing key, which only CI has. Build without the updater
files with `npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'`.

[docs/architecture.md](docs/architecture.md) explains how the pieces fit together.

## Before you open a pull request

All of these should pass (CI runs them too):

```sh
npm test            # unit tests (vitest), interface and main process
npm run check       # Svelte and TypeScript type checks
npm run test:ui     # page tests: the preview in a headless Chrome or Chromium
```

- Add or update tests for logic you change. Pure functions (parsing, colour maths, shortcut
  matching, URL building, the poller's schedule) are tested directly; see the `*.test.ts` files
  next to the code.
- The page tests (`tests/ui/`) click through the interface with the preview's made-up data and check
  every page with axe. They use the Chrome or Chromium that is installed, or the one in
  `CHROME_PATH`. Add one when a change is about how a page behaves.
- Keep to the existing style: small modules, comments that explain *why*, and no new
  dependencies unless they clearly pay for themselves.
- Never add `--no-sandbox` or `--no-zygote` anywhere: code, launcher, packaging or scripts.
- Interface text is short and plain, in sentence case.

## Memory and request budget

`tools/measure-memory.py` measures the app's memory (run `--help` for the options). A change
that adds background Spotify requests has to fit the budget of about 150 an hour; the poller and
its intervals are in `core/poller.ts`. To count them, start the app with
`LIGHTSOUND_LOG_BUDGET=1`: every minute it prints the automatic and user-triggered Web API calls
of the last hour. On Windows, set `localStorage["lightsound.logBudget"] = "1"` in the page
(start the app with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` set to the `additionalBrowserArgs`
from `tauri.conf.json` plus `--remote-debugging-port=9222` to reach it), restart, and call
`lightsoundBudget()` for the same numbers. Each signed-in launch spends some of your Client ID's
daily quota, so keep launches few.

## Privacy

Never commit Client IDs, tokens, screenshots of your own account, or other personal data. The
preview's made-up data is the place for examples.

## Releases

Bump the version in `package.json` first; the tag has to match it. Pushing a tag such as
`v1.1.0` runs the Release workflow. It creates one draft GitHub release and uploads to it:

- the deb and rpm, each with its `.sig`, and `latest-linux.yml` (what the Linux in-app updater reads);
- the Windows installer, its `.sig` and `latest.json` (what the Windows updater reads).

The Linux packages and the Windows installer are signed with a private key kept outside the
repository and given to the workflow as the secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the app accepts only updates signed with it. Versions after
1.4.0 check this on Linux too, so look for both `.sig` files in the draft before you publish: without
them, Linux users can't update from inside the app. A tag with a
hyphen (`v1.1.0-rc.1`) makes a prerelease, which installed stable copies are not offered. Publish the
draft by hand when it looks right.

## License

By contributing, you agree that your contribution is released under the project's
[MIT License](LICENSE).
