import type {
  Discipline,
  LatLon,
  ProfilePoint,
  Relief,
  Route,
  RouteMeta,
  RouteSummary,
  Slot,
} from '@accmaps/shared';
import type { Db } from '../../db.js';
import { RouteInUseError } from '../domain/errors.js';
import type { NewRoute, RouteRepository } from '../application/ports.js';

export interface Row {
  id: number;
  name: string;
  discipline: Discipline;
  slots: string;
  file_name: string;
  distance_m: number;
  elevation_gain_m: number | null;
  elevation_min_m: number | null;
  elevation_max_m: number | null;
  relief: Relief | null;
  outbound_direction: Route['outboundDirection'];
  is_loop: number;
  point_count: number;
  track: string;
  thumb: string;
  profile: string;
  created_at: string;
  updated_at: string;
}

export const LIST_COLUMNS =
  'id, name, discipline, slots, file_name, distance_m, elevation_gain_m, relief, thumb, created_at';

export const toSummary = (r: Row): RouteSummary => ({
  id: r.id,
  name: r.name,
  discipline: r.discipline,
  slots: JSON.parse(r.slots) as Slot[],
  fileName: r.file_name,
  distanceM: r.distance_m,
  elevationGainM: r.elevation_gain_m,
  relief: r.relief,
  thumb: JSON.parse(r.thumb) as LatLon[],
  createdAt: r.created_at,
});

const toRoute = (r: Row): Route => ({
  ...toSummary(r),
  elevationMinM: r.elevation_min_m,
  elevationMaxM: r.elevation_max_m,
  outboundDirection: r.outbound_direction,
  isLoop: r.is_loop === 1,
  pointCount: r.point_count,
  track: JSON.parse(r.track) as LatLon[],
  profile: JSON.parse(r.profile) as ProfilePoint[],
  updatedAt: r.updated_at,
});

export class SqliteRouteRepository implements RouteRepository {
  constructor(private readonly db: Db) {}

  nextNumber(): number {
    const row = this.db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'routes'").get() as
      { seq: number } | undefined;
    return (row?.seq ?? 0) + 1;
  }

  findByHash(sha256: string) {
    return this.db.prepare('SELECT id, name FROM routes WHERE file_sha256 = ?').get(sha256) as
      { id: number; name: string } | undefined;
  }

  list(): RouteSummary[] {
    const rows = this.db
      .prepare(`SELECT ${LIST_COLUMNS} FROM routes ORDER BY created_at DESC, id DESC`)
      .all() as Row[];
    return rows.map(toSummary);
  }

  listPage({
    offset,
    limit,
    discipline,
  }: {
    offset: number;
    limit: number;
    discipline?: Discipline;
  }) {
    const where = discipline ? 'WHERE discipline = ?' : '';
    const params = discipline ? [discipline] : [];
    const { total } = this.db
      .prepare(`SELECT COUNT(*) AS total FROM routes ${where}`)
      .get(...params) as { total: number };
    const rows = this.db
      .prepare(
        `SELECT ${LIST_COLUMNS} FROM routes ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Row[];
    return { routes: rows.map(toSummary), total };
  }

  get(id: number): Route | undefined {
    const row = this.db.prepare('SELECT * FROM routes WHERE id = ?').get(id) as Row | undefined;
    return row && toRoute(row);
  }

  create(d: NewRoute): Route {
    const a = d.analysis;
    const info = this.db
      .prepare(
        `INSERT INTO routes (name, discipline, slots, file_name, file_key, file_sha256, file_size,
           distance_m, elevation_gain_m, elevation_min_m, elevation_max_m, relief, outbound_direction,
           is_loop, point_count, track, thumb, profile)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        d.meta.name,
        d.meta.discipline,
        JSON.stringify(d.meta.slots),
        d.fileName,
        d.fileKey,
        d.fileSha256,
        d.fileSize,
        a.distanceM,
        a.elevationGainM,
        a.elevationMinM,
        a.elevationMaxM,
        a.relief,
        a.outboundDirection,
        a.isLoop ? 1 : 0,
        a.pointCount,
        JSON.stringify(a.track),
        JSON.stringify(d.thumb),
        JSON.stringify(a.profile),
      );
    return this.get(Number(info.lastInsertRowid))!;
  }

  update(id: number, meta: RouteMeta): Route | undefined {
    const info = this.db
      .prepare(
        "UPDATE routes SET name = ?, discipline = ?, slots = ?, updated_at = datetime('now') WHERE id = ?",
      )
      .run(meta.name, meta.discipline, JSON.stringify(meta.slots), id);
    return info.changes > 0 ? this.get(id) : undefined;
  }

  remove(id: number): string | undefined {
    const row = this.db.prepare('SELECT file_key FROM routes WHERE id = ?').get(id) as
      { file_key: string } | undefined;
    if (!row) return undefined;
    try {
      this.db.prepare('DELETE FROM routes WHERE id = ?').run(id);
    } catch (err) {
      // group_ride_routes references the route with ON DELETE RESTRICT (reported as a trigger constraint)
      if ((err as Error).message.includes('FOREIGN KEY constraint failed'))
        throw new RouteInUseError();
      throw err;
    }
    return row.file_key;
  }

  getFile(id: number) {
    const row = this.db
      .prepare('SELECT file_key, file_name, file_sha256 FROM routes WHERE id = ?')
      .get(id) as { file_key: string; file_name: string; file_sha256: string } | undefined;
    return row && { fileKey: row.file_key, fileName: row.file_name, fileSha256: row.file_sha256 };
  }
}
