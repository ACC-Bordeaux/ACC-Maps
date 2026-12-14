import type {
  Discipline,
  GpxAnalysis,
  PublicRouteSummary,
  Route,
  RouteClimb,
  RouteMeta,
  RouteSlopes,
  RouteSummary,
} from '@accmaps/shared';

/** Ports: what the use cases need, implemented by the infrastructure layer. */

export interface NewRoute {
  meta: RouteMeta;
  fileName: string;
  fileKey: string;
  fileSha256: string;
  fileSize: number;
  analysis: GpxAnalysis;
  /** Track thumbnail for the list */
  thumb: GpxAnalysis['track'];
}

export interface RouteRepository {
  /** Number the next route will get (used to suggest "Parcours 007") */
  nextNumber(): number;
  findByHash(sha256: string): { id: number; name: string } | undefined;
  list(): RouteSummary[];
  /** One page of the library (newest first), optionally restricted to a discipline. */
  listPage(opts: { offset: number; limit: number; discipline?: Discipline }): {
    routes: RouteSummary[];
    total: number;
  };
  /** Whole library as member summaries (the member app filters and sorts it). */
  listPublic(): PublicRouteSummary[];
  get(id: number): Route | undefined;
  /** Routes with elevation data whose slopes and climbs have not been computed yet. */
  listWithoutTerrain(): Array<{ id: number; fileKey: string }>;
  setTerrain(id: number, slopes: RouteSlopes, climbs: RouteClimb[]): void;
  create(data: NewRoute): Route;
  /** Updates the mapper-editable information only (never the track). */
  update(id: number, meta: RouteMeta): Route | undefined;
  /** Deletes the route and returns the storage key of its GPX file (undefined if it does not exist). */
  remove(id: number): string | undefined;
  /** Storage key and original name of the route's GPX file. */
  getFile(id: number): { fileKey: string; fileName: string; fileSha256: string } | undefined;
}

export interface GpxStorage {
  /** Stores the file as is and returns its storage key (generated, never derived from user input). */
  save(content: Buffer): Promise<string>;
  /** Throws GpxFileMissingError when the file is not on the disk. */
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  /** True when the file is on the disk. */
  exists(key: string): Promise<boolean>;
  /** Writes the file under an existing key (restoring a file that went missing). */
  write(key: string, content: Buffer): Promise<void>;
}
