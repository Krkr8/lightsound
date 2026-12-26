<script lang="ts">
  import { untrack } from "svelte";
  import { ChevronLeft, ChevronRight, House, Search, X } from "@lucide/svelte";
  import { router } from "../lib/router.svelte";
  import { menu } from "../lib/menu.svelte";
  import { ui } from "../lib/ui.svelte";
  import { library } from "../lib/library.svelte";
  import { imageFor } from "../lib/format";
  import Cover from "./Cover.svelte";
  import { parseLink } from "../../core/links";
  import { openLink } from "../lib/actions";
  import UpdateButton from "./UpdateButton.svelte";

  let query = $state("");
  let input = $state<HTMLInputElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** The first search from another page adds one history entry; refining it replaces that entry. */
  function commit(value: string) {
    clearTimeout(timer);
    timer = undefined;
    const link = parseLink(value);
    if (link) {
      query = router.current.name === "search" ? router.current.q : "";
      void openLink(link);
      return;
    }
    const route = { name: "search" as const, q: value };
    if (router.current.name === "search") router.replace(route);
    else router.go(route);
  }
  function oninput(value: string) {
    query = value;
    clearTimeout(timer);
    if (parseLink(value)) return commit(value); // a pasted Spotify link opens what it points to
    timer = setTimeout(() => commit(value), 300);
  }
  function clear() {
    query = "";
    clearTimeout(timer);
    timer = undefined;
    if (router.current.name === "search") router.replace({ name: "search", q: "" });
    input?.focus();
  }

  // Ctrl+K / Ctrl+L: jump to the search field.
  let focusSeen = ui.focusSearch;
  $effect(() => {
    const n = ui.focusSearch;
    if (n === focusSeen) return;
    focusSeen = n;
    input?.focus();
    input?.select();
  });

  // Keep the box in step with the route (back/forward, links). Our own commits land here too with
  // q === query, so nothing visible changes; any other navigation drops a still-pending keystroke.
  $effect(() => {
    const route = router.current;
    untrack(() => {
      clearTimeout(timer);
      timer = undefined;
      query = route.name === "search" ? route.q : "";
    });
  });

  let meBtn = $state<HTMLButtonElement | null>(null);
  /** Clicking the avatar while its menu is open closes it (the window's pointerdown already did). */
  let menuWasOpen = false;
  const menuOpen = $derived(!!meBtn && menu.current?.opener === meBtn);

  function openMenu() {
    if (menuWasOpen || !meBtn) return;
    const r = meBtn.getBoundingClientRect();
    menu.open({ clientX: r.right, clientY: r.bottom + 8 }, [
      { label: "Settings", action: () => router.go({ name: "settings" }) },
      { label: "Log out", action: () => (ui.confirmLogOut = true), divider: true },
    ], meBtn);
  }

  const avatar = $derived(imageFor(library.me?.images, 32));
  const initial = $derived((library.me?.display_name ?? "?").slice(0, 1).toUpperCase());
</script>

