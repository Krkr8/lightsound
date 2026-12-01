# Third-party notices

LightSound is released under the [MIT License](LICENSE). It is built from open-source
components that keep their own licenses, and from one proprietary component, Widevine. The full
text of each license is included in that component's source package.

## Bundled with the app

| Component | License | Notes |
|---|---|---|
| [castLabs Electron](https://github.com/castlabs/electron-releases) 45.2.1 | MIT (Electron), BSD-style (Chromium and its dependencies), castLabs' terms for the Widevine-enabled build | The app framework and browser engine. |
| [Poppins](https://github.com/itfoundry/Poppins) font, via `@fontsource/poppins` | SIL Open Font License 1.1 | The interface font. |
| [Lucide](https://lucide.dev) icons, via `@lucide/svelte` | ISC | Interface icons. |
| [Svelte](https://svelte.dev) | MIT | Interface framework. |
| [electron-updater](https://www.electron.build/auto-update) | MIT | In-app updates. |

Chromium bundles many further components, each under its own license, mostly BSD-style, MIT or
Apache-2.0. The licenses are listed in the `LICENSES.chromium.html` file that ships with the
Electron binary.

## Widevine

Widevine is a proprietary content-decryption module from Google. LightSound does not include
it. castLabs' Electron build downloads it at first run through its component updater, and it
is stored in the profile folder under `~/.config/lightsound/`. Its use is subject to Google's
Widevine license terms and castLabs' terms for the build. Spotify requires Widevine to play
protected audio.

## Build tools

| Component | License |
|---|---|
| [electron-builder](https://www.electron.build) | MIT |
| [Vite](https://vite.dev), [vite-plugin-svelte](https://github.com/sveltejs/vite-plugin-svelte), [esbuild](https://esbuild.github.io) | MIT |
| [TypeScript](https://www.typescriptlang.org) | Apache-2.0 |
| [Vitest](https://vitest.dev) | MIT |
| svelte-check, `@tsconfig/svelte` | MIT |

These are used to build and test the app and aren't part of what you run, apart from
code that esbuild and Vite bundle.

To list every package in the dependency tree with its license, run this in the repository:

```sh
npx license-checker --summary
```

## Services

LightSound connects to these services. It doesn't include their code or content, apart from the
Web Playback SDK script, which Spotify serves to the page at run time.

- **Spotify:** the Web API and the Web Playback SDK. LightSound is not affiliated with,
  endorsed or supported by Spotify. "Spotify" is a trademark of Spotify AB.
- **[LRCLIB](https://lrclib.net):** lyrics, from a community-maintained database.
- **[GitHub](https://github.com):** release downloads and the update check.
