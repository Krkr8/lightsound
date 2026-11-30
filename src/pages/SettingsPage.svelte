<script lang="ts">
  import { onMount } from "svelte";
  import { api, type EngineName, type Settings } from "../lib/ipc";
  import { APP_NAME } from "../lib/app";
  import { engine } from "../lib/engine.svelte";
  import { notify } from "../lib/notify.svelte";
  import { ui } from "../lib/ui.svelte";
  import { isBusy, updateLabel, updater } from "../lib/updater.svelte";
  import { openExternal } from "../lib/transport";
  import { appVersion } from "../lib/transport";
  import { MAX_DEVICE_NAME } from "../lib/collections";

  let settings = $state<Settings | null>(null);

  const engines: { value: EngineName; label: string; description: string }[] = [
    {
      value: "browser",
      label: "Standard (recommended)",
      description: "Plays through Spotify's official web player running invisibly in the background. Works with every Premium account.",
    },
    {
      value: "librespot",
      label: "Lightweight (older accounts only)",
      description: "Uses less memory, but Spotify blocks it for accounts created after 2024.",
    },
  ];

  /** The engine in use was read at startup; a different saved choice waits for a restart. */
  const needsRestart = $derived(!!settings && !!engine.engine && settings.engine !== engine.engine);

  let version = $state("");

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
      notify.show(settings.engine === "browser" ? "Renamed. The player is restarting under the new name." : "Renamed. Restart the app to use the new name.");
    } catch (e) {
      notify.error(e);
      deviceDraft = savedName;
    } finally {
      renaming = false;
    }
  }

  onMount(() => {
    api.getSettings().then((s) => (settings = s)).catch(notify.error);
    appVersion().then((v) => (version = v ?? "")).catch(() => {});
  });

  let queue: Promise<unknown> = Promise.resolve();

  /** Shows the change right away and saves in order; a failed save reloads what is really stored. */
  function save(patch: { engine?: EngineName; closeToTray?: boolean }) {
    if (!settings) return;
    settings = {
      ...settings,
      engine: patch.engine ?? settings.engine,
      close_to_tray: patch.closeToTray ?? settings.close_to_tray,
    };
    queue = queue.then(() => api.updateSettings(patch)).catch(async (e) => {
      notify.error(e);
      settings = await api.getSettings().catch(() => settings);
    });
  }
</script>

<div class="page">
  <h1>Settings</h1>

  {#if !settings}
    <p class="loading">Loading your settings…</p>
  {:else}
    <section aria-labelledby="playback">
      <h2 id="playback">Playback</h2>
      <fieldset>
        <legend class="row-label">Playback engine</legend>
        <p class="desc">How {APP_NAME} plays music on this computer.</p>
        <div class="choices">
          {#each engines as e (e.value)}
            <label class="choice" class:checked={settings.engine === e.value}>
              <input type="radio" name="engine" value={e.value} checked={settings.engine === e.value}
                onchange={() => save({ engine: e.value })} />
              <span class="text">
                <span class="choice-label">{e.label}</span>
                <span class="desc">{e.description}</span>
              </span>
            </label>
          {/each}
        </div>
        {#if needsRestart}<p class="notice" role="status">Restart the app to switch engines.</p>{/if}
      </fieldset>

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
    </section>

    <section aria-labelledby="account">
      <h2 id="account">Account</h2>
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
  .rename { flex: none; display: flex; align-items: center; gap: 8px; }
  .rename input {
    width: 200px; height: 32px; padding: 0 12px; border: 0; border-radius: 4px; outline: none;
    background: var(--elevated); color: var(--text); font-size: 14px; box-shadow: inset 0 0 0 1px var(--hover);
  }
  .rename input:hover { box-shadow: inset 0 0 0 1px var(--text-3); }
  .rename input:focus { box-shadow: inset 0 0 0 2px var(--text); }
  .rename input::placeholder { color: var(--text-3); }
  .page { height: 100%; overflow-y: auto; padding: 24px 32px 48px; }
  .page > * { max-width: 760px; }
  h1 { margin: 8px 0 24px; font-size: 32px; letter-spacing: -0.02em; }
  section { padding-bottom: 24px; }
  h2 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
  .loading { color: var(--text-2); }
  fieldset { margin: 0 0 4px; padding: 0; border: 0; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 12px 0; }
  .text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .row-label { padding: 0; font-size: 14px; color: var(--text); }
  .desc { margin: 4px 0 0; font-size: 13px; line-height: 1.45; color: var(--text-2); }
  .text .desc { margin: 0; }
  .choices { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
  .choice {
    display: flex; align-items: flex-start; gap: 12px; padding: 12px 16px; border-radius: var(--radius);
    background: var(--panel-2); cursor: pointer;
  }
  .choice:hover { background: var(--elevated); }
  .choice.checked { box-shadow: inset 0 0 0 1px var(--hover); background: var(--elevated); }
  .choice-label { font-size: 14px; font-weight: 600; }
  input[type="radio"] {
    flex: none; appearance: none; width: 16px; height: 16px; margin: 2px 0 0; border-radius: 50%;
    border: 1px solid var(--text-3); background: none; cursor: pointer;
  }
  input[type="radio"]:hover { border-color: var(--text); }
  input[type="radio"]:checked { border: 5px solid var(--accent); background: var(--text); }
  .notice {
    margin: 12px 0 0; padding: 10px 12px; border-radius: 6px; font-size: 13px;
    background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--text);
  }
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
