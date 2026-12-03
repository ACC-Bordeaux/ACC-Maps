import { GROUP_RIDE_SLOTS, type GroupRideDay, type IsoDate, type Slot } from '@accmaps/shared';

/** A route that may be proposed, with its latest scheduled date (null: never scheduled). */
export interface AutofillCandidate {
  id: number;
  slots: readonly Slot[];
  lastDate: IsoDate | null;
}

export interface EmptySlot {
  date: IsoDate;
  day: GroupRideDay;
  slot: Slot;
}

/** Empty slots of the window in chronological order, short before long. */
export function emptySlots(
  dates: { date: IsoDate; day: GroupRideDay }[],
  taken: ReadonlySet<string>,
): EmptySlot[] {
  return dates.flatMap(({ date, day }) =>
    GROUP_RIDE_SLOTS[day]
      .filter((slot) => !taken.has(`${date}|${slot}`))
      .map((slot) => ({ date, day, slot })),
  );
}

/**
 * Picks a route for each empty slot so that routes rotate: never scheduled first, then the one
 * scheduled longest ago. Only routes flagged for the slot are considered, and a route never takes
 * two slots of the same date. Each pick counts as a scheduling on that date, so a route comes back
 * only after every other suitable route has been used. Slots nobody suits are not returned.
 *
 * @param busy `date|routeId` pairs already scheduled (the routes of that day are off limits)
 */
export function planAutofill(
  slots: EmptySlot[],
  candidates: AutofillCandidate[],
  busy: ReadonlySet<string>,
): { date: IsoDate; day: GroupRideDay; slot: Slot; routeId: number }[] {
  const lastDate = new Map(candidates.map((c) => [c.id, c.lastDate]));
  const used = new Set(busy);
  const plan: { date: IsoDate; day: GroupRideDay; slot: Slot; routeId: number }[] = [];
  for (const { date, day, slot } of slots) {
    let best: AutofillCandidate | undefined;
    for (const c of candidates) {
      if (!c.slots.includes(slot) || used.has(`${date}|${c.id}`)) continue;
      if (!best || isBefore(lastDate.get(c.id) ?? null, lastDate.get(best.id) ?? null, c, best)) {
        best = c;
      }
    }
    if (!best) continue;
    plan.push({ date, day, slot, routeId: best.id });
    used.add(`${date}|${best.id}`);
    const prev = lastDate.get(best.id) ?? null;
    if (prev === null || prev < date) lastDate.set(best.id, date);
  }
  return plan;
}

/** True when `a` should be proposed before `b`: never scheduled, then oldest, then lowest id. */
function isBefore(
  da: IsoDate | null,
  db: IsoDate | null,
  a: AutofillCandidate,
  b: AutofillCandidate,
): boolean {
  if (da !== db) {
    if (da === null) return true;
    if (db === null) return false;
    return da < db;
  }
  return a.id < b.id;
}
