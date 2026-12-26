<script lang="ts">
  let {
    value,
    max,
    label,
    oncommit,
    oninput,
    disabled = false,
    knob = false,
    says,
  }: {
    value: number; max: number; label: string; oncommit: (v: number) => void; oninput?: (v: number) => void; disabled?: boolean;
    /** Always show the white knob (the volume slider), not only on hover. */
    knob?: boolean;
    /** The value in words, for screen readers. */
    says?: (v: number) => string;
  } = $props();

  let dragging = $state(false);
  let local = $state(0);
  const shown = $derived(dragging ? local : value);
  const pct = $derived(max > 0 ? Math.min(100, (shown / max) * 100) : 0);
</script>

<input
  type="range"
  min="0"
  {max}
  step="any"
  aria-label={label}
  aria-valuetext={says?.(shown)}
  {disabled}
  class:knob
  value={shown}
  style:--pct="{pct}%"
  oninput={(e) => {
    dragging = true;
    local = Number(e.currentTarget.value);
    oninput?.(local);
  }}
  onchange={(e) => {
    dragging = false;
    oncommit(Number(e.currentTarget.value));
  }}
/>

<style>
  input {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 12px;
    background: transparent;
    cursor: pointer;
    margin: 0;
  }
  input:disabled { cursor: default; }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--text) var(--pct), var(--slider-track) var(--pct));
  }
  input:hover:not(:disabled)::-webkit-slider-runnable-track {
    background: linear-gradient(to right, var(--accent) var(--pct), var(--slider-track) var(--pct));
  }
  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -4px;
    border-radius: 50%;
    background: var(--text);
    opacity: 0;
  }
  input:hover:not(:disabled)::-webkit-slider-thumb, input:focus-visible::-webkit-slider-thumb,
  input.knob::-webkit-slider-thumb { opacity: 1; }
  input::-moz-range-track { height: 4px; border-radius: 2px; background: var(--slider-track); }
  input::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--text); }
  input::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: var(--text); }
</style>
