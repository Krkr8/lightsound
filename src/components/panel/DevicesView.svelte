<script lang="ts">
  import { onMount } from "svelte";
  import { MonitorSpeaker, Laptop, Smartphone, Speaker, Tv, ExternalLink } from "@lucide/svelte";
  import { openExternal } from "../../lib/transport";
  import { api, type Device } from "../../lib/ipc";
  import { latestOnly } from "../../lib/async";
  import { isOwnDevice } from "../../lib/collections";
  import { notify } from "../../lib/notify.svelte";
  import { overlayScroll } from "../../lib/scrollbar";
  import PanelHeader from "./PanelHeader.svelte";

  /** Spotify's "Connect" panel: the device playing now, then the others to switch to. */
  let devices = $state<Device[] | null>(null);
  /** This computer's custom Connect name, if the user set one in Settings. */
  let ownName = $state<string | null>(null);
  let error = $state<string | null>(null);
  let switching = $state<string | null>(null);

  const load = latestOnly(
    () => api.devices(),
    (d) => { devices = d; error = null; looking = false; },
    (e) => { error = String(e).replace(/^Error: /, ""); looking = false; },
  );
  /** Coming back to the window often means a phone was just picked up; each look is a Web API call, though. */
  const AGAIN_MS = 5000;
  let lookedAt = 0;
  let looking = $state(false);
  function look() {
    lookedAt = Date.now();
    looking = true;
    load();
  }
  onMount(() => {
    api.getSettings().then((s) => (ownName = s.device_name)).catch(() => {});
    look();
  });

  async function pick(d: Device) {
    if (!d.id || d.is_active || switching) return;
    switching = d.id;
    try {
      await api.transferPlayback(d.id, true);
      devices = (devices ?? []).map((x) => ({ ...x, is_active: x.id === d.id }));
    } catch (e) {
      notify.error(e);
    } finally {
      switching = null;
    }
  }

  const active = $derived(devices?.find((d) => d.is_active) ?? devices?.find((d) => isOwnDevice(d.name, ownName)) ?? null);
  const others = $derived((devices ?? []).filter((d) => d !== active));
  const label = (d: Device) => (isOwnDevice(d.name, ownName) ? "This computer" : d.name);
  const iconFor = (type: string) =>
    ({ computer: Laptop, smartphone: Smartphone, speaker: Speaker, tv: Tv })[type.toLowerCase()] ?? MonitorSpeaker;
  const help = [
    { label: "Don't see your device?", url: "https://support.spotify.com/article/spotify-connect/" },
    { label: "What can I connect to?", url: "https://www.spotify.com/connect/" },
  ];
</script>

<svelte:window onfocus={() => { if (Date.now() - lookedAt > AGAIN_MS) look(); }} />

<PanelHeader title="Connect" titleRegion="dev-title:text" closeRegion="dev-close" />
<div class="body" use:overlayScroll>
  {#if error && !devices}
    <p class="hint">Couldn't find your devices. {error}</p>
  {:else if !devices}
    <p class="hint">Looking for devices…</p>
  {:else}
    {#if active}
      {@const Icon = iconFor(active.type)}
      <div class="card">
        <div class="current" data-region="dev-current">
          <span data-region="dev-current-icon"><Icon size={24} /></span>
          <span class="ellipsis">{label(active)}</span>
        </div>
      </div>
    {/if}
    {#if others.length}
      <ul data-region="dev-list">
        {#each others as d, i (d.id ?? d.name)}
          {@const Icon = iconFor(d.type)}
          <li data-region={i === 0 ? "dev-item" : undefined}>
            <button class="dev" disabled={!d.id || switching !== null} onclick={() => pick(d)}>
              <span class="icon" data-region={i === 0 ? "dev-item-icon" : undefined}><Icon size={24} /></span>
              <span class="text">
                <span class="name ellipsis" data-region={i === 0 ? "dev-item-title:text" : undefined}>{label(d)}</span>
                <span class="sub ellipsis">{switching === d.id ? "Connecting…" : isOwnDevice(d.name) ? d.name : d.type}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="hint">No other devices found. Open Spotify on your phone or speaker, then look again.</p>
    {/if}
  {/if}
  {#if devices || error}
    <button class="again" disabled={looking} onclick={look}>{looking ? "Looking…" : "Look again"}</button>
  {/if}
  <div class="help">
    {#each help as h, i}
      <button class="link-row" data-region={i === 0 ? "dev-help" : undefined} onclick={() => openExternal(h.url).catch(() => {})}>
        <span>{h.label}</span><ExternalLink size={16} />
      </button>
    {/each}
  </div>
</div>

<style>
  /* Measured: current device card (#1f1f1f) with a 48 px row (8/20 px padding, 24 px icon, accent
     text); device rows 59 px with 24 px icons 12 px in; help rows 56 px at the bottom. */
  .body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; padding: 0 var(--sp-8) var(--sp-16); }
  .card { padding: var(--sp-8) 0; border-radius: var(--radius); background: var(--elevated); margin-bottom: var(--sp-16); }
  .current { display: flex; align-items: center; gap: 8px 12px; height: 48px; padding: 8px 20px; border-radius: var(--radius-card); color: var(--accent-hover); font-size: var(--fs-md); }
  .current span { display: grid; }
  ul { list-style: none; margin: 0; padding: 0; }
  .dev { width: 100%; display: flex; align-items: center; gap: var(--sp-12); min-height: 59px; padding: 8px 12px; border-radius: var(--radius-card); text-align: left; }
  .dev:hover:not(:disabled) { background: var(--tinted); }
  .icon { flex: none; display: grid; color: var(--text-2); }
  .text { display: flex; flex-direction: column; min-width: 0; }
  .name { font-size: var(--fs-md); line-height: var(--lh-md); }
  .sub { font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
  .hint { padding: 0 var(--sp-8); color: var(--text-2); font-size: var(--fs-sm); line-height: 1.5; }
  .again {
    align-self: flex-start; height: 32px; margin: var(--sp-8) var(--sp-8) 0; padding: 0 var(--sp-16); border-radius: var(--radius-pill);
    background: var(--hover); font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--text);
  }
  .again:hover:not(:disabled) { background: var(--tinted); }
  .again:disabled { opacity: 0.5; }
  .help { margin-top: auto; padding-top: var(--sp-16); }
  .link-row {
    width: 100%; height: 56px; display: flex; align-items: center; justify-content: space-between; gap: 8px 12px;
    padding: 8px 12px; border-radius: var(--radius-card); font-size: var(--fs-md); text-align: left;
  }
  .link-row:hover { background: var(--tinted); }
</style>
