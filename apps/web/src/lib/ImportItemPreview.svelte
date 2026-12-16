<script lang="ts">
  import type { GpxAnalysis } from '@accmaps/shared';
  import ElevationProfile from './ElevationProfile.svelte';
  import { trackPosition } from './geo.js';
  import RouteStats from './RouteStats.svelte';
  import TrackMap from './TrackMap.svelte';

  /** Expanded preview of one analysed file: OpenStreetMap map, computed stats, elevation profile. */
  let { analysis, fileName }: { analysis: GpxAnalysis; fileName: string } = $props();

  let hoverFraction = $state<number | null>(null);
  const cursor = $derived(
    hoverFraction !== null ? trackPosition(analysis.track, hoverFraction) : null,
  );
</script>

<div class="preview">
  <RouteStats
    distanceM={analysis.distanceM}
    elevationGainM={analysis.elevationGainM}
    relief={analysis.relief}
    outboundDirection={analysis.outboundDirection}
  />
  <div class="map">
    <TrackMap track={analysis.track} label="Tracé de {fileName} sur la carte" {cursor} />
  </div>
  {#if analysis.profile.length}
    <strong class="small">
      Profil · {analysis.elevationMinM} → {analysis.elevationMaxM} m
    </strong>
    <ElevationProfile
      profile={analysis.profile}
      label="Profil altimétrique de {fileName}"
      onhover={(f) => (hoverFraction = f)}
    />
  {:else}
    <span class="muted">Pas de profil : le fichier n'a pas d'altitude.</span>
  {/if}
</div>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .map {
    height: 280px;
    border-radius: 16px;
    overflow: hidden;
    isolation: isolate; /* keeps Leaflet's z-indexes (up to 1000) below the fixed bars */
    background: var(--bleu-clair);
  }
  .small {
    font-size: 13px;
  }
</style>
