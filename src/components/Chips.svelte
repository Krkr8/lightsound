<script lang="ts" generics="T extends string">
  import { X } from "@lucide/svelte";

  let {
    options,
    value,
    onchange,
    clearable = false,
    label,
    region,
    innerRegion,
  }: {
    options: { value: T; label: string }[];
    value: T | null;
    onchange: (v: T | null) => void;
    /** Library style: clicking the selected chip clears it, and an "x" chip appears. */
    clearable?: boolean;
    label: string;
    /** data-region for the first chip and its label (layout measuring). */
    region?: string;
    innerRegion?: string;
  } = $props();
</script>

<div class="chips" role="group" aria-label={label}>
  {#if clearable && value !== null}
    <button class="chip clear" aria-label="Clear filter" onclick={() => onchange(null)}><X size={16} /></button>
  {/if}
  {#each options as o, i (o.value)}
    {#if !clearable || value === null || value === o.value}
      <button
        data-region={i === 0 ? region : undefined}
        class="chip"
        class:active={value === o.value}
        aria-pressed={value === o.value}
        onclick={() => onchange(clearable && value === o.value ? null : o.value)}><span class="inner" data-region={i === 0 ? innerRegion : undefined}>{o.label}</span></button>
    {/if}
  {/each}
</div>

<style>
  /* Measured: 32 px pills, 14 px text, 12 px side padding, 8 px apart, white-tinted background. */
  .chips { display: flex; gap: var(--sp-8); flex-wrap: nowrap; overflow: hidden; }
  .chip {
    flex: none; display: inline-flex; height: 32px; padding: 0; border-radius: var(--radius-pill);
    background: var(--tinted); color: var(--text); font-size: var(--fs-sm); line-height: 14px; white-space: nowrap;
  }
  .inner { display: inline-flex; align-items: center; height: 100%; padding: 4px 12px; border-radius: var(--radius-pill); }
  .chip:hover { background: var(--tinted-hover); }
  .chip.active { background: var(--text); color: #000; }
  .chip.active:hover { background: #f0f0f0; }
  .clear { display: grid; place-items: center; width: 32px; padding: 0; }
</style>
