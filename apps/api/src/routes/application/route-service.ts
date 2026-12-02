import { createHash } from 'node:crypto';
import type { GpxAnalysis, Route, RouteMeta, RouteSummary } from '@accmaps/shared';
import { analyseGpx, simplify } from '../domain/gpx.js';
import { DuplicateRouteError, RouteNotFoundError } from '../domain/errors.js';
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
  get(id: number): Route;
  /** Edits name, discipline and slots. The track itself cannot be changed: delete and re-import instead. */
  update(id: number, meta: RouteMeta): Route;
  /** Deletes the route and its GPX file. */
  delete(id: number): Promise<void>;
  /** The original GPX file, for download. */
  getGpx(id: number): Promise<{ content: Buffer; fileName: string }>;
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

    get(id) {
      const route = repo.get(id);
      if (!route) throw new RouteNotFoundError();
      return route;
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
  };
}
