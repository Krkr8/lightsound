<script lang="ts">
  import { Check, Copy } from "@lucide/svelte";
  import { api, type AuthStatus } from "../lib/ipc";
  import { APP_NAME } from "../lib/app";
  import { isSetUp } from "../lib/auth";
  import { openExternal } from "../lib/transport";
  import KeyringNotice from "./KeyringNotice.svelte";

  let { status, ondone }: { status: AuthStatus; ondone: () => void } = $props();

  const REDIRECT = "http://127.0.0.1:8989/callback";
  const DASHBOARD = "https://developer.spotify.com/dashboard";
  const GUIDE = "https://github.com/Krkr8/lightsound/blob/main/docs/setup.md";
  let clientId = $state("");
  let busy = $state<null | "id" | "playback" | "library">(null);
  let error = $state<string | null>(null);
  let copied = $state(false);
  let skipped = $state(false);
  let local = $state<AuthStatus>({ hasClientId: false, streaming: false, streamingSaved: false, needsReconnect: false, library: false, keepsSignIn: true });

  $effect(() => {
    local = { ...status };
  });

  async function step(kind: "id" | "playback" | "library", fn: () => Promise<void>) {
    busy = kind;
    error = null;
    try {
      await fn();
      local = await api.authStatus();
      if (isSetUp(local)) ondone();
    } catch (e) {
      error = String(e);
    } finally {
      busy = null;
    }
  }

  function copy() {
    navigator.clipboard.writeText(REDIRECT).then(
      () => {
        copied = true;
        error = null;
        setTimeout(() => (copied = false), 1500);
      },
      () => { error = "Couldn't copy. Select the address and copy it by hand."; },
    );
  }
</script>

