import type {
  Discipline,
  DuplicateGroupRidesResult,
  IsoDate,
  GroupRide,
  GroupRideDay,
  GroupRideRoute,
  RouteUsage,
  Slot,
} from '@accmaps/shared';
import { GROUP_RIDE_SLOTS } from '@accmaps/shared';
import type { Db } from '../../db.js';
import {
  toSummary,
  type Row as RouteRow,
} from '../../routes/infrastructure/sqlite-route-repository.js';
import type { AutofillCandidate } from '../domain/autofill.js';
import type {
  GroupRideRepository,
  RemovedSlot,
  SlotAssignment,
  UpcomingRoute,
} from '../application/ports.js';

interface GroupRideRow {
  id: number;
  date: IsoDate;
  day: GroupRideDay;
}

type SlotRow = RouteRow & { group_ride_id: number; slot: Slot };

/** The route columns the summary needs, prefixed so they do not clash with the group ride columns. */
const ROUTE_COLUMNS =
  'r.id, r.name, r.discipline, r.slots, r.file_name, r.distance_m, r.elevation_gain_m, r.relief, r.thumb, r.created_at';

export class SqliteGroupRideRepository implements GroupRideRepository {
  constructor(private readonly db: Db) {}

  list(discipline: Discipline, from: IsoDate, to: IsoDate): GroupRide[] {
    const groupRides = this.db
      .prepare(
        'SELECT id, date, day FROM group_rides WHERE discipline = ? AND date >= ? AND date <= ? ORDER BY date',
      )
      .all(discipline, from, to) as GroupRideRow[];
    if (groupRides.length === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT o.id AS group_ride_id, orr.slot, ${ROUTE_COLUMNS}
         FROM group_rides o
         JOIN group_ride_routes orr ON orr.group_ride_id = o.id
         JOIN routes r ON r.id = orr.route_id
         WHERE o.discipline = ? AND o.date >= ? AND o.date <= ?`,
      )
      .all(discipline, from, to) as SlotRow[];
    const byGroupRide = new Map<number, GroupRideRoute[]>();
    for (const row of rows) {
      const list = byGroupRide.get(row.group_ride_id) ?? [];
      list.push({ slot: row.slot, route: toSummary(row) });
      byGroupRide.set(row.group_ride_id, list);
    }
    return groupRides.map((o) => ({
      discipline,
      date: o.date,
      day: o.day,
      routes: this.ordered(o.day, byGroupRide.get(o.id) ?? []),
    }));
  }

  setRoute(discipline: Discipline, a: SlotAssignment): GroupRide {
    this.db.transaction(() => this.put(discipline, a, 'replace'))();
    return this.list(discipline, a.date, a.date)[0]!;
  }

  clearSlot(discipline: Discipline, date: IsoDate, slot: Slot): boolean {
    return this.db.transaction(() => {
      const groupRide = this.db
        .prepare('SELECT id FROM group_rides WHERE discipline = ? AND date = ?')
        .get(discipline, date) as { id: number } | undefined;
      if (!groupRide) return false;
      const removed = this.db
        .prepare('DELETE FROM group_ride_routes WHERE group_ride_id = ? AND slot = ?')
        .run(groupRide.id, slot).changes;
      if (removed === 0) return false;
      this.db
        .prepare(
          'DELETE FROM group_rides WHERE id = ? AND NOT EXISTS (SELECT 1 FROM group_ride_routes WHERE group_ride_id = ?)',
        )
        .run(groupRide.id, groupRide.id);
      return true;
    })();
  }

  writeAll(
    discipline: Discipline,
    items: SlotAssignment[],
    onConflict: 'skip' | 'replace',
  ): DuplicateGroupRidesResult {
    return this.db.transaction(() => {
      const result: DuplicateGroupRidesResult = { created: 0, replaced: 0, skipped: 0 };
      for (const item of items) result[this.put(discipline, item, onConflict)]++;
      return result;
    })();
  }

  clearRange(discipline: Discipline, from: IsoDate, to: IsoDate): number {
    return this.db.transaction(() => {
      const removed = (
        this.db
          .prepare(
            `SELECT COUNT(*) AS n FROM group_ride_routes
             WHERE group_ride_id IN (
               SELECT id FROM group_rides WHERE discipline = ? AND date >= ? AND date <= ?)`,
          )
          .get(discipline, from, to) as { n: number }
      ).n;
      // group_ride_routes rows go with their group ride (ON DELETE CASCADE)
      this.db
        .prepare('DELETE FROM group_rides WHERE discipline = ? AND date >= ? AND date <= ?')
        .run(discipline, from, to);
      return removed;
    })();
  }

  upcomingRoutes(today: IsoDate): UpcomingRoute[] {
    return this.db
      .prepare(
        `SELECT DISTINCT r.id AS routeId, r.name, r.file_key AS fileKey
         FROM group_ride_routes orr
         JOIN group_rides o ON o.id = orr.group_ride_id
         JOIN routes r ON r.id = orr.route_id
         WHERE o.date >= ?
         ORDER BY r.id`,
      )
      .all(today) as UpcomingRoute[];
  }

  removeRouteFromUpcoming(routeId: number, today: IsoDate): RemovedSlot[] {
    return this.db.transaction(() => {
      const removed = this.db
        .prepare(
          `SELECT o.discipline, o.date, orr.slot
           FROM group_ride_routes orr JOIN group_rides o ON o.id = orr.group_ride_id
           WHERE orr.route_id = ? AND o.date >= ?
           ORDER BY o.date, orr.slot`,
        )
        .all(routeId, today) as RemovedSlot[];
      this.db
        .prepare(
          `DELETE FROM group_ride_routes
           WHERE route_id = ? AND group_ride_id IN (SELECT id FROM group_rides WHERE date >= ?)`,
        )
        .run(routeId, today);
      // A group ride without any route left disappears, as when a slot is emptied by hand
      this.db
        .prepare(
          `DELETE FROM group_rides
           WHERE date >= ? AND NOT EXISTS (SELECT 1 FROM group_ride_routes WHERE group_ride_id = group_rides.id)`,
        )
        .run(today);
      return removed;
    })();
  }

  routeUsage(today: IsoDate): RouteUsage[] {
    return this.db
      .prepare(
        `SELECT orr.route_id AS routeId, MAX(o.date) AS lastDate,
                SUM(o.date >= ?) AS upcomingCount
         FROM group_ride_routes orr JOIN group_rides o ON o.id = orr.group_ride_id
         GROUP BY orr.route_id`,
      )
      .all(today) as RouteUsage[];
  }

  autofillCandidates(discipline: Discipline): AutofillCandidate[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.slots, MAX(o.date) AS lastDate
         FROM routes r
         LEFT JOIN group_ride_routes orr ON orr.route_id = r.id
         LEFT JOIN group_rides o ON o.id = orr.group_ride_id
         WHERE r.discipline = ?
         GROUP BY r.id`,
      )
      .all(discipline) as { id: number; slots: string; lastDate: IsoDate | null }[];
    return rows.map((r) => ({
      id: r.id,
      slots: JSON.parse(r.slots) as Slot[],
      lastDate: r.lastDate,
    }));
  }

