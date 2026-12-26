<script lang="ts">
  import { onMount } from "svelte";
  import { api, type Settings } from "../lib/ipc";
  import { APP_NAME } from "../lib/app";
  import { notify } from "../lib/notify.svelte";
  import { ui } from "../lib/ui.svelte";
  import { isBusy, updateLabel, updater } from "../lib/updater.svelte";
  import { openExternal } from "../lib/transport";
  import { appVersion } from "../lib/transport";
  import { MAX_DEVICE_NAME } from "../lib/collections";
  import { DISK_CACHE_MB } from "../../core/settings";
  import { keepScroll } from "../lib/keepScroll";
  import { router } from "../lib/router.svelte";
  import KeyringNotice from "../components/KeyringNotice.svelte";

  const entry = router.entry;
  let settings = $state<Settings | null>(null);

  let version = $state("");
  /** Whether the desktop opens Spotify links here; null where that can't be chosen. */
  let opensLinks = $state<boolean | null>(null);
  onMount(() => { api.opensLinks().then((v) => (opensLinks = v), () => {}); });

  /** Whether the app starts with the computer; null where that can't be chosen. */
  let autostart = $state<boolean | null>(null);
  onMount(() => { api.autostart().then((v) => (autostart = v), () => {}); });

  const REPORT = "https://github.com/Krkr8/lightsound/issues/new";
  let copied = $state(false);
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(await api.report());
      copied = true;
    } catch (e) {
      notify.error(e);
    }
  }

  // Device name: what Spotify's device list calls this computer.
  let deviceDraft = $state("");
  let renaming = $state(false);
  const savedName = $derived(settings?.device_name ?? "");
  const nameChanged = $derived(deviceDraft.trim() !== savedName);
  $effect(() => {
    deviceDraft = savedName; // follow the stored value (first load, reset, failed save)
  });
  async function renameDevice(name: string) {
    if (!settings || renaming) return;
    renaming = true;
    try {
      settings = await api.renameDevice(name);
      notify.show("Renamed. LightSound is restarting under the new name.");
    } catch (e) {
      notify.error(e);
      deviceDraft = savedName;
    } finally {
      renaming = false;
    }
  }

  let detailsConnected = $state(false);
  let keepsSignIn = $state(true);
  let connecting = $state(false);
  async function connectDetails() {
    connecting = true;
    try {
      await api.connectPlayback();
      detailsConnected = (await api.authStatus()).streaming;
    } catch (e) {
      notify.error(e);
    } finally {
      connecting = false;
    }
  }

  onMount(() => {
    api.authStatus().then((a) => { detailsConnected = a.streaming; keepsSignIn = a.keepsSignIn; }).catch(() => {});
    api.getSettings().then((s) => (settings = s)).catch(notify.error);
    appVersion().then((v) => (version = v ?? "")).catch(() => {});
  });

  let queue: Promise<unknown> = Promise.resolve();
  /** The cache limit was changed here; it applies at the next start. */
  let cacheChanged = $state(false);
  const sizeLabel = (mb: number) => (mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`);

  /** Shows the change right away and saves in order; a failed save reloads what is really stored. */
  function save(patch: { closeToTray?: boolean; diskCacheMb?: number }) {
    if (!settings) return;
    settings = {
      ...settings,
      close_to_tray: patch.closeToTray ?? settings.close_to_tray,
      disk_cache_mb: patch.diskCacheMb ?? settings.disk_cache_mb,
    };
    queue = queue.then(() => api.updateSettings(patch)).catch(async (e) => {
      notify.error(e);
      settings = await api.getSettings().catch(() => settings);
      cacheChanged = false;
    });
  }
</script>

<div class="page" use:keepScroll={entry}>
  <h1>Settings</h1>

  {#if !settings}
    <p class="loading">Loading your settings…</p>
  {:else}
    <section aria-labelledby="playback">
      <h2 id="playback">Playback</h2>
      <div class="row">
        <div class="text">
          <label class="row-label" for="device-name">Device name</label>
          <span class="desc">How this computer appears in Spotify's device list. Changing it restarts the player, so music stops for a moment.</span>
        </div>
        <form class="rename" onsubmit={(e) => { e.preventDefault(); if (nameChanged) renameDevice(deviceDraft); }}>
          <input id="device-name" type="text" bind:value={deviceDraft} placeholder={APP_NAME} maxlength={MAX_DEVICE_NAME}
            spellcheck="false" autocomplete="off" disabled={renaming} />
          <button class="action primary" type="submit" disabled={!nameChanged || renaming}>{renaming ? "Saving…" : "Save"}</button>
          {#if savedName}<button class="action" type="button" disabled={renaming} onclick={() => renameDevice("")}>Reset</button>{/if}
        </form>
      </div>

      <div class="row">
        <div class="text">
          <span class="row-label" id="tray-label">Close button keeps music playing in the tray</span>
          <span class="desc">Closing the window hides {APP_NAME} instead of quitting. Quit from the tray icon.</span>
        </div>
        <button class="switch" role="switch" aria-checked={settings.close_to_tray} aria-labelledby="tray-label"
          onclick={() => save({ closeToTray: !settings!.close_to_tray })}>
          <span class="knob"></span>
        </button>
      </div>

      {#if autostart !== null}
        <div class="row">
          <div class="text">
            <span class="row-label" id="autostart-label">Start with the computer</span>
            <span class="desc">{APP_NAME} starts without a window. Open it from the tray icon or your apps.</span>
          </div>
          <button class="switch" role="switch" aria-checked={autostart} aria-labelledby="autostart-label"
            onclick={() => api.setAutostart(!autostart).then((v) => (autostart = v), notify.error)}>
            <span class="knob"></span>
          </button>
        </div>
      {/if}

      <div class="row">
        <div class="text">
          <label class="row-label" for="disk-cache">Disk space for played songs</label>
          <span class="desc" role="status">
            {#if cacheChanged}The new limit applies after a restart.
            {:else}Songs and covers are kept on this computer so they don't download again. The oldest go first.{/if}
          </span>
        </div>
        <div class="control">
          {#if cacheChanged}<button class="action" onclick={() => queue.then(() => api.restartApp()).catch(notify.error)}>Restart now</button>{/if}
          <select id="disk-cache" value={settings.disk_cache_mb}
            onchange={(e) => { save({ diskCacheMb: Number(e.currentTarget.value) }); cacheChanged = true; }}>
            {#each DISK_CACHE_MB as mb (mb)}<option value={mb}>{sizeLabel(mb)}</option>{/each}
          </select>
        </div>
      </div>
    </section>

    {#if opensLinks !== null}
      <section aria-labelledby="links">
        <h2 id="links">Links</h2>
        <div class="row">
          <div class="text">
            <span class="row-label">Open Spotify links in {APP_NAME}</span>
            <span class="desc" role="status">
              {#if opensLinks}Links that start with spotify: open here. To change that, choose another app in your desktop's settings.
              {:else}Links that start with spotify: open in another app, or not at all.{/if}
            </span>
          </div>
          <button class="outline" disabled={opensLinks} onclick={() => api.openLinksHere().then((v) => (opensLinks = v), notify.error)}>
            {opensLinks ? "On" : "Turn on"}
          </button>
        </div>
      </section>
    {/if}

    <section aria-labelledby="account">
      <h2 id="account">Account</h2>
      {#if !keepsSignIn}<p class="notice"><KeyringNotice /></p>{/if}
      <div class="row">
        <div class="text">
          <span class="row-label">Artist and playlist details</span>
          <span class="desc">Popular songs, monthly listeners, play counts, and playlists Spotify doesn't open to other apps.</span>
        </div>
        <button class="outline" disabled={detailsConnected || connecting} onclick={connectDetails}>
          {detailsConnected ? "Connected" : connecting ? "Waiting for the browser…" : "Connect"}
        </button>
      </div>
      <div class="row">
        <div class="text">
          <span class="row-label">Log out</span>
          <span class="desc">Forget your Spotify logins and Client ID on this computer.</span>
        </div>
        <button class="outline" onclick={() => (ui.confirmLogOut = true)}>Log out</button>
      </div>
    </section>

    <section aria-labelledby="about">
      <h2 id="about">About</h2>
      <div class="row">
        <div class="text">
          <span class="row-label">{APP_NAME} {version || updater.info?.current || ""}</span>
          <span class="desc">Not affiliated with Spotify.</span>
        </div>
      </div>
      <div class="row">
        <div class="text">
          <span class="row-label">Updates</span>
          <span class="desc" role="status">
            {#if updater.phase === "error"}{updater.error}
            {:else if updater.phase === "current"}You have the latest version.
            {:else if updater.info?.available && !updater.info.canInstall}Version {updater.info.latest} is out. This copy can't update itself, so download it from the release page.
            {:else if updater.info?.available}Version {updater.info.latest} is ready. Installing restarts the app{updater.info.kind === "rpm" || updater.info.kind === "deb" ? " and asks for your password" : ""}.
            {:else}New versions come from the project's GitHub releases.{/if}
          </span>
        </div>
        {#if updater.info?.available && !updater.info.canInstall}
          <button class="action" onclick={() => openExternal(updater.info!.pageUrl).catch(notify.error)}>Open release page</button>
        {:else if updater.info?.available}
          <button class="action primary" disabled={isBusy(updater.phase)} onclick={() => updater.install()}>
            {updater.phase === "error" ? "Try again" : updateLabel(updater.phase, updater.info, updater.progress)}
          </button>
        {:else}
          <button class="action" disabled={isBusy(updater.phase)} onclick={() => updater.check()}>
            {updater.phase === "checking" ? "Checking…" : "Check for updates"}
          </button>
        {/if}
      </div>
      <div class="row">
        <div class="text">
          <span class="row-label">Report a problem</span>
          <span class="desc" role="status">
            {#if copied}Copied. Paste it into your report.
            {:else}The details are the version, your system, request counts and recent errors. They leave out your sign-in, name and music.{/if}
          </span>
        </div>
        <div class="control">
          <button class="action" onclick={copyReport}>Copy details</button>
          <button class="action" onclick={() => openExternal(REPORT).catch(notify.error)}>Open report page</button>
        </div>
      </div>
    </section>
  {/if}
</div>

<style>
  .action {
    flex: none; height: 32px; padding: 0 16px; border-radius: 16px; font-size: 14px; font-weight: 700; white-space: nowrap;
    box-shadow: inset 0 0 0 1px var(--text-3);
  }
  .action:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--text); transform: scale(1.04); }
  .action.primary { background: var(--accent); color: var(--accent-ink); box-shadow: none; }
  .action.primary:hover:not(:disabled) { background: var(--accent-hover); }
  .action:disabled { opacity: 1; cursor: progress; }
  .action.primary:disabled { opacity: 0.4; cursor: default; }
  .notice { margin: 0 0 var(--sp-8); padding: 12px 16px; border-radius: 6px; background: var(--elevated); font-size: 14px; line-height: 1.5; }
  .rename { flex: none; display: flex; align-items: center; gap: 8px; }
  .rename input {
    width: 200px; height: 32px; padding: 0 12px; border: 0; border-radius: 4px; outline: none;
    background: var(--elevated); color: var(--text); font-size: 14px; box-shadow: inset 0 0 0 1px var(--hover);
  }
  .rename input:hover { box-shadow: inset 0 0 0 1px var(--text-3); }
  .rename input:focus { box-shadow: inset 0 0 0 2px var(--text); }
  .rename input::placeholder { color: var(--text-2); }
  .control { flex: none; display: flex; align-items: center; gap: 8px; }
  select {
    appearance: none; width: 104px; height: 32px; padding: 0 32px 0 12px; border: 0; border-radius: 4px; outline: none; cursor: pointer;
    color: var(--text); font: inherit; font-size: 14px; color-scheme: dark; box-shadow: inset 0 0 0 1px var(--hover);
    background: var(--elevated) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23b3b3b3' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 8px center;
  }
  select:hover { box-shadow: inset 0 0 0 1px var(--text-3); }
  select:focus-visible { box-shadow: inset 0 0 0 2px var(--text); }
  .page { height: 100%; overflow-y: auto; padding: 24px 32px 48px; }
  .page > * { max-width: 760px; }
  h1 { margin: 8px 0 24px; font-size: 32px; letter-spacing: -0.02em; }
  section { padding-bottom: 24px; }
  h2 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
  .loading { color: var(--text-2); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 12px 0; }
  .text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .row-label { padding: 0; font-size: 14px; color: var(--text); }
  .desc { margin: 4px 0 0; font-size: 13px; line-height: 1.45; color: var(--text-2); }
  .text .desc { margin: 0; }
  .switch {
    flex: none; position: relative; width: 40px; height: 22px; border-radius: 11px;
    background: var(--text-3); transition: background-color 0.15s;
  }
  .switch:hover:not(:disabled) { background: var(--text-2); }
  .switch[aria-checked="true"] { background: var(--accent); }
  .switch[aria-checked="true"]:hover:not(:disabled) { background: var(--accent-hover); }
  .knob {
    position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
    background: #000; transition: translate 0.15s;
  }
  .switch[aria-checked="true"] .knob { translate: 18px 0; }
  .outline {
    flex: none; height: 32px; padding: 0 16px; border-radius: 16px; font-size: 14px; font-weight: 700;
    box-shadow: inset 0 0 0 1px var(--text-3);
  }
  .outline:hover { box-shadow: inset 0 0 0 1px var(--text); transform: scale(1.04); }
</style>
