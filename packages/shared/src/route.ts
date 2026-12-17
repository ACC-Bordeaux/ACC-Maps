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

/**
 * Ride slots a route can suit: Wednesday and Sunday have a short and a long ride, Monday and Saturday
 * a single ride (Monday about 50 km, 40 to 59 km; Saturday about 70 km, 60 to 79 km).
 */
export const SLOTS = ['mon', 'wed_short', 'wed_long', 'sat', 'sun_short', 'sun_long'] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_LABELS: Record<Slot, string> = {
  mon: 'Lundi',
  wed_short: 'Mer. courte',
  wed_long: 'Mer. longue',
  sat: 'Samedi',
  sun_short: 'Dim. courte',
  sun_long: 'Dim. longue',
};

/** Short tag of a slot inside its day (the day is already known from the column or the title). */
export const SLOT_LENGTH_LABELS: Record<Slot, string> = {
  mon: 'Unique',
  wed_short: 'Court',
  wed_long: 'Long',
  sat: 'Unique',
  sun_short: 'Court',
  sun_long: 'Long',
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

/** Share of the route (% of its distance) by steepness, whatever the direction: < 3 %, 3 to 6 %, > 6 %. */
export interface RouteSlopes {
  below3: number;
  from3to6: number;
  above6: number;
}

/** A climb detected on the route. Hypothesis to validate with the club: see AGENTS.md. */
export interface RouteClimb {
  startKm: number;
  lengthKm: number;
  /** Average gradient, % */
  gradePercent: number;
  /** Net elevation gain, m */
  gainM: number;
  /** Category 4 from 80 m of net gain; the other categories are not defined yet. */
  category: 4 | null;
}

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
  /** Null without elevation data */
  slopes: RouteSlopes | null;
  climbs: RouteClimb[];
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
  /** Null without elevation data, or until the startup backfill has computed them */
  slopes: RouteSlopes | null;
  climbs: RouteClimb[] | null;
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
  /** Initial heading: the library's "wind" sort needs it */
  outboundDirection: Direction;
  /** Track thumbnail (≤ 60 points) */
  thumb: LatLon[];
  createdAt: string;
}

export interface PublicRouteDetail extends PublicRouteSummary {
  elevationMinM: number | null;
  elevationMaxM: number | null;
  isLoop: boolean;
  track: LatLon[];
  profile: ProfilePoint[];
  slopes: RouteSlopes | null;
  climbs: RouteClimb[];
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

/** Who is signed in, as the web app needs it. `member` = Slack sign-in; `mapper` and `superadmin` = the admin team. */
export const USER_ROLES = ['member', 'mapper', 'superadmin'] as const;
export type UserRole = (typeof USER_ROLES)[number];
/** Roles allowed into `/admin` and `/api/admin/*`. */
export const STAFF_ROLES: readonly UserRole[] = ['mapper', 'superadmin'];
export const isStaffRole = (role: unknown): boolean => STAFF_ROLES.includes(role as UserRole);

/** What the sign-in page needs before anyone is signed in (`GET /api/club`, public, no secret). */
export interface ClubInfo {
  /** False when the Slack app of the club is not configured on the server: members cannot sign in */
  slackLoginEnabled: boolean;
  /** Slack workspace address shown on the sign-in page (`acc-bordeaux.slack.com`), null when not set */
  slackDomain: string | null;
  /** The club's website, linked for people who are not members yet */
  websiteUrl: string;
}
