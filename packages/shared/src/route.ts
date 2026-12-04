/**
 * Contract shared by the API and the web app for the route library.
 * A "route" is a GPX route of the club's library (not an HTTP or SvelteKit route).
 * Values are English identifiers; the *_LABELS maps hold the French text shown in the UI.
 */

export const DISCIPLINES = ['road', 'gravel', 'mtb'] as const;
export type Discipline = (typeof DISCIPLINES)[number];
export const DISCIPLINE_LABELS: Record<Discipline, string> = {
  road: 'Route',
  gravel: 'Gravel',
  mtb: 'VTT',
};

/** Ride slots a route can suit: Wednesday, Saturday or Sunday, short or long. */
export const SLOTS = [
  'wed_short',
  'wed_long',
  'sat_short',
  'sat_long',
  'sun_short',
  'sun_long',
] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_LABELS: Record<Slot, string> = {
  wed_short: 'Mer. court',
  wed_long: 'Mer. long',
  sat_short: 'Sam. court',
  sat_long: 'Sam. long',
  sun_short: 'Dim. court',
  sun_long: 'Dim. long',
};

export const RELIEFS = ['flat', 'hilly', 'mountainous'] as const;
export type Relief = (typeof RELIEFS)[number];
export const RELIEF_LABELS: Record<Relief, string> = {
  flat: 'Plat',
  hilly: 'Vallonné',
  mountainous: 'Montagneux',
};

/** 8-point compass rose. */
export const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_LABELS: Record<Direction, string> = {
  N: 'Nord',
  NE: 'Nord-Est',
  E: 'Est',
  SE: 'Sud-Est',
  S: 'Sud',
  SW: 'Sud-Ouest',
  W: 'Ouest',
  NW: 'Nord-Ouest',
};

/** Track point: [latitude, longitude]. */
export type LatLon = [number, number];
/** Profile point: [cumulative distance in km, elevation in m]. */
export type ProfilePoint = [number, number];

/** Values computed from the GPX file, nothing to type in. */
export interface GpxStats {
  distanceM: number;
  /** null when the file has no elevation data */
  elevationGainM: number | null;
  elevationMinM: number | null;
  elevationMaxM: number | null;
  relief: Relief | null;
  outboundDirection: Direction;
  isLoop: boolean;
  pointCount: number;
}

export interface GpxAnalysis extends GpxStats {
  /** Simplified track for the preview */
  track: LatLon[];
  /** Resampled elevation profile; empty without elevation data */
  profile: ProfilePoint[];
  suggestions: {
    name: string;
    discipline: Discipline | null;
    slots: Slot[];
  };
}

/** Information entered by the mapper. */
export interface RouteMeta {
  name: string;
  discipline: Discipline;
  slots: Slot[];
}

export interface RouteSummary extends RouteMeta {
  id: number;
  fileName: string;
  distanceM: number;
  elevationGainM: number | null;
  relief: Relief | null;
  /** Track thumbnail (≤ 60 points) */
  thumb: LatLon[];
  createdAt: string;
}

export interface Route extends RouteSummary, GpxStats {
  elevationMinM: number | null;
  elevationMaxM: number | null;
  track: LatLon[];
  profile: ProfilePoint[];
  updatedAt: string;
}

/** A route as the detail page needs it: also says whether its GPX file is still on the disk. */
export interface RouteDetail extends Route {
  gpxMissing: boolean;
}

export interface ApiError {
  error: string;
  code?: string;
  /** Set on a duplicate: the route already in the library with this file */
  existingId?: number;
  existingName?: string;
}

/** Public API (read-only, for members): a route without its internal file name. */
export interface PublicRouteSummary {
  id: number;
  name: string;
  discipline: Discipline;
  slots: Slot[];
  distanceM: number;
  elevationGainM: number | null;
  relief: Relief | null;
  /** Track thumbnail (≤ 60 points) */
  thumb: LatLon[];
  createdAt: string;
}

export interface PublicRouteDetail extends PublicRouteSummary {
  elevationMinM: number | null;
  elevationMaxM: number | null;
  outboundDirection: Direction;
  isLoop: boolean;
  track: LatLon[];
  profile: ProfilePoint[];
  updatedAt: string;
  /** Absolute download URL of the GPX file; null when the file is missing from the disk. */
  gpxUrl: string | null;
}

export interface PublicRoutePage {
  routes: PublicRouteSummary[];
  /** 1-based page number */
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** What the GPX link endpoint returns. */
export interface PublicGpxLink {
  url: string;
}
