<script lang="ts">
  import LibraryList from "../components/LibraryList.svelte";
  import LibraryChips from "../components/LibraryChips.svelte";
</script>

<div class="page">
  <h1>Your Library</h1>
  <div class="chips"><LibraryChips /></div>
  <LibraryList view="cards" />
</div>

<style>
  .page { height: 100%; overflow-y: auto; padding: 24px 16px; container: main / inline-size; }
  h1 { margin: 8px 8px 16px; font-size: 28px; letter-spacing: -0.02em; }
  .chips { padding: 0 8px 12px; }
</style>
