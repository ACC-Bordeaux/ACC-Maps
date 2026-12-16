<script lang="ts">
  import L from 'leaflet';
  import 'leaflet/dist/leaflet.css';
  import type { LatLon } from '@accmaps/shared';

  let {
    track,
    label,
    cursor = null,
    /** Touch screens: false keeps one-finger scrolling of the page working over the map */
    draggable = true,
  }: { track: LatLon[]; label: string; cursor?: LatLon | null; draggable?: boolean } = $props();
  let el: HTMLDivElement;
  let map: L.Map | undefined;
  // Cursor marker: follows the hover on the elevation profile
  let cursorMarker: L.CircleMarker | undefined;

  $effect(() => {
    map = L.map(el, { scrollWheelZoom: false, dragging: draggable, zoomControl: draggable });
    // Leaflet's default prefix ("Leaflet" with a Ukrainian flag) is removed; the OSM attribution stays
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    const line = L.polyline(track, { color: '#04073c', weight: 4, lineJoin: 'round' }).addTo(map);
    L.circleMarker(track[0]!, {
      radius: 7,
      color: '#04073c',
      weight: 2,
      fillColor: '#fff',
      fillOpacity: 1,
    }).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [20, 20] });
    cursorMarker = L.circleMarker(track[0]!, {
      radius: 8,
      color: '#04073c',
      weight: 3,
      fillColor: '#70b1db',
      fillOpacity: 1,
      interactive: false,
    });
    return () => {
      map?.remove();
      map = cursorMarker = undefined;
    };
  });

  $effect(() => {
    if (!map || !cursorMarker) return;
    if (cursor) cursorMarker.setLatLng(cursor).addTo(map);
    else cursorMarker.remove();
  });
</script>

<div bind:this={el} role="img" aria-label={label}></div>

<style>
  div {
    width: 100%;
    height: 100%;
  }
</style>
