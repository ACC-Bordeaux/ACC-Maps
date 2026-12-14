import { createHash } from 'node:crypto';
import type {
  Discipline,
  GpxAnalysis,
  PublicRouteSummary,
  Route,
  RouteDetail,
  RouteMeta,
  RouteSummary,
} from '@accmaps/shared';
import { analyseGpx, simplify, terrainOfGpx } from '../domain/gpx.js';
import {
  DuplicateRouteError,
  GpxMismatchError,
  GpxPresentError,
  RouteNotFoundError,
} from '../domain/errors.js';
import type { GpxStorage, RouteRepository } from './ports.js';

export interface GpxFile {
  content: Buffer;
  fileName: string;
}

export interface RouteService {
  /** Reads the GPX and returns the computed values and suggestions, without storing anything. */
  analyse(file: GpxFile): GpxAnalysis;
  create(file: GpxFile, meta: RouteMeta): Promise<Route>;
  list(): RouteSummary[];
  /** One page of the library (1-based `page`), newest first. */
  listPage(opts: { page: number; pageSize: number; discipline?: Discipline }): {
    routes: RouteSummary[];
    total: number;
  };
  /** Whole library for members (filtered and sorted by `searchRoutes`), without internal file names. */
  listPublic(): PublicRouteSummary[];
  get(id: number): Route;
  /**
   * Computes the slopes and climbs of the routes that lack them (imported before they existed),
   * reading their GPX file. A file that is missing or unreadable is skipped. Returns how many were filled.
   */
  backfillTerrain(): Promise<number>;
  /** The route and whether its GPX file is still on the disk. */
  detail(id: number): Promise<RouteDetail>;
  /** Edits name, discipline and slots. The track itself cannot be changed: delete and re-import instead. */
  update(id: number, meta: RouteMeta): Route;
  /** Deletes the route and its GPX file. */
  delete(id: number): Promise<void>;
  /** The original GPX file, for download. */
  getGpx(id: number): Promise<{ content: Buffer; fileName: string }>;
  /**
   * Puts back the GPX file of a route whose file went missing. Only the very file that was imported
   * is accepted (same SHA-256), so the stored track and statistics stay consistent with it.
   */
  restoreGpx(id: number, content: Buffer): Promise<void>;
}

const THUMB_POINTS = 60;
const MAX_FILE_NAME = 255;
/** Product text: the default name suggested to the mapper is French ("Parcours 007"). */
const DEFAULT_NAME_PREFIX = 'Parcours';

export function createRouteService(deps: {
  repo: RouteRepository;
  storage: GpxStorage;
}): RouteService {
  const { repo, storage } = deps;

  const analyse = (file: GpxFile, defaultName: string) =>
    analyseGpx(file.content.toString('utf8'), file.fileName, defaultName);

  return {
    analyse: (file) =>
      analyse(file, `${DEFAULT_NAME_PREFIX} ${String(repo.nextNumber()).padStart(3, '0')}`),

    async create(file, meta) {
      const analysis = analyse(file, '');

      const fileSha256 = createHash('sha256').update(file.content).digest('hex');
      const existing = repo.findByHash(fileSha256);
      if (existing) throw new DuplicateRouteError(existing);

      const fileKey = await storage.save(file.content);
      try {
        return repo.create({
          meta,
          fileName: file.fileName.slice(0, MAX_FILE_NAME),
          fileKey,
          fileSha256,
          fileSize: file.content.length,
          analysis,
          thumb: simplify(analysis.track, THUMB_POINTS),
        });
      } catch (err) {
        await storage.remove(fileKey).catch(() => undefined); // no orphan file if the database refuses
        throw err;
      }
    },

    list: () => repo.list(),

    listPage: ({ page, pageSize, discipline }) =>
      repo.listPage({ offset: (page - 1) * pageSize, limit: pageSize, discipline }),

    listPublic: () => repo.listPublic(),

    async backfillTerrain() {
      let filled = 0;
      for (const { id, fileKey } of repo.listWithoutTerrain()) {
        try {
          const terrain = terrainOfGpx((await storage.read(fileKey)).toString('utf8'));
          if (!terrain) continue;
          repo.setTerrain(id, terrain.slopes, terrain.climbs);
          filled++;
        } catch {
          // missing or unreadable file: the route simply has no slopes and climbs yet
        }
      }
      return filled;
    },

    get(id) {
      const route = repo.get(id);
      if (!route) throw new RouteNotFoundError();
      return route;
    },

    async detail(id) {
      const route = repo.get(id);
      const file = repo.getFile(id);
      if (!route || !file) throw new RouteNotFoundError();
      return { ...route, gpxMissing: !(await storage.exists(file.fileKey)) };
    },

    update(id, meta) {
      const route = repo.update(id, meta);
      if (!route) throw new RouteNotFoundError();
      return route;
    },

    async delete(id) {
      const fileKey = repo.remove(id);
      if (fileKey === undefined) throw new RouteNotFoundError();
      // The row is gone; a file that cannot be removed (already missing) must not turn this into an error
      await storage.remove(fileKey).catch(() => undefined);
    },

    async getGpx(id) {
      const file = repo.getFile(id);
      if (!file) throw new RouteNotFoundError();
      return { content: await storage.read(file.fileKey), fileName: file.fileName };
    },

    async restoreGpx(id, content) {
      const file = repo.getFile(id);
      if (!file) throw new RouteNotFoundError();
      if (await storage.exists(file.fileKey)) throw new GpxPresentError();
      if (createHash('sha256').update(content).digest('hex') !== file.fileSha256) {
        throw new GpxMismatchError();
      }
      await storage.write(file.fileKey, content);
    },
  };
}
