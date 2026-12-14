<script lang="ts">
  import type { ProfilePoint } from '@accmaps/shared';
  import { profilePath } from './geo.js';

  let {
    profile,
    label,
    onhover,
    highlights = [],
    axis = false,
  }: {
    profile: ProfilePoint[];
    label: string;
    /** Hovered position as a proportion of the distance (0..1), null when hovering stops */
    onhover?: (fraction: number | null) => void;
    /** Stretches of the route to shade (the climbs), in km */
    highlights?: Array<{ fromKm: number; toKm: number }>;
    /** Shows the 0 km / middle / total distance labels under the profile */
    axis?: boolean;
  } = $props();

  const p = $derived(profilePath(profile, 600, 80));
  const totalKm = $derived(profile.length ? profile[profile.length - 1]![0] : 0);
  let hover = $state<{ f: number; km: number; ele: number } | null>(null);

  function move(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const pt = profile[Math.round(f * (profile.length - 1))]!; // the profile is sampled at a regular step
    hover = { f, km: pt[0], ele: pt[1] };
    onhover?.(f);
  }
  function leave() {
    hover = null;
    onhover?.(null);
  }
  const fmt = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
</script>

<div
  class="wrap"
  role="img"
  aria-label={label}
  onpointermove={move}
  onpointerleave={leave}
  onpointercancel={leave}
>
  <svg viewBox="0 0 600 80" preserveAspectRatio="none" aria-hidden="true">
    <path
      d={p.d}
      fill="var(--bleu-clair)"
      stroke="var(--bleu-profond)"
      stroke-width="2"
      vector-effect="non-scaling-stroke"
    />
    {#each highlights as h (h.fromKm)}
      <rect
        x={(h.fromKm / (totalKm || 1)) * 600}
        y="0"
        width={Math.max(2, ((h.toKm - h.fromKm) / (totalKm || 1)) * 600)}
        height="80"
        fill="var(--bleu-profond)"
        opacity="0.22"
      />
    {/each}
  </svg>
  {#if hover}
    <div class="cursor" style="left: {hover.f * 100}%"></div>
    <div class="tip" class:left={hover.f > 0.65} style="left: {hover.f * 100}%">
      {fmt.format(hover.km)} km · {Math.round(hover.ele)} m
    </div>
  {/if}
</div>
{#if axis && totalKm}
  <div class="axis" aria-hidden="true">
    <span>0 km</span><span>{Math.round(totalKm / 2)} km</span><span>{fmt.format(totalKm)} km</span>
  </div>
{/if}

<style>
  .axis {
    display: flex;
    justify-content: space-between;
    margin-top: 6px;
    font-size: 13px;
  }
  .wrap {
    position: relative;
    touch-action: pan-y;
    cursor: crosshair;
  }
  svg {
    width: 100%;
    height: 60px;
    display: block;
  }
  .cursor {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--bleu-profond);
    pointer-events: none;
  }
  .tip {
    position: absolute;
    top: 2px;
    margin-left: 8px;
    padding: 2px 8px;
    border-radius: 10px;
    background: var(--bleu-profond);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    pointer-events: none;
  }
  .tip.left {
    transform: translateX(calc(-100% - 16px));
  }
</style>
