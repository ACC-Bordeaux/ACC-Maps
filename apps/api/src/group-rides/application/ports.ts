import type {
  Discipline,
  DuplicateGroupRidesResult,
  IsoDate,
  GroupRide,
  GroupRideDay,
  RouteUsage,
  Slot,
} from '@accmaps/shared';

import type { AutofillCandidate } from '../domain/autofill.js';

/** One route in one slot of one date, to be written to a calendar. */
export interface SlotAssignment {
  date: IsoDate;
  day: GroupRideDay;
  slot: Slot;
  routeId: number;
}

/** Ports: what the use cases need, implemented by the infrastructure layer. */
export interface GroupRideRepository {
  /** Group rides of a discipline's calendar with `from <= date <= to`, oldest first, each with its routes. */
  list(discipline: Discipline, from: IsoDate, to: IsoDate): GroupRide[];
  /** Puts `routeId` in the slot (replacing the one there), creating the group ride if needed. */
  setRoute(discipline: Discipline, a: SlotAssignment): GroupRide;
  /** Empties the slot and deletes the group ride when it has no route left. False when the slot was empty. */
  clearSlot(discipline: Discipline, date: IsoDate, slot: Slot): boolean;
  /**
   * Writes all assignments in one transaction (all or nothing). A slot that already holds a route is
   * left alone (`skip`) or overwritten (`replace`).
   */
  writeAll(
    discipline: Discipline,
    items: SlotAssignment[],
    onConflict: 'skip' | 'replace',
  ): DuplicateGroupRidesResult;
  /** Deletes the group rides of a calendar between two dates (inclusive); returns the slots emptied. */
  clearRange(discipline: Discipline, from: IsoDate, to: IsoDate): number;
  /** Last scheduled date and number of slots scheduled from `today` on, per scheduled route. */
  routeUsage(today: IsoDate): RouteUsage[];
  /** Routes of a discipline with the slots they suit and the latest date they are scheduled. */
  autofillCandidates(discipline: Discipline): AutofillCandidate[];
  /** Discipline of a route, undefined when it does not exist. */
  routeDiscipline(routeId: number): Discipline | undefined;
}
