<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { api, events, type AuthStatus } from "./lib/ipc";
  import { player, emptyState } from "./lib/player.svelte";
  import { followSong, nextSecond } from "./lib/songClock";
  import { page } from "./lib/page.svelte";
  import { showState } from "./lib/playback";
  import { RelaySession, SdkFrameSession, installMediaSession, plainMetadata, sdkFrame } from "./lib/mediaSession";
  import { engine } from "./lib/engine.svelte";
  import { updater } from "./lib/updater.svelte";
  import { library } from "./lib/library.svelte";
  import { router } from "./lib/router.svelte";
  import { isSetUp } from "./lib/auth";
  import { notify } from "./lib/notify.svelte";
  import { startSdkSession } from "./lib/sdkSession";
  import { limitMessage } from "../core/limitText";
  import { ui } from "./lib/ui.svelte";
  import ContextMenu from "./components/ContextMenu.svelte";
  import AddMenu from "./components/AddMenu.svelte";
  import ConfirmDialog from "./components/ConfirmDialog.svelte";
  import EditPlaylistDialog from "./components/EditPlaylistDialog.svelte";
  import { editPlaylist } from "./lib/dialogs.svelte";
  import { addMenu } from "./lib/addMenu.svelte";
  import { createPlaylist, openLink } from "./lib/actions";
  import { parseLink } from "../core/links";
  import { installTooltips } from "./lib/tooltip";
  import TopBar from "./components/TopBar.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import PlayerBar from "./components/PlayerBar.svelte";
  import PlayerStatus from "./components/PlayerStatus.svelte";
  import RightPanel from "./components/RightPanel.svelte";
  import Onboarding from "./components/Onboarding.svelte";
  import ReconnectBanner from "./components/ReconnectBanner.svelte";
  import ResizeBar from "./components/ResizeBar.svelte";
  import { clampPanelWidth, PANEL_MAX, PANEL_MIN, RAIL, PAD, GAP } from "./lib/layout";
  import LogOutDialog from "./components/LogOutDialog.svelte";
  import ShortcutsDialog from "./components/ShortcutsDialog.svelte";
  import { installShortcuts } from "./lib/shortcutActions";
  import HomePage from "./pages/HomePage.svelte";
  import PlaylistPage from "./pages/PlaylistPage.svelte";
  import SearchPage from "./pages/SearchPage.svelte";
  import LibraryPage from "./pages/LibraryPage.svelte";
  import LikedPage from "./pages/LikedPage.svelte";
  import AlbumPage from "./pages/AlbumPage.svelte";
  import ArtistPage from "./pages/ArtistPage.svelte";
  import SettingsPage from "./pages/SettingsPage.svelte";
  import SectionPage from "./pages/SectionPage.svelte";
  import LyricsPage from "./pages/LyricsPage.svelte";

  let status = $state<AuthStatus | null>(null);
  let shownLimit = 0;

  const ready = $derived(status !== null && isSetUp(status));
  const showError = notify.show;
  const route = $derived(router.current);
  /** Pages remount (and so start at the top) per route, except while refining a search. */
  const pageKey = $derived(route.name === "search" ? "search" : JSON.stringify(route));

  async function refreshStatus() {
    status = await api.authStatus();
  }

  /** Back to setup: drop what belonged to the old login so it doesn't flash on the next one. */
  function loggedOut() {
    player.state = emptyState();
    router.reset();
    refreshStatus();
  }

  // The time and the progress bar move once a second, and not at all while nobody can see them.
  $effect(() => {
    if (!page.visible) return;
    player.now = Date.now();
    return followSong(player.state, nextSecond, () => { player.now = Date.now(); });
  });
  $effect(() => { if (page.visible) player.show(); });

  let syncMedia: () => void = () => {};
  $effect(() => { void player.state; syncMedia(); });

  onMount(() => {
    const unlisten = [
      events.onPlayerState(showState),
      events.onStartupDone(refreshStatus),
      events.onPlayerConnected(refreshStatus),
      events.onPlayerDisconnected(() => {
        player.state = { ...player.state, playing: false };
        showError("Lost the connection to Spotify. Reconnecting…");
        refreshStatus();
      }),
      events.onRateLimited((until) => {
        if (until !== shownLimit) { shownLimit = until; showError(limitMessage(until)); }
      }),
      events.onLink(() => { if (ready) void openGivenLink(); }),
      events.onAuthRevoked(() => {
        showError("Your Spotify library access expired. Connect your library again.");
        refreshStatus();
      }),
    ];
    const stopEngine = engine.init();
    const stopUpdater = updater.init();
    const stopTips = installTooltips();
    const stopKeys = installShortcuts();
    // Linux: the notification follows the SDK's iframe (it plays the audio); see SdkFrameSession.
    // Windows: the app shell publishes the flyout itself (window.lightsound.media).
    const shell = window.lightsound?.media;
    const mediaFrame = new SdkFrameSession(() => sdkFrame());
    const mediaTarget = shell ? new RelaySession((st) => shell.update(st)) : mediaFrame;
    const stopShellMedia = shell?.onAction((a) => mediaTarget.act(a)) ?? (() => {});
    const onMessage = (e: MessageEvent) => { if (!shell) mediaFrame.onMessage(e); };
    window.addEventListener("message", onMessage);
    syncMedia = installMediaSession({ session: mediaTarget, api, get: () => player.state, makeMetadata: plainMetadata });
    const mediaTick = setInterval(() => syncMedia(), 5000);
    refreshStatus();
    api.playerState().then((s) => { if (s.trackUri) player.state = s; }).catch(() => {});
    const onResize = () => { ui.windowWidth = window.innerWidth; ui.windowHeight = window.innerHeight; };
    window.addEventListener("resize", onResize);
    return () => {
      clearInterval(mediaTick);
      window.removeEventListener("message", onMessage);
      stopShellMedia();
      window.removeEventListener("resize", onResize);
      stopEngine();
      stopUpdater();
      stopTips();
      stopKeys();
      unlisten.forEach((p) => p.then((f) => f()));
    };
  });

  $effect(() => ui.remember());

  $effect(() => {
    if (ready) library.load();
  });

  $effect(() => {
    if (ready && page.visible) untrack(() => library.freshen());
  });

  // A Spotify link opened on the desktop, before or after the app started.
  async function openGivenLink() {
    const link = parseLink((await api.takeLink().catch(() => null)) ?? "");
    if (link) void openLink(link);
  }
  $effect(() => { if (ready) untrack(openGivenLink); });

  // The Spotify player lives in this window while the app is set up (inside Electron only).
  $effect(() => {
    if (ready) return startSdkSession();
  });

  const w = $derived(ui.widths);
  /** Dragging the library edge: below 200 px it snaps to the icon rail, as in Spotify. */
  function dragLib(start: number, dx: number) {
    const from = w.libCollapsed ? RAIL : start;
    ui.setPanelPrefs({ lib: clampPanelWidth(from + dx, PANEL_MIN, PANEL_MAX, 200, RAIL) });
  }
  function dragRight(start: number, dx: number) {
    ui.setPanelPrefs({ right: clampPanelWidth(start - dx, PANEL_MIN, PANEL_MAX, 0) });
  }
