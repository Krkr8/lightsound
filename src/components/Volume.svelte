<script lang="ts">
  import { Volume, Volume1, Volume2, VolumeX } from "@lucide/svelte";
  import { player } from "../lib/player.svelte";
  import { WheelSteps, stepVolume } from "../lib/volumeWheel";
  import { changeVolume, MAX_VOL, sayVolume } from "../lib/playback";
  import Slider from "./Slider.svelte";

  /** The speaker button and its slider: click to mute, scroll for 5 % a notch. */
  let { size = 16 }: { size?: number } = $props();

  const s = $derived(player.state);
  const Icon = $derived(s.volume === 0 ? VolumeX : s.volume < MAX_VOL / 3 ? Volume : s.volume < (MAX_VOL * 2) / 3 ? Volume1 : Volume2);
  let last = MAX_VOL / 2;

  function toggleMute() {
    if (s.volume > 0) {
      last = s.volume;
      changeVolume(0);
    } else {
      changeVolume(last || MAX_VOL / 2);
    }
  }

  let area = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const el = area;
    if (!el) return;
    const steps = new WheelSteps();
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // don't scroll the page behind
      const n = steps.push(e);
      if (!n) return;
      changeVolume(stepVolume(player.state.volume, n, MAX_VOL));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });
</script>

<div class="volume" data-region="player-volume" bind:this={area}>
  <button aria-label={s.volume === 0 ? "Unmute" : "Mute"} data-region="player-mute" onclick={toggleMute}><Icon {size} /></button>
  <!-- While dragging, this computer's volume follows; another device gets only the final one. -->
  <div class="slider"><Slider value={s.volume} max={MAX_VOL} label="Volume" says={sayVolume} knob oncommit={changeVolume}
    oninput={(v) => { if (!s.device) changeVolume(v); }} /></div>
</div>

<style>
  .volume { display: flex; align-items: center; width: 125px; }
  button { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; color: var(--text-2); }
  button:hover { color: var(--text); }
  .slider { width: 93px; display: flex; align-items: center; height: 12px; }
</style>
