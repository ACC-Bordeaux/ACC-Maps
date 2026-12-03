import { SLOTS, lastPlannableDate } from '@accmaps/shared';
import type {
  AutofillGroupRidesResult,
  AutofillPreview,
  ClearGroupRidesResult,
  Discipline,
  DuplicateGroupRidesBody,
  DuplicateGroupRidesResult,
  IsoDate,
  GroupRide,
  GroupRideDay,
  RouteUsage,
  Slot,
} from '@accmaps/shared';
import {
  BeyondPlanningHorizonError,
  InvalidGroupRideError,
  GroupRideRouteNotFoundError,
  GroupRideSlotEmptyError,
  PastGroupRideError,
  RouteDisciplineMismatchError,
} from '../domain/errors.js';
import { emptySlots, planAutofill } from '../domain/autofill.js';
import {
  addDays,
  daysBetween,
  isValidDate,
  groupRideDayFor,
  groupRideDayOf,
} from '../domain/group-ride.js';
import type { GroupRideRepository, SlotAssignment } from './ports.js';

export interface GroupRideService {
  /** Group rides of a discipline between two dates (inclusive); days with nothing scheduled are absent. */
  list(discipline: Discipline, from: IsoDate, to: IsoDate): GroupRide[];
  /** Assigns a route to a slot of the group ride of `date`, replacing the route already there. */
  setRoute(discipline: Discipline, date: IsoDate, slot: Slot, routeId: number): GroupRide;
  /** Takes the route off a slot. */
  clearSlot(discipline: Discipline, date: IsoDate, slot: Slot): void;
  /** Copies a date range of a calendar elsewhere, keeping weekdays (a season to the next, or date to date). */
  duplicate(body: DuplicateGroupRidesBody): DuplicateGroupRidesResult;
  /**
   * Fills the empty slots of a window (today onwards) with the routes that suit them, rotating
   * through the library. Slots already filled are never touched.
   */
  autofill(discipline: Discipline, from: IsoDate, to: IsoDate): AutofillGroupRidesResult;
  /** Routes available and empty slots per slot type for an autofill of the period (nothing is written). */
  autofillPreview(discipline: Discipline, from: IsoDate, to: IsoDate): AutofillPreview;
  /** Empties a period of the calendar, from today onwards: past group rides are kept. */
  clearPeriod(discipline: Discipline, from: IsoDate, to: IsoDate): ClearGroupRidesResult;
  routeUsage(): RouteUsage[];
}

/** Longest window a single listing or copy may cover (a season is far below that). */
const MAX_RANGE_DAYS = 400;

function checkRange(from: IsoDate, to: IsoDate) {
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    throw new InvalidGroupRideError('Période invalide.');
  }
  if (daysBetween(from, to) > MAX_RANGE_DAYS)
    throw new InvalidGroupRideError('Période trop longue.');
}

export function createGroupRideService(deps: {
  repo: GroupRideRepository;
  /** Today's date in the club's time zone; group rides before it are read-only. */
  today: () => IsoDate;
}): GroupRideService {
  const { repo, today } = deps;
  const assertNotPast = (date: IsoDate) => {
    if (date < today()) throw new PastGroupRideError();
  };
  /** Planning stops at the end of the week 12 months from now; `date` is the last day written. */
  const assertPlannable = (date: IsoDate) => {
    const limit = lastPlannableDate(today());
    if (date > limit) throw new BeyondPlanningHorizonError(limit);
  };
  /** Empty slots of the period from today on, and the `date|routeId` pairs already scheduled there. */
  function emptyIn(discipline: Discipline, from: IsoDate, to: IsoDate) {
    checkRange(from, to);
    // Past group rides are read-only: start no earlier than today
    const start = from < today() ? today() : from;
    const dates: { date: IsoDate; day: GroupRideDay }[] = [];
    for (let d = start; d <= to; d = addDays(d, 1)) {
      const day = groupRideDayOf(d);
      if (day) dates.push({ date: d, day });
    }
    const existing = repo.list(discipline, start, to);
    const taken = new Set(existing.flatMap((o) => o.routes.map((r) => `${o.date}|${r.slot}`)));
    const busy = new Set(existing.flatMap((o) => o.routes.map((r) => `${o.date}|${r.route.id}`)));
    return { slots: emptySlots(dates, taken), busy };
  }

  return {
    list(discipline, from, to) {
      checkRange(from, to);
      return repo.list(discipline, from, to);
    },

    setRoute(discipline, date, slot, routeId) {
      const day = groupRideDayFor(date, slot);
      assertNotPast(date);
      assertPlannable(date);
      const routeDiscipline = repo.routeDiscipline(routeId);
      if (routeDiscipline === undefined) throw new GroupRideRouteNotFoundError();
      if (routeDiscipline !== discipline) throw new RouteDisciplineMismatchError();
      return repo.setRoute(discipline, { date, day, slot, routeId });
    },

    clearSlot(discipline, date, slot) {
      groupRideDayFor(date, slot);
      assertNotPast(date);
      if (!repo.clearSlot(discipline, date, slot)) throw new GroupRideSlotEmptyError();
    },

    duplicate({ discipline, from, to, targetFrom, onConflict = 'skip' }) {
      checkRange(from, to);
      if (!isValidDate(targetFrom))
        throw new InvalidGroupRideError('Date de destination invalide.');
      assertNotPast(targetFrom); // every copied date is on or after targetFrom
      const shift = daysBetween(from, targetFrom);
      if (shift === 0) throw new InvalidGroupRideError('La destination est identique à la source.');
      // A shift that is not whole weeks would move a Saturday group ride onto another weekday
      if (shift % 7 !== 0) {
        throw new InvalidGroupRideError(
          'Le décalage doit être un nombre entier de semaines (la destination doit tomber le même jour de la semaine).',
        );
      }
      assertPlannable(addDays(to, shift)); // the last copied date must stay within the horizon
      // Snapshot first: copying onto an overlapping range must not re-copy what it just wrote
      const items: SlotAssignment[] = repo.list(discipline, from, to).flatMap((o) =>
        o.routes.map((r) => ({
          date: addDays(o.date, shift),
          day: o.day,
          slot: r.slot,
          routeId: r.route.id,
        })),
      );
      return repo.writeAll(discipline, items, onConflict);
    },

    autofill(discipline, from, to) {
      checkRange(from, to);
      assertPlannable(to);
      const { slots, busy } = emptyIn(discipline, from, to);
      const plan = planAutofill(slots, repo.autofillCandidates(discipline), busy);
      // 'skip' keeps the guarantee that nothing already scheduled is overwritten
      if (plan.length > 0) repo.writeAll(discipline, plan, 'skip');
      return { filled: plan.length, unfilled: slots.length - plan.length };
    },

    autofillPreview(discipline, from, to) {
      checkRange(from, to);
      assertPlannable(to);
      const { slots } = emptyIn(discipline, from, to);
      const candidates = repo.autofillCandidates(discipline);
      return {
        slots: SLOTS.map((slot) => ({
          slot,
          routes: candidates.filter((c) => c.slots.includes(slot)).length,
          empty: slots.filter((s) => s.slot === slot).length,
        })),
      };
    },

    clearPeriod(discipline, from, to) {
      checkRange(from, to);
      const start = from < today() ? today() : from;
      if (start > to) return { removed: 0 };
      return { removed: repo.clearRange(discipline, start, to) };
    },

    routeUsage: () => repo.routeUsage(today()),
  };
}
