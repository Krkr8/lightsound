<script lang="ts">
  import { library } from "../lib/library.svelte";
  import type { LibraryKind } from "../lib/collections";
  import Chips from "./Chips.svelte";

  const options: { value: LibraryKind; label: string }[] = [
    { value: "playlist", label: "Playlists" },
    { value: "album", label: "Albums" },
    { value: "artist", label: "Artists" },
  ];
</script>

<Chips label="Filter your library" innerRegion="lib-chip-inner" {options} value={library.filter} clearable onchange={(v) => (library.filter = v)} />
