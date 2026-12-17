import { XMLParser } from 'fast-xml-parser';
import type {
  Discipline,
  Direction,
  GpxAnalysis,
  GpxStats,
  LatLon,
  Slot,
  ProfilePoint,
  Relief,
} from '@accmaps/shared';
import { DIRECTIONS, DISCIPLINES } from '@accmaps/shared';
import { GpxError } from './errors.js';
import { analyseTerrain, type Terrain } from './terrain.js';

interface Pt {
  lat: number;
  lon: number;
  ele: number | null;
}

const EARTH_RADIUS_M = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: LatLon, b: LatLon): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, in degrees (0 = north, 90 = east). */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const dLon = rad(b[1] - a[1]);
  const y = Math.sin(dLon) * Math.cos(rad(b[0]));
  const x =
    Math.cos(rad(a[0])) * Math.sin(rad(b[0])) -
    Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function toDirection(deg: number): Direction {
  return DIRECTIONS[Math.round(deg / 45) % 8]!;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  parseTagValue: false,
  processEntities: false,
  isArray: (name) => ['trk', 'trkseg', 'trkpt', 'rte', 'rtept'].includes(name),
});

type Raw = { '@_lat'?: string; '@_lon'?: string; ele?: string };
type RawContainer = { trkseg?: Array<{ trkpt?: Raw[] }>; rtept?: Raw[] };

function readPoints(xml: string): Pt[] {
  let doc: { gpx?: { trk?: RawContainer[]; rte?: RawContainer[] } };
  try {
    doc = parser.parse(xml) as typeof doc;
  } catch {
    throw new GpxError('Le fichier n’est pas un XML valide.');
  }
  if (!doc.gpx || typeof doc.gpx !== 'object') {
    throw new GpxError('Le fichier n’est pas un GPX (balise <gpx> absente).');
  }
  const raw: Raw[] = [];
  for (const trk of doc.gpx.trk ?? []) {
    for (const seg of trk.trkseg ?? []) raw.push(...(seg.trkpt ?? []));
  }
  // Fall back to a planned route (<rte>) when the file has no recorded track
  if (raw.length === 0) for (const rte of doc.gpx.rte ?? []) raw.push(...(rte.rtept ?? []));

  const pts: Pt[] = [];
  for (const p of raw) {
    const lat = Number(p['@_lat']);
    const lon = Number(p['@_lon']);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      continue;
    }
    const ele = p.ele === undefined ? NaN : Number(p.ele);
    pts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null });
  }
  if (pts.length < 2)
    throw new GpxError('Le fichier ne contient pas de trace (moins de 2 points).');
  return pts;
}

/** Iterative Douglas-Peucker on a local equirectangular plane; epsilon doubles until at most `max` points remain. */
export function simplify(track: LatLon[], max: number): LatLon[] {
  if (track.length <= max) return track;
  const k = Math.cos(rad(track[0]![0]));
  const xy = track.map(([la, lo]) => [lo * k, la] as const);
  let eps = 1e-6;
  for (;;) {
    const keep = new Uint8Array(track.length);
    keep[0] = keep[track.length - 1] = 1;
    const stack: Array<[number, number]> = [[0, track.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop()!;
      const [x1, y1] = xy[s]!;
      const [x2, y2] = xy[e]!;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      let worst = -1;
      let idx = -1;
      for (let i = s + 1; i < e; i++) {
        const [x, y] = xy[i]!;
        let d: number;
        if (len2 === 0) d = Math.hypot(x - x1, y - y1);
        else {
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
          d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
        }
        if (d > worst) {
          worst = d;
          idx = i;
        }
      }
      if (worst > eps && idx > 0) {
        keep[idx] = 1;
        stack.push([s, idx], [idx, e]);
      }
    }
    const out = track.filter((_, i) => keep[i]);
    if (out.length <= max) return out;
    eps *= 2;
  }
}

/** Elevation gain with hysteresis: variations below `threshold` m (GPS/baro noise) are ignored. */
export function elevationGain(eles: number[], threshold = 3): number {
  let gain = 0;
  let ref = eles[0]!;
  for (const e of eles) {
    if (e - ref >= threshold) {
      gain += e - ref;
      ref = e;
    } else if (ref - e >= threshold) {
      ref = e;
    }
  }
  return gain;
}

/** Thresholds in elevation gain per km. Assumption inferred from the mockup routes: ~5 m/km = flat, ~10 m/km = hilly. */
export function classifyRelief(distanceM: number, gainM: number): Relief {
  const perKm = gainM / (distanceM / 1000);
  if (perKm < 7) return 'flat';
  if (perKm < 18) return 'hilly';
  return 'mountainous';
}

/** Indicative thresholds inferred from the mockup; the mapper stays free to tick something else. */
export function suggestSlots(distanceM: number): Slot[] {
  const km = distanceM / 1000;
  const slots: Slot[] = [];
  if (km >= 40 && km < 60) slots.push('mon'); // the single Monday ride: about 50 km
  if (km < 50) slots.push('wed_short');
  else if (km < 70) slots.push('wed_long');
  if (km >= 60 && km < 80) slots.push('sat'); // the single Saturday ride: about 70 km
  if (km >= 70 && km < 90) slots.push('sun_short');
  else if (km >= 90 && km <= 130) slots.push('sun_long');
  return slots;
}

/** The club's file naming convention is French: 08112026_route_82km_813d.gpx (route = road, vtt = mtb). */
const DISCIPLINE_FROM_FILE_NAME: Record<string, Discipline> = {
  route: 'road',
  road: 'road',
  gravel: 'gravel',
  vtt: 'mtb',
  mtb: 'mtb',
};

export function guessDiscipline(fileName: string): Discipline | null {
  const m = /(?:^|[_\-. ])(route|road|gravel|vtt|mtb)(?:[_\-. ]|$)/i.exec(fileName);
  const found = DISCIPLINE_FROM_FILE_NAME[m?.[1]?.toLowerCase() ?? ''];
  return DISCIPLINES.find((d) => d === found) ?? null;
}

/** Cumulative distance (m) at each point. */
function cumulative(coords: LatLon[]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1]! + haversineM(coords[i - 1]!, coords[i]!));
  }
  return cum;
}