<div class="wrap">
  <div class="card">
    <h1>Set up {APP_NAME}</h1>
    <p class="lead">You need Spotify Premium. Setup takes about two minutes and happens once.</p>
    {#if !local.keepsSignIn}<p class="notice"><KeyringNotice /></p>{/if}

    <ol>
      <li class:done={local.hasClientId}>
        <h2>1. Add your Client ID</h2>
        <p>
          Open <button class="link here" onclick={() => openExternal(DASHBOARD)}>developer.spotify.com/dashboard</button>, create an
          app, tick “Web API” and “Web Playback SDK”, and add this redirect URI exactly as shown (no trailing slash, <code class="inline">127.0.0.1</code> not <code class="inline">localhost</code>).
          Click <strong>Add</strong>, then <strong>Save</strong> at the bottom of the page:
        </p>
        <div class="uri">
          <code>{REDIRECT}</code>
          <button class="copy" onclick={copy} aria-label="Copy redirect URI">
            {#if copied}<Check size={16} />{:else}<Copy size={16} />{/if}
          </button>
        </div>
        <p>
          Then paste the app's Client ID here. It stays on this computer.
          <button class="link" onclick={() => openExternal(GUIDE)}>Open the setup guide</button>
        </p>
        <form onsubmit={(e) => { e.preventDefault(); step("id", () => api.saveClientId(clientId)); }}>
          <input bind:value={clientId} placeholder={local.hasClientId ? "Client ID saved. Paste a new one to replace it" : "32-character Client ID"}
            spellcheck="false" autocomplete="off" />
          <button class="btn" disabled={busy !== null || clientId.trim().length === 0}>
            {busy === "id" ? "Saving…" : "Save Client ID"}
          </button>
        </form>
      </li>

      <li class:done={local.streaming || skipped}>
        <h2>2. Connect artist and playlist details (optional)</h2>
        <p>Your browser opens Spotify's sign-in. This lets {APP_NAME} show artist top tracks, monthly listeners, play counts and more playlist details. You can skip it.</p>
        <div class="row">
          <button class="btn" disabled={busy !== null || local.streaming} onclick={() => step("playback", api.connectPlayback)}>
            {local.streaming ? "Connected" : busy === "playback" ? "Waiting for the browser…" : "Connect"}
          </button>
          {#if !local.streaming && busy !== "playback"}
            <button class="link" disabled={busy !== null} onclick={() => (skipped = true)}>{skipped ? "Skipped" : "Skip"}</button>
          {/if}
          {#if busy === "playback"}<button class="link" onclick={() => api.cancelLogin()}>Cancel</button>{/if}
        </div>
      </li>

      <li class:done={local.library}>
        <h2>3. Connect your library</h2>
        <p>Approve access to your playlists and saved music.</p>
        <div class="row">
          <button class="btn" disabled={busy !== null || !local.hasClientId || local.library} onclick={() => step("library", api.connectLibrary)}>
            {local.library ? "Library connected" : busy === "library" ? "Waiting for the browser…" : "Connect library"}
          </button>
          {#if busy === "library"}<button class="link" onclick={() => api.cancelLogin()}>Cancel</button>{/if}
        </div>
        {#if busy === "library"}
          <p class="hint">
            Browser says <strong>“redirect_uri: Not matching configuration”</strong>? The redirect URI saved in your Spotify app
            isn't exactly <code class="inline">{REDIRECT}</code>. Fix it in the dashboard, click Save, press Cancel here and try again.
          </p>
        {/if}
      </li>
    </ol>

    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
</div>

<style>
  .wrap {
    height: 100%; overflow-y: auto; display: grid; place-items: center; padding: 32px 16px;
    background: radial-gradient(circle at 30% 0%, color-mix(in srgb, var(--accent) 35%, #000) 0, #000 60%);
  }
  .card { width: min(560px, 100%); background: var(--panel); border-radius: 12px; padding: 32px; }
  h1 { margin: 0 0 8px; font-size: 28px; letter-spacing: -0.02em; }
  .lead { margin: 0 0 24px; color: var(--text-2); }
  .notice { margin: 0 0 24px; padding: 12px 16px; border-radius: 6px; background: var(--elevated); font-size: 14px; line-height: 1.5; }
  ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 24px; }
  li { padding-left: 16px; border-left: 2px solid var(--hover); }
  li.done { border-color: var(--accent); }
  h2 { margin: 0 0 6px; font-size: 16px; }
  p { margin: 0 0 10px; color: var(--text-2); line-height: 1.5; }
  .uri { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; padding: 8px 8px 8px 12px; border-radius: 6px; background: var(--elevated); }
  code { flex: 1; font-size: 13px; user-select: all; }
  .copy { width: 28px; height: 28px; border-radius: 4px; display: grid; place-items: center; color: var(--text-2); }
  .copy:hover { color: var(--text); background: var(--hover); }
  form { display: flex; gap: 8px; flex-wrap: wrap; }
  input {
    flex: 1 1 260px; height: 40px; padding: 0 12px; border-radius: 6px;
    background: var(--elevated); border: 1px solid var(--hover); outline: none; font-family: ui-monospace, monospace; font-size: 13px;
  }
  input:focus { border-color: var(--text-2); }
  .btn {
    height: 40px; padding: 0 20px; border-radius: 20px; font-weight: 700;
    background: var(--accent); color: var(--accent-ink);
  }
  .btn:hover:not(:disabled) { background: var(--accent-hover); }
  .row { display: flex; align-items: center; gap: 16px; }
  .link { color: var(--text-2); text-decoration: underline; }
  .link:hover { color: var(--text); }
  .link.here { color: var(--text); font-weight: 700; }
  .hint { margin-top: 12px; padding: 10px 12px; border-radius: 6px; background: var(--elevated); font-size: 13px; }
  code.inline { font-size: 12px; padding: 1px 4px; border-radius: 3px; background: var(--elevated); color: var(--text); }
  .error { margin-top: 20px; padding: 12px; border-radius: 6px; background: color-mix(in srgb, var(--danger) 18%, transparent); color: var(--text); }
</style>
