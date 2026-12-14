import { DIRECTIONS, RELIEFS, SLOTS } from './route.js';
import type { Direction, Discipline, PublicRouteSummary, Relief, Slot } from './route.js';

/**
 * Search, filters and sort of the member library. Pure, so the API (query parameters) and the web app
 * (live counter, instant filtering on the loaded library) share the exact same behaviour.
 */

export const ROUTE_SORTS = [
  'recent',
  'distance_asc',
  'distance_desc',
  'gain_asc',
  'gain_desc',
  'wind',
] as const;
export type RouteSort = (typeof ROUTE_SORTS)[number];
export const ROUTE_SORT_LABELS: Record<RouteSort, string> = {
  recent: 'Plus récents',
  distance_asc: 'Distance croissante',
  distance_desc: 'Distance décroissante',
  gain_asc: 'Dénivelé croissant',
  gain_desc: 'Dénivelé décroissant',
  wind: 'Face au vent',
};

export interface RouteFilters {
  /** Free text: part of the name, or the route number (`12` or `012`) */
  q?: string;
  discipline?: Discipline;
  relief?: Relief;
  /** Suits at least one of these slots (OR) */
  slots?: Slot[];
  distanceMinKm?: number;
  distanceMaxKm?: number;
  gainMinM?: number;
  gainMaxM?: number;
  /** Direction the wind comes FROM; only used by the `wind` sort */
  wind?: Direction;
  sort?: RouteSort;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Compass bearing of each direction, degrees clockwise from north. */
const BEARING: Record<Direction, number> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};

/**
 * How much a route starts against the wind: 1 = straight into it, -1 = wind at its back. The wind
 * comes FROM `wind`, so a rider heading towards that same bearing rides into it. A loop that starts
 * into the wind comes home with it behind.
 */
export function headwindScore(outbound: Direction, wind: Direction): number {
  return Math.cos(((BEARING[outbound] - BEARING[wind]) * Math.PI) / 180);
}

export function filterRoutes(routes: PublicRouteSummary[], f: RouteFilters): PublicRouteSummary[] {
  const q = f.q ? norm(f.q) : '';
  const digits = /^\d+$/.test(q) ? Number(q) : null;
  return routes.filter((r) => {
    if (q && !(norm(r.name).includes(q) || (digits !== null && r.id === digits))) return false;
    if (f.discipline && r.discipline !== f.discipline) return false;
    if (f.relief && r.relief !== f.relief) return false;
    if (f.slots?.length && !f.slots.some((s) => r.slots.includes(s))) return false;
    const km = r.distanceM / 1000;
    if (f.distanceMinKm !== undefined && km < f.distanceMinKm) return false;
    if (f.distanceMaxKm !== undefined && km > f.distanceMaxKm) return false;
    if (f.gainMinM !== undefined && (r.elevationGainM === null || r.elevationGainM < f.gainMinM))
      return false;
    if (f.gainMaxM !== undefined && (r.elevationGainM === null || r.elevationGainM > f.gainMaxM))
      return false;
    return true;
  });
}

/** Sorted copy. Without a wind direction, `wind` falls back to the shortest distance first. */
export function sortRoutes(
  routes: PublicRouteSummary[],
  sort: RouteSort = 'recent',
  wind?: Direction,
): PublicRouteSummary[] {
  const byDistance = (a: PublicRouteSummary, b: PublicRouteSummary) =>
    a.distanceM - b.distanceM || a.id - b.id;
  // A route without elevation data goes last whatever the direction
  const byGain = (dir: 1 | -1) => (a: PublicRouteSummary, b: PublicRouteSummary) => {
    if (a.elevationGainM === null || b.elevationGainM === null) {
      return a.elevationGainM === b.elevationGainM
        ? a.id - b.id
        : a.elevationGainM === null
          ? 1
          : -1;
    }
    return dir * (a.elevationGainM - b.elevationGainM) || a.id - b.id;
  };
  const out = [...routes];
  switch (sort) {
    case 'distance_asc':
      return out.sort(byDistance);
    case 'distance_desc':
      return out.sort((a, b) => -byDistance(a, b));
    case 'gain_asc':
      return out.sort(byGain(1));
    case 'gain_desc':
      return out.sort(byGain(-1));
    case 'wind':
      if (!wind) return out.sort(byDistance);
      return out.sort(
        (a, b) =>
          headwindScore(b.outboundDirection, wind) - headwindScore(a.outboundDirection, wind) ||
          byDistance(a, b),
      );
    default:
      return out.sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id,
      );
  }
}

export const searchRoutes = (routes: PublicRouteSummary[], f: RouteFilters) =>
  sortRoutes(filterRoutes(routes, f), f.sort, f.wind);

/** Type guards for values read from a URL or a query string. */
export const isDirection = (v: unknown): v is Direction => DIRECTIONS.includes(v as Direction);
export const isRelief = (v: unknown): v is Relief => RELIEFS.includes(v as Relief);
export const isSlot = (v: unknown): v is Slot => SLOTS.includes(v as Slot);
export const isRouteSort = (v: unknown): v is RouteSort => ROUTE_SORTS.includes(v as RouteSort);