/** Elevations with the gaps filled by the previous value, or null when too many points have none. */
function usableElevations(pts: Pt[]): number[] | null {
  if (pts.filter((p) => p.ele !== null).length < pts.length * 0.9) return null;
  let last = pts.find((p) => p.ele !== null)!.ele!;
  return pts.map((p) => (last = p.ele ?? last));
}

/** Slopes and climbs of a GPX file; null without elevation data. Used to backfill routes imported before they existed. */
export function terrainOfGpx(xml: string): Terrain | null {
  const pts = readPoints(xml);
  const eles = usableElevations(pts);
  return eles && analyseTerrain(cumulative(pts.map((p) => [p.lat, p.lon])), eles);
}

export function analyseGpx(xml: string, fileName: string, defaultName: string): GpxAnalysis {
  const pts = readPoints(xml);
  const coords: LatLon[] = pts.map((p) => [p.lat, p.lon]);

  const cum = cumulative(coords);
  const distanceM = cum[cum.length - 1]!;
  if (distanceM < 500) throw new GpxError('La trace fait moins de 500 m : fichier inattendu.');

  // Elevation: usable only when almost every point has one
  const eles = usableElevations(pts);
  let gain: number | null = null;
  let eMin: number | null = null;
  let eMax: number | null = null;
  let terrain: Terrain | null = null;
  const profile: ProfilePoint[] = [];
  if (eles) {
    terrain = analyseTerrain(cum, eles);
    gain = Math.round(elevationGain(eles));
    eMin = Math.round(Math.min(...eles));
    eMax = Math.round(Math.max(...eles));
    const n = 200;
    let j = 0;
    for (let s = 0; s < n; s++) {
      const target = (distanceM * s) / (n - 1);
      while (j < cum.length - 2 && cum[j + 1]! < target) j++;
      const span = cum[j + 1]! - cum[j]!;
      const t = span > 0 ? Math.min(1, Math.max(0, (target - cum[j]!) / span)) : 0;
      profile.push([
        Math.round((target / 1000) * 100) / 100,
        Math.round((eles[j]! + t * (eles[j + 1]! - eles[j]!)) * 10) / 10,
      ]);
    }
  }

  // Outbound direction: bearing towards the first point ~10 % of the route (3 km max) from the start
  const lookahead = Math.min(3000, distanceM * 0.1);
  let k = 1;
  while (k < coords.length - 1 && haversineM(coords[0]!, coords[k]!) < lookahead) k++;
  const outboundDirection = toDirection(bearingDeg(coords[0]!, coords[k]!));

  const isLoop = haversineM(coords[0]!, coords[coords.length - 1]!) < 300;

  const stats: GpxStats = {
    distanceM: Math.round(distanceM),
    elevationGainM: gain,
    elevationMinM: eMin,
    elevationMaxM: eMax,
    relief: gain === null ? null : classifyRelief(distanceM, gain),
    outboundDirection,
    isLoop,
    pointCount: pts.length,
  };

  return {
    ...stats,
    track: simplify(coords, 400),
    profile,
    slopes: terrain?.slopes ?? null,
    climbs: terrain?.climbs ?? [],
    suggestions: {
      name: defaultName,
      discipline: guessDiscipline(fileName),
      slots: suggestSlots(distanceM),
    },
  };
}
