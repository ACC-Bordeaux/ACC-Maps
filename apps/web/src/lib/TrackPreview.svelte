<script lang="ts">
  import type { LatLon } from '@accmaps/shared';
  import { projectTrack } from './geo.js';

  let {
    track,
    label,
    width = 320,
    height = 200,
    stroke = 3.5,
    marker = true,
  }: {
    track: LatLon[];
    label: string;
    width?: number;
    height?: number;
    stroke?: number;
    marker?: boolean;
  } = $props();

  const p = $derived(projectTrack(track, width, height));
</script>

<svg viewBox="0 0 {width} {height}" role="img" aria-label={label}>
  <path
    d={p.d}
    fill="none"
    stroke="var(--bleu-profond)"
    stroke-width={stroke}
    stroke-linejoin="round"
    stroke-linecap="round"
  />
  {#if marker && track.length}
    <circle
      cx={p.start[0]}
      cy={p.start[1]}
      r="6"
      fill="#fff"
      stroke="var(--bleu-profond)"
      stroke-width="2"
    />
  {/if}
</svg>

<style>
  svg {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
