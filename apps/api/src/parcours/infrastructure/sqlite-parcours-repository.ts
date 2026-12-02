import type {
  Creneau,
  LatLon,
  Parcours,
  ParcoursSummary,
  Pratique,
  ProfilePoint,
  Relief,
} from '@accmaps/shared';
import type { Db } from '../../db.js';
import type { NewParcours, ParcoursRepository } from '../application/ports.js';

interface Row {
  id: number;
  name: string;
  pratique: Pratique;
  creneaux: string;
  file_name: string;
  distance_m: number;
  elevation_gain_m: number | null;
  elevation_min_m: number | null;
  elevation_max_m: number | null;
  relief: Relief | null;
  outbound_direction: Parcours['outboundDirection'];
  is_loop: number;
  point_count: number;
  track: string;
  thumb: string;
  profile: string;
  created_at: string;
  updated_at: string;
}

const LIST_COLUMNS =
  'id, name, pratique, creneaux, file_name, distance_m, elevation_gain_m, relief, thumb, created_at';

const toSummary = (r: Row): ParcoursSummary => ({
  id: r.id,
  name: r.name,
  pratique: r.pratique,
  creneaux: JSON.parse(r.creneaux) as Creneau[],
  fileName: r.file_name,
  distanceM: r.distance_m,
  elevationGainM: r.elevation_gain_m,
  relief: r.relief,
  thumb: JSON.parse(r.thumb) as LatLon[],
  createdAt: r.created_at,
});

const toParcours = (r: Row): Parcours => ({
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

export class SqliteParcoursRepository implements ParcoursRepository {
  constructor(private readonly db: Db) {}

  nextNumber(): number {
    const row = this.db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'parcours'").get() as
      { seq: number } | undefined;
    return (row?.seq ?? 0) + 1;
  }

  findByHash(sha256: string) {
    return this.db.prepare('SELECT id, name FROM parcours WHERE file_sha256 = ?').get(sha256) as
      { id: number; name: string } | undefined;
  }

  list(): ParcoursSummary[] {
    const rows = this.db
      .prepare(`SELECT ${LIST_COLUMNS} FROM parcours ORDER BY created_at DESC, id DESC`)
      .all() as Row[];
    return rows.map(toSummary);
  }

  get(id: number): Parcours | undefined {
    const row = this.db.prepare('SELECT * FROM parcours WHERE id = ?').get(id) as Row | undefined;
    return row && toParcours(row);
  }

  create(d: NewParcours): Parcours {
    const a = d.analysis;
    const info = this.db
      .prepare(
        `INSERT INTO parcours (name, pratique, creneaux, file_name, file_key, file_sha256, file_size,
           distance_m, elevation_gain_m, elevation_min_m, elevation_max_m, relief, outbound_direction,
           is_loop, point_count, track, thumb, profile)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        d.meta.name,
        d.meta.pratique,
        JSON.stringify(d.meta.creneaux),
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
}
