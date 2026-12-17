import type { Discipline, RouteSummary, Slot } from './route.js';

/**
 * Contract for the season planning. A "group ride" is a club ride day of one discipline: Monday,
 * Wednesday, Saturday or Sunday. It carries up to two routes (one per length, short / long) on Wednesday
 * and Sunday, a single one on Monday and Saturday, identified by the route library's slots. Each discipline (road, gravel, mtb) has its own calendar.
 */

export const GROUP_RIDE_DAYS = ['mon', 'wed', 'sat', 'sun'] as const;
export type GroupRideDay = (typeof GROUP_RIDE_DAYS)[number];
export const GROUP_RIDE_DAY_LABELS: Record<GroupRideDay, string> = {
  mon: 'Lundi',
  wed: 'Mercredi',
  sat: 'Samedi',
  sun: 'Dimanche',
};

/** Which day a slot belongs to. */
export const SLOT_GROUP_RIDE_DAY: Record<Slot, GroupRideDay> = {
  mon: 'mon',
  wed_short: 'wed',
  wed_long: 'wed',
  sat: 'sat',
  sun_short: 'sun',
  sun_long: 'sun',
};

/** The slots of each day: short then long, except Monday and Saturday which have a single ride. */
export const GROUP_RIDE_SLOTS: Record<GroupRideDay, readonly Slot[]> = {
  mon: ['mon'],
  wed: ['wed_short', 'wed_long'],
  sat: ['sat'],
  sun: ['sun_short', 'sun_long'],
};

/** Day of the week (`Date#getUTCDay()`, 0 = Sunday) of each group ride day. */
export const GROUP_RIDE_DAY_WEEKDAY: Record<GroupRideDay, number> = {
  mon: 1,
  wed: 3,
  sat: 6,
  sun: 0,
};

/** True for the days with a single ride (Monday, Saturday): no short / long distinction. */
export const isSingleRideDay = (day: GroupRideDay): boolean => GROUP_RIDE_SLOTS[day].length === 1;

/** True for the slots of a single-ride day. */
export const isSingleRideSlot = (slot: Slot): boolean => isSingleRideDay(SLOT_GROUP_RIDE_DAY[slot]);

/** Calendar date, `YYYY-MM-DD` (no time zone: a ride day is a day, not an instant). */
export type IsoDate = string;

/**
 * Last plannable day: the Sunday of the ISO week that contains `today` plus one year
 * (week 49 of 2026 → Sunday of week 48 of 2027). Nothing is planned beyond it.
 */
export function lastPlannableDate(today: IsoDate): IsoDate {
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCFullYear(t.getUTCFullYear() + 1);
  const daysToSunday = (7 - t.getUTCDay()) % 7; // 0 = Sunday
  t.setUTCDate(t.getUTCDate() + daysToSunday);
  return t.toISOString().slice(0, 10);
}

export interface GroupRideRoute {
  slot: Slot;
  route: RouteSummary;
}

export interface GroupRide {
  discipline: Discipline;
  date: IsoDate;
  day: GroupRideDay;
  /** Zero to two routes (one on Monday and Saturday), short first. */
  routes: GroupRideRoute[];
}

export interface GroupRideList {
  groupRides: GroupRide[];
}

/** When each route was last scheduled (latest group ride date), to suggest the least recently ridden. */
export interface RouteUsage {
  routeId: number;
  lastDate: IsoDate;
  /** Slots where the route is scheduled today or later (a route never scheduled has no entry: 0) */
  upcomingCount: number;
}

export interface SetGroupRideRouteBody {
  routeId: number;
}

/**
 * Copies the group rides of `from..to` (inclusive) of a discipline's calendar so that `from` lands on
 * `targetFrom`: a whole season to a new season, or any date range to another. The shift must be a
 * whole number of weeks so that every group ride keeps its weekday.
 */
export interface DuplicateGroupRidesBody {
  discipline: Discipline;
  from: IsoDate;
  to: IsoDate;
  targetFrom: IsoDate;
  /** What to do with a slot that already holds a route at the destination. Default: `skip`. */
  onConflict?: 'skip' | 'replace';
}

export interface DuplicateGroupRidesResult {
  /** Slots filled that were empty */
  created: number;
  /** Slots that already held a route and were replaced */
  replaced: number;
  /** Slots left untouched because they already held a route */
  skipped: number;
}

export interface AutofillGroupRidesBody {
  discipline: Discipline;
  from: IsoDate;
  to: IsoDate;
}

export interface AutofillGroupRidesResult {
  /** Empty slots that received a route */
  filled: number;
  /** Empty slots left empty because no route of the discipline suits them */
  unfilled: number;
}

export interface ClearGroupRidesBody {
  discipline: Discipline;
  from: IsoDate;
  to: IsoDate;
}

export interface ClearGroupRidesResult {
  /** Slots emptied (their group rides are deleted along with them) */
  removed: number;
}

/** What an automatic fill of a period would work with, slot type by slot type. */
export interface AutofillPreview {
  slots: {
    slot: Slot;
    /** routes of the discipline that suit the slot */ routes: number;
    /** empty slots to fill */ empty: number;
  }[];
}

/** A route in a group ride as members see it: the card needs the thumbnail and the profile. */
export interface PublicGroupRideRoute {
  slot: Slot;
  route: import('./route.js').PublicRouteSummary;
  /** Simplified track (≤ 400 points) for the map behind the card */
  track: import('./route.js').LatLon[];
  /** Elevation profile for the card's mini chart; empty without elevation data */
  profile: import('./route.js').ProfilePoint[];
  /** Absolute GPX URL; null when the file is missing from the disk */
  gpxUrl: string | null;
}

/** What the member page of a group ride (the link posted on Slack) shows. */
export interface PublicGroupRide {
  discipline: Discipline;
  date: IsoDate;
  day: GroupRideDay;
  /** Short first */
  routes: PublicGroupRideRoute[];
  /**
   * Slack announcement: null when nothing is configured for this discipline and day.
   * `publishedAt` is a UTC instant once posted, else `scheduledFor` is the club-local moment
   * (`YYYY-MM-DDTHH:MM`, Europe/Paris) it will go out.
   */
  announcement: {
    channelName: string;
    publishedAt: string | null;
    scheduledFor: string | null;
  } | null;
}

/** A route of the programme: just what a row shows (no track, no profile). */
export interface PublicProgramRoute {
  slot: Slot;
  routeId: number;
  name: string;
  distanceM: number;
  elevationGainM: number | null;
}

/** One ride day in the member programme ("Prochaines sorties"). */
export interface PublicProgramRide {
  date: IsoDate;
  day: GroupRideDay;
  /** One to two routes, short first. */
  routes: PublicProgramRoute[];
}

/** The season programme of one discipline, from `from` to `to` (both included), earliest first. */
export interface PublicProgram {
  discipline: Discipline;
  from: IsoDate;
  to: IsoDate;
  rides: PublicProgramRide[];
}
