<script lang="ts">
  import { untrack } from "svelte";
  import { editPlaylist } from "../lib/dialogs.svelte";
  import { savePlaylistDetails } from "../lib/actions";
  import { notify } from "../lib/notify.svelte";
  import Dialog from "./Dialog.svelte";

  /** Spotify's limits. */
  const NAME = 100;
  const DESCRIPTION = 300;

  const p = untrack(() => editPlaylist.current!);
  let name = $state(p.name);
  let description = $state(p.description);
  let busy = $state(false);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    busy = true;
    try {
      await savePlaylistDetails({ id: p.id, name: name.trim(), description: description.trim() });
      editPlaylist.close();
    } catch (err) {
      notify.error(err);
      busy = false;
    }
  }
</script>

<Dialog title="Edit details" onclose={() => editPlaylist.close()}>
  <form id="edit-playlist" onsubmit={save}>
    <label for="pl-name">Name</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input id="pl-name" bind:value={name} maxlength={NAME} autocomplete="off" autofocus onfocus={(e) => e.currentTarget.select()} />
    <label for="pl-desc">Description</label>
    <textarea id="pl-desc" bind:value={description} maxlength={DESCRIPTION} rows="3" placeholder="Add a description"></textarea>
  </form>
  {#snippet actions()}
    <button class="cancel" type="button" onclick={() => editPlaylist.close()}>Cancel</button>
    <button class="confirm" type="submit" form="edit-playlist" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save"}</button>
  {/snippet}
</Dialog>

<style>
  form { display: flex; flex-direction: column; margin: 8px 0 24px; }
  label { margin-bottom: 4px; font-size: var(--fs-sm); font-weight: var(--fw-bold); }
  input, textarea {
    padding: 8px 12px; border: 1px solid transparent; border-radius: 4px; background: rgba(255, 255, 255, 0.1); color: var(--text);
    font: inherit; font-size: var(--fs-sm); line-height: 1.5; user-select: text;
  }
  input { margin-bottom: 16px; }
  textarea { resize: none; }
  input:focus, textarea:focus { outline: none; border-color: rgba(255, 255, 255, 0.5); }
</style>
