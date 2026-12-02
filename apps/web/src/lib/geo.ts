import type { LatLon, ProfilePoint } from '@accmaps/shared';

export interface Projection {
  d: string;
  start: [number, number];
}

/** Projette un tracé dans une boîte w×h (équirectangulaire corrigée de la latitude), marge `pad`. */
export function projectTrack(track: LatLon[], w: number, h: number, pad = 10): Projection {
  if (track.length === 0) return { d: '', start: [0, 0] };
  const k = Math.cos((track[0]![0] * Math.PI) / 180);
  const xs = track.map(([, lo]) => lo * k);
  const ys = track.map(([la]) => -la);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX || 1e-9;
  const spanY = Math.max(...ys) - minY || 1e-9;
  const scale = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY);
  const offX = (w - spanX * scale) / 2;
  const offY = (h - spanY * scale) / 2;
  const pts = track.map((_, i) => [
    +(offX + (xs[i]! - minX) * scale).toFixed(1),
    +(offY + (ys[i]! - minY) * scale).toFixed(1),
  ]);
  return { d: 'M' + pts.map(([x, y]) => `${x} ${y}`).join('L'), start: pts[0] as [number, number] };
}

/** Surface sous le profil altimétrique, dans une boîte w×h. */
export function profilePath(profile: ProfilePoint[], w: number, h: number) {
  if (profile.length === 0) return { d: '', min: 0, max: 0 };
  const eles = profile.map(([, e]) => e);
  const min = Math.min(...eles);
  const max = Math.max(...eles);
  const maxKm = profile[profile.length - 1]![0] || 1;
  const span = Math.max(max - min, 20); // évite un profil écrasé sur un parcours très plat
  const pts = profile.map(([km, e]) => [
    +((km / maxKm) * w).toFixed(1),
    +(h - 4 - ((e - min) / span) * (h - 12)).toFixed(1),
  ]);
  return { d: `M0 ${h}L` + pts.map(([x, y]) => `${x} ${y}`).join('L') + `L${w} ${h}Z`, min, max };
}
