import { SLOTS } from '@accmaps/shared';
import { ENABLED_DISCIPLINES } from './disciplines.js';
import type { Discipline, IsoDate, Slot } from '@accmaps/shared';

/**
 * Where the planning panel was when the mapper left it to import a route: the calendar, the day and
 * the slot being filled. It travels in the query string of the import page and back.
 */
export interface PlanningContext {
  discipline: Discipline;
  date: IsoDate;
  slot: Slot;
}

export function planningQuery(ctx: PlanningContext, routeId?: number): string {
  const q = new URLSearchParams({ discipline: ctx.discipline, date: ctx.date, slot: ctx.slot });
  if (routeId !== undefined) q.set('route', String(routeId));
  return `?${q}`;
}

/** Reads a planning context from a query string; anything malformed means "no context". */
export function parsePlanningContext(
  q: Pick<URLSearchParams, 'get'>,
): (PlanningContext & { routeId?: number }) | null {
  const discipline = ENABLED_DISCIPLINES.find((d) => d === q.get('discipline'));
  const slot = SLOTS.find((s) => s === q.get('slot'));
  const date = q.get('date') ?? '';
  if (!discipline || !slot || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const route = Number(q.get('route'));
  return {
    discipline,
    date,
    slot,
    ...(Number.isInteger(route) && route > 0 ? { routeId: route } : {}),
  };
}

/** Calendar helpers on `YYYY-MM-DD` strings. UTC arithmetic: no daylight-saving surprises. */

const DAY_MS = 86_400_000;
const parse = (d: IsoDate) => new Date(`${d}T00:00:00Z`);
const iso = (t: Date) => t.toISOString().slice(0, 10);

export const addDays = (d: IsoDate, n: number): IsoDate =>
  iso(new Date(parse(d).getTime() + n * DAY_MS));

/** Today in the browser's time zone. */
export function today(): IsoDate {
  const n = new Date();
  return iso(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
}

/** Monday of the week containing `d`. */
export function mondayOf(d: IsoDate): IsoDate {
  const dow = parse(d).getUTCDay(); // 0 = Sunday
  return addDays(d, -((dow + 6) % 7));
}

const fmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts });
const long = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dayMonth = fmt({ day: 'numeric', month: 'short' });
const monthYear = fmt({ month: 'long', year: 'numeric' });

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Mercredi 6 janvier 2027" */
export const formatLongDate = (d: IsoDate) => capitalise(long.format(parse(d)));

/** "2 déc." */
export const formatShortDate = (d: IsoDate) => dayMonth.format(parse(d));

/** ISO 8601 week number (weeks start on Monday; week 1 holds the year's first Thursday). */
export function isoWeek(d: IsoDate): number {
  const thursday = parse(addDays(mondayOf(d), 3));
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - jan1) / (7 * DAY_MS)) + 1;
}

/** "janvier 2027" or "janvier – février 2027" */
export function formatPeriod(from: IsoDate, to: IsoDate): string {
  const a = parse(from);
  const b = parse(to);
  if (a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()) {
    return monthYear.format(a);
  }
  const first = fmt({ month: 'long' }).format(a);
  return a.getUTCFullYear() === b.getUTCFullYear()
    ? `${first} – ${monthYear.format(b)}`
    : `${monthYear.format(a)} – ${monthYear.format(b)}`;
}