<header data-region="global-nav">
  <div class="nav">
    <button class="arrow" aria-label="Go back" data-region="nav-back" disabled={!router.canBack} onclick={() => router.back()}>
      <ChevronLeft size={24} strokeWidth={1.75} />
    </button>
    <button class="arrow" aria-label="Go forward" data-region="nav-forward" disabled={!router.canForward} onclick={() => router.forward()}>
      <ChevronRight size={24} strokeWidth={1.75} />
    </button>
  </div>

  <div class="center">
    <button
      class="home"
      class:active={router.current.name === "home"}
      aria-label="Home"
      data-region="nav-home"
      onclick={() => router.go({ name: "home" })}
    >
      <House size={24} strokeWidth={router.current.name === "home" ? 2.25 : 1.75} />
    </button>
    <label class="search" data-region="nav-search">
      <span class="glass"><Search size={24} strokeWidth={1.75} /></span>
      <input
        bind:this={input}
        data-region="nav-search-input"
        placeholder="What do you want to play?"
        aria-label="Search"
        value={query}
        oninput={(e) => oninput(e.currentTarget.value)}
        onkeydown={(e) => { if (e.key === "Enter") commit(query); else if (e.key === "Escape" && query) clear(); }}
      />
      {#if query}
        <button class="clear" aria-label="Clear search" onclick={clear}><X size={24} strokeWidth={1.75} /></button>
      {/if}
    </label>
  </div>

  <div class="end">
  <UpdateButton />
  <button
    class="me"
    bind:this={meBtn}
    data-region="nav-avatar"
    title={library.me?.display_name ?? ""}
    aria-label="Account"
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    onpointerdown={() => (menuWasOpen = menuOpen)}
    onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") menuWasOpen = false; }}
    onclick={openMenu}
  >
    {#if avatar}
      <Cover src={avatar} size={32} radius={16} />
    {:else}
      <span class="initial">{initial}</span>
    {/if}
  </button>
  </div>
</header>

<style>
  /* Measured: 64 px bar, 8 px padding; arrows start 72 px in; home + search centred in the window,
     search 474 px wide until the window is under 1092 px, then half the window minus 72 px. */
  header {
    grid-area: top;
    position: relative;
    height: var(--topbar-h);
    margin: 0 calc(-1 * var(--gap));
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--sp-8);
    -webkit-app-region: drag;
  }
  header :global(button), header input { -webkit-app-region: no-drag; }
  .nav { display: flex; gap: var(--sp-8); padding-left: var(--sp-64); }
  .arrow {
    width: 24px; height: 48px; padding: 12px 0; border-radius: var(--radius-pill);
    display: flex; align-items: center; gap: var(--sp-8); color: var(--text-2);
  }
  .arrow:hover:not(:disabled) { color: var(--text); }
  .arrow:disabled { opacity: 0.3; }
  .center {
    position: absolute; left: 50%; top: var(--sp-8); translate: -50% 0;
    display: flex; gap: var(--sp-8); align-items: center;
  }
  .home {
    flex: none; width: var(--control-md); height: var(--control-md); padding: 12px; border-radius: 50%;
    display: grid; place-items: center; background: var(--elevated); color: var(--text-2);
    transition: transform var(--dur-fast) var(--ease), background var(--dur-fast);
  }
  .home.active, .home:hover { color: var(--text); }
  .home:hover { background: var(--hover); transform: scale(var(--hover-scale)); }
  .search {
    position: relative; display: block;
    width: min(474px, 50vw - 72px); height: var(--control-md);
    color: var(--text-2);
  }
  /* The one light element on the page: a light field with dark text and a dark glass. */
  .glass { position: absolute; left: 12px; top: 12px; display: grid; pointer-events: none; color: var(--search-placeholder); }
  .search input {
    width: 100%; height: 100%; padding: 12px 96px 12px 48px; border: 0; outline: none;
    border-radius: var(--sp-8); background: var(--search-bg); color: var(--search-text);
    font-size: var(--fs-sm); line-height: var(--lh-md);
    transition: background var(--dur-fast), box-shadow var(--dur-fast);
  }
  .search:hover input { background: #ffffff; }
  .search input:focus { background: #ffffff; box-shadow: 0 0 0 2px var(--accent); }
  .search:focus-within .glass, .search:hover .glass { color: var(--search-text); }
  .search input::placeholder { color: var(--search-placeholder); }
  .clear { position: absolute; right: 65px; top: 12px; display: grid; color: var(--search-placeholder); }
  .clear:hover { color: var(--search-text); }
  .end { display: flex; align-items: center; gap: var(--sp-8); }
  .me {
    width: var(--control-md); height: var(--control-md); border-radius: var(--radius-pill);
    display: flex; align-items: center; justify-content: center; gap: var(--sp-8);
    background: var(--elevated); font-weight: var(--fw-bold);
    transition: transform var(--dur-fast) var(--ease);
  }
  .me:hover, .me[aria-expanded="true"] { transform: scale(var(--hover-scale)); }
  .initial {
    width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center;
    background: var(--accent); color: var(--accent-ink); font-weight: var(--fw-bold); font-size: var(--fs-sm);
  }
</style>
