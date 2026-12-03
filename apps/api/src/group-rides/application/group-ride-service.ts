import type {
  Discipline,
  DuplicateGroupRidesBody,
  DuplicateGroupRidesResult,
  IsoDate,
  GroupRide,
  RouteUsage,
  Slot,
} from '@accmaps/shared';
import {
  InvalidGroupRideError,
  GroupRideRouteNotFoundError,
  GroupRideSlotEmptyError,
  PastGroupRideError,
  RouteDisciplineMismatchError,
} from '../domain/errors.js';
import { addDays, daysBetween, isValidDate, groupRideDayFor } from '../domain/group-ride.js';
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
  return {
    list(discipline, from, to) {
      checkRange(from, to);
      return repo.list(discipline, from, to);
    },

    setRoute(discipline, date, slot, routeId) {
      const day = groupRideDayFor(date, slot);
      assertNotPast(date);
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

    routeUsage: () => repo.routeUsage(),
  };
}
