<script lang="ts">
  import { confirm } from "../lib/dialogs.svelte";
  import Dialog from "./Dialog.svelte";

  const q = $derived(confirm.current);
</script>

{#if q}
  <Dialog title={q.title} onclose={() => q.answer(false)}>
    <p>{q.text}</p>
    {#snippet actions()}
      <button class="cancel" onclick={() => q.answer(false)}>Cancel</button>
      <button class="confirm" onclick={() => q.answer(true)}>{q.action}</button>
    {/snippet}
  </Dialog>
{/if}
