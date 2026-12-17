import {
  GROUP_RIDE_DAY_WEEKDAY,
  SLOT_GROUP_RIDE_DAY,
  isSingleRideSlot,
  type IsoDate,
  type GroupRideDay,
  type Slot,
} from '@accmaps/shared';
import { InvalidGroupRideError } from './errors.js';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** UTC timestamp of an ISO date, or undefined when the date does not exist. */
function parse(date: IsoDate): number | undefined {
  const m = ISO_DATE.exec(date);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  // Date.UTC rolls 2027-02-31 over to March: compare to detect it
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) {
    return undefined;
  }
  return t.getTime();
}

/** True when `date` is a valid ISO calendar date. */
export const isValidDate = (date: IsoDate) => parse(date) !== undefined;

function mustParse(date: IsoDate): number {
  const t = parse(date);
  if (t === undefined) throw new InvalidGroupRideError('Date invalide.');
  return t;
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: IsoDate, b: IsoDate) =>
  Math.round((mustParse(b) - mustParse(a)) / DAY_MS);

export const addDays = (date: IsoDate, n: number): IsoDate =>
  new Date(mustParse(date) + n * DAY_MS).toISOString().slice(0, 10);

const DAY_WEEKDAY = GROUP_RIDE_DAY_WEEKDAY;

const WRONG_DAY: Record<GroupRideDay, string> = {
  mon: 'Les sorties du lundi ont lieu un lundi.',
  wed: 'Les sorties du mercredi ont lieu un mercredi.',
  sat: 'Les sorties du samedi ont lieu un samedi.',
  sun: 'Les sorties du dimanche ont lieu un dimanche.',
};

/** Validates that `slot` can be scheduled on `date` and returns the group ride day. */
export function groupRideDayFor(date: IsoDate, slot: Slot): GroupRideDay {
  const weekday = new Date(mustParse(date)).getUTCDay();
  const day = SLOT_GROUP_RIDE_DAY[slot];
  if (weekday !== DAY_WEEKDAY[day]) throw new InvalidGroupRideError(WRONG_DAY[day]);
  return day;
}

/**
 * File name of the GPX of a group ride slot, `ACC_05122026_long.gpx` (date as DDMMYYYY, then the length;
 * Monday and Saturday have a single ride, so no length: `ACC_05122026.gpx`): short and easy to read on a bike
 * computer. Used by the Slack announcement and the member download.
 */
export function rideGpxFileName(date: IsoDate, slot: Slot): string {
  const [year = '', month = '', day = ''] = date.split('-');
  const length = isSingleRideSlot(slot) ? '' : slot.endsWith('_short') ? '_court' : '_long';
  return `ACC_${day}${month}${year}${length}.gpx`;
}

/** Group ride day held on `date`, undefined when it is not a Monday, Wednesday, Saturday or Sunday. */
export function groupRideDayOf(date: IsoDate): GroupRideDay | undefined {
  const weekday = new Date(mustParse(date)).getUTCDay();
  return (Object.keys(DAY_WEEKDAY) as GroupRideDay[]).find((d) => DAY_WEEKDAY[d] === weekday);
}
