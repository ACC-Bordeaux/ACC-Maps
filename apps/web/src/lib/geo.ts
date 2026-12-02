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

const rad = (d: number) => (d * Math.PI) / 180;
function distM(a: LatLon, b: LatLon): number {
  const h =
    Math.sin(rad(b[0] - a[0]) / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Position sur le tracé à `fraction` (0..1) de sa longueur. Le tracé est simplifié, donc sa longueur est
 * un peu inférieure à celle du GPX : on raisonne en proportion de la distance, pas en km absolus.
 */
export function trackPosition(track: LatLon[], fraction: number): LatLon | null {
  if (track.length === 0) return null;
  const cum = [0];
  for (let i = 1; i < track.length; i++) cum.push(cum[i - 1]! + distM(track[i - 1]!, track[i]!));
  const target = Math.min(1, Math.max(0, fraction)) * cum[cum.length - 1]!;
  let i = 1;
  while (i < track.length - 1 && cum[i]! < target) i++;
  const span = cum[i]! - cum[i - 1]!;
  const t = span > 0 ? (target - cum[i - 1]!) / span : 0;
  const a = track[i - 1]!;
  const b = track[i]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
