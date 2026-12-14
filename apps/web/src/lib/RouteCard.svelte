<script lang="ts">
  import { resolve } from '$app/paths';
  import {
    DISCIPLINE_LABELS,
    RELIEF_LABELS,
    SLOTS,
    type PublicRouteSummary,
  } from '@accmaps/shared';
  import { formatInt, formatKm } from './format.js';
  import SlotTag from './SlotTag.svelte';
  import TrackPreview from './TrackPreview.svelte';

  let { route }: { route: PublicRouteSummary } = $props();
  /** `740 m D+ · Route · Vallonné` */
  const details = $derived(
    [
      route.elevationGainM === null ? null : `${formatInt(route.elevationGainM)} m D+`,
      DISCIPLINE_LABELS[route.discipline],
      route.relief ? RELIEF_LABELS[route.relief] : null,
    ]
      .filter(Boolean)
      .join(' · '),
  );
  // Always in the same order, whatever the order they were ticked in
  const slots = $derived(SLOTS.filter((s) => route.slots.includes(s)));
</script>

<a class="route-card" href={resolve('/parcours/[id]', { id: String(route.id) })}>
  <div class="thumb">
    <TrackPreview
      track={route.thumb}
      label="Tracé du {route.name}"
      width={120}
      height={100}
      stroke={3}
      marker={false}
    />
  </div>
  <div class="info">
    <strong class="name">{route.name}</strong>
    <span class="stats"><b>{formatKm(route.distanceM)}</b> · {details}</span>
    {#if slots.length}
      <span class="tags">
        {#each slots as s (s)}<SlotTag slot={s} />{/each}
      </span>
    {/if}
  </div>
  <svg
    class="chevron"
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    stroke-width="2.4"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
</a>

<style>
  .route-card {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 14px 12px 12px;
    background: #fff;
    border-radius: 16px;
    color: inherit;
    text-decoration: none;
    min-height: 88px;
  }
  .thumb {
    flex: 0 0 76px;
    height: 64px;
    border-radius: 12px;
    background: var(--voile);
    padding: 4px;
    box-sizing: border-box;
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .name {
    font-size: 17px;
  }
  .stats {
    font-size: 14px;
    line-height: 1.3;
  }
  .tags {
    margin-top: 3px;
  }
  .chevron {
    flex: none;
  }
</style>
