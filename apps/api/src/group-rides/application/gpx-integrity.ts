import type { IsoDate } from '@accmaps/shared';
import type { GroupRideRepository } from './ports.js';

/** What the check needs from the GPX storage (implemented by the routes module's storage). */
export interface GpxFiles {
  /** True when the file is on the disk. Must not report a file missing unless it really is not there. */
  exists(key: string): Promise<boolean>;
  /** False when the storage looks absent or empty (volume not mounted, wrong folder): see the check. */
  isAvailable(): Promise<boolean>;
}

/** The part of a logger the check uses (Fastify's logger fits). */
export interface Logger {
  debug(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface GpxCheckResult {
  /** Routes scheduled from today on whose file was looked for */
  checked: number;
  /** Routes whose file was gone: taken off the planning from today on */
  removed: { routeId: number; name: string; slots: number }[];
  /** True when the check stopped because the storage looked unavailable: nothing was touched */
  skipped: boolean;
}

/**
 * Safeguard that should never have anything to do: a route scheduled for a coming group ride must
 * still have its GPX file. When the file is gone, the route is taken off every group ride from today
 * on (past ones are history and stay), and it is logged. The route itself and its past rides are kept.
 *
 * Deliberately conservative, because deleting planning is not undoable:
 * - a file is only "gone" when the disk says it does not exist (any other error leaves it alone);
 * - when the storage looks absent or empty (e.g. the data volume was not mounted), the whole check is
 *   skipped with an error: that is an infrastructure problem, not a hundred lost files.
 */
export function createGpxCheck(deps: {
  repo: GroupRideRepository;
  files: GpxFiles;
  today: () => IsoDate;
  log: Logger;
}): () => Promise<GpxCheckResult> {
  const { repo, files, today, log } = deps;
  return async () => {
    const from = today();
    const upcoming = repo.upcomingRoutes(from);
    const result: GpxCheckResult = { checked: upcoming.length, removed: [], skipped: false };
    if (upcoming.length === 0) return result;

    if (!(await files.isAvailable())) {
      log.error(
        { routes: upcoming.length },
        'GPX storage absent or empty while routes are scheduled: check skipped, planning left untouched',
      );
      return { ...result, skipped: true };
    }

    let unchecked = 0;
    for (const route of upcoming) {
      let present: boolean;
      try {
        present = await files.exists(route.fileKey);
      } catch (err) {
        unchecked++;
        log.error({ routeId: route.routeId, err }, 'cannot check GPX file, route left untouched');
        continue;
      }
      if (present) continue;
      const slots = repo.removeRouteFromUpcoming(route.routeId, from);
      result.removed.push({ routeId: route.routeId, name: route.name, slots: slots.length });
      log.warn(
        {
          routeId: route.routeId,
          name: route.name,
          fileKey: route.fileKey,
          removed: slots.map((s) => `${s.discipline} ${s.date} ${s.slot}`),
        },
        'GPX file missing: route taken off the upcoming planning',
      );
    }
    if (result.removed.length === 0 && unchecked === 0)
      log.debug({ checked: result.checked }, 'GPX files check: all present');
    return result;
  };
}
