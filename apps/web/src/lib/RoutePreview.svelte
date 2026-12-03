<script lang="ts">
  import type { LatLon, ProfilePoint } from '@accmaps/shared';
  import ElevationProfile from './ElevationProfile.svelte';
  import { trackPosition } from './geo.js';
  import TrackMap from './TrackMap.svelte';

  /** Map + elevation profile; hovering the profile moves a marker on the map. `track` null = nothing to show yet. */
  let {
    track,
    profile = [],
    elevationMinM = null,
    elevationMaxM = null,
  }: {
    track: LatLon[] | null;
    profile?: ProfilePoint[];
    elevationMinM?: number | null;
    elevationMaxM?: number | null;
  } = $props();

  let hoverFraction = $state<number | null>(null);
  const cursor = $derived(
    track && hoverFraction !== null ? trackPosition(track, hoverFraction) : null,
  );
</script>

<aside aria-label="Aperçu">
  <div class="card preview">
    <div class="map">
      {#if track}
        <TrackMap {track} label="Aperçu du tracé sur la carte" {cursor} />
      {:else}
        <p class="muted placeholder">L'aperçu du tracé apparaît dès que le fichier est lu.</p>
      {/if}
    </div>
    <div class="profile">
      {#if track && profile.length}
        <strong class="small">Profil · {elevationMinM} → {elevationMaxM} m</strong>
        <ElevationProfile
          {profile}
          label="Profil altimétrique du parcours"
          onhover={(f) => (hoverFraction = f)}
        />
      {:else if track}
        <span class="muted">Pas de profil : le fichier n'a pas d'altitude.</span>
      {/if}
    </div>
  </div>
</aside>

<style>
  aside {
    flex: 1 1 340px;
    max-width: 440px;
    position: sticky;
    top: 16px;
  }
  .preview {
    padding: 0;
    gap: 0;
    overflow: hidden;
  }
  .map {
    /* Contains Leaflet's own z-indexes so the map never covers the fixed bars on mobile */
    position: relative;
    z-index: 0;
    height: 260px;
    background: var(--bleu-clair);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    box-sizing: border-box;
  }
  .placeholder {
    max-width: 220px;
    text-align: center;
    font-size: 13px;
  }
  .profile {
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 60px;
  }
  .small {
    font-size: 13px;
  }
  @media (max-width: 800px) {
    aside {
      flex: none;
      width: 100%;
      max-width: none;
      position: static;
    }
    .map {
      height: 190px;
    }
  }
</style>
