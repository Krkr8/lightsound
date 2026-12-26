<script lang="ts">
  import { goToUri } from "../lib/actions";

  let { artists, tabindex }: { artists: { name: string; uri: string | null }[]; tabindex?: number } = $props();
</script>

{#each artists as a, i (i)}{#if i > 0}{", "}{/if}{#if a.uri}<button
      class="link"
      {tabindex}
      onclick={(e) => { e.stopPropagation(); goToUri(a.uri); }}
      ondblclick={(e) => e.stopPropagation()}>{a.name}</button>{:else}<span>{a.name}</span>{/if}{/each}

<style>
  .link { color: inherit; font-size: inherit; display: inline; }
  .link:hover { color: var(--text); text-decoration: underline; }
</style>