</script>

{#if status === null}
  <div class="boot"></div>
{:else if !ready}
  <Onboarding {status} ondone={refreshStatus} />
{:else}
  <div
    class="app"
    class:no-right={!ui.rightOpen}
    style:grid-template-columns={ui.rightOpen ? `${w.lib}px minmax(0, 1fr) ${w.right}px` : `${w.lib}px minmax(0, 1fr)`}
  >
    <TopBar />
    <Sidebar collapsed={w.libCollapsed} oncreate={() => createPlaylist()} />
    <ResizeBar left={PAD + w.lib} label="Resize Your Library" width={w.lib} ondrag={dragLib} region="resize-left" />
    <main data-region="main">
      {#if status.needsReconnect}<ReconnectBanner ondone={refreshStatus} />{/if}
      <div class="page-slot">
        {#key pageKey}
          {#if route.name === "playlist"}
            <PlaylistPage id={route.id} onerror={showError} />
          {:else if route.name === "search"}
            <SearchPage q={route.q} />
          {:else if route.name === "library"}
            <LibraryPage />
          {:else if route.name === "liked"}
            <LikedPage />
          {:else if route.name === "album"}
            <AlbumPage id={route.id} song={route.song} />
          {:else if route.name === "artist"}
            <ArtistPage id={route.id} />
          {:else if route.name === "section"}
            <SectionPage id={route.id} />
          {:else if route.name === "lyrics"}
            <LyricsPage />
          {:else if route.name === "settings"}
            <SettingsPage />
          {:else}
            <HomePage />
          {/if}
        {/key}
      </div>
    </main>
    {#if ui.rightOpen}
      <ResizeBar left={PAD + w.lib + GAP + w.main} label="Resize the right panel" width={w.right} ondrag={dragRight} />
      <RightPanel />
    {/if}
    <PlayerBar />
    <PlayerStatus needsReconnect={status.needsReconnect} />
  </div>
  <LogOutDialog ondone={loggedOut} />
  <ShortcutsDialog />
{/if}

<ContextMenu />
{#if addMenu.current}<AddMenu />{/if}
<ConfirmDialog />
{#if editPlaylist.current}<EditPlaylistDialog />{/if}
{#if notify.message}<div class="toast" role="status">{notify.message}</div>{/if}

<style>
  .boot { height: 100%; background: var(--bg); }
  .app {
    position: relative;
    height: 100%;
    display: grid;
    /* The nav bar is 64 px tall and the panels start right under it; its last 8 px sit in the gap. */
    grid-template-rows: calc(var(--topbar-h) - var(--gap)) minmax(0, 1fr) var(--player-h) auto;
    grid-template-areas:
      "top top top"
      "side main right"
      "player player player"
      "strip strip strip";
    gap: var(--gap);
    /* No bottom padding: the (usually empty) status-strip row's gap is the 8 px under the player. */
    padding: 0 var(--gap);
  }
  .app.no-right { grid-template-areas: "top top" "side main" "player player" "strip strip"; }
  main {
    grid-area: main; background: var(--panel); border-radius: var(--radius); overflow: hidden; min-height: 0;
    display: grid; grid-template-rows: auto minmax(0, 1fr);
  }
  /* Pages fill the slot (height: 100%) whether or not the reconnect banner sits above them. */
  .page-slot { grid-row: 2; min-height: 0; }
  .toast {
    position: fixed; left: 50%; bottom: calc(var(--player-h) + 24px); translate: -50% 0;
    max-width: min(560px, 90vw); padding: 12px 16px; border-radius: 8px;
    background: #fff; color: #000; font-weight: 600; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  }
</style>