  routeDiscipline(routeId: number): Discipline | undefined {
    const row = this.db.prepare('SELECT discipline FROM routes WHERE id = ?').get(routeId) as
      { discipline: Discipline } | undefined;
    return row?.discipline;
  }

  /** Writes one slot (inside a transaction) and says what happened to it. */
  private put(
    discipline: Discipline,
    a: SlotAssignment,
    onConflict: 'skip' | 'replace',
  ): 'created' | 'replaced' | 'skipped' {
    this.db
      .prepare('INSERT OR IGNORE INTO group_rides (discipline, date, day) VALUES (?, ?, ?)')
      .run(discipline, a.date, a.day);
    const groupRide = this.db
      .prepare('SELECT id FROM group_rides WHERE discipline = ? AND date = ?')
      .get(discipline, a.date) as { id: number };
    const existing = this.db
      .prepare('SELECT route_id FROM group_ride_routes WHERE group_ride_id = ? AND slot = ?')
      .get(groupRide.id, a.slot) as { route_id: number } | undefined;
    if (existing && onConflict === 'skip') return 'skipped';
    this.db
      .prepare(
        `INSERT INTO group_ride_routes (group_ride_id, slot, route_id) VALUES (?, ?, ?)
         ON CONFLICT (group_ride_id, slot) DO UPDATE SET route_id = excluded.route_id`,
      )
      .run(groupRide.id, a.slot, a.routeId);
    return existing ? 'replaced' : 'created';
  }

  /** Short first, then long (the order of GROUP_RIDE_SLOTS). */
  private ordered(day: GroupRideDay, items: GroupRideRoute[]): GroupRideRoute[] {
    const order = GROUP_RIDE_SLOTS[day];
    return [...items].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  }
}
