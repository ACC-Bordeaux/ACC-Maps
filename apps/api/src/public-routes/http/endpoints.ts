import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  DIRECTIONS,
  DISCIPLINES,
  RELIEFS,
  ROUTE_SORTS,
  SLOTS,
  searchRoutes,
  type PublicGpxLink,
  type PublicRouteDetail,
  type PublicRoutePage,
} from '@accmaps/shared';
import type { RouteService } from '../../routes/application/route-service.js';
import { toPublicSummary } from '../../routes/domain/public.js';
import { GpxFileMissingError, RouteNotFoundError } from '../../routes/domain/errors.js';
import { contentDisposition } from '../../routes/http/endpoints.js';

/** OpenAPI description, shipped with the app (`apps/api/docs/`, same depth from `src/` and from `dist/`). */
const OPENAPI_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/openapi.yaml');

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** Access control hook: the member guard (any signed-in member or admin). */
export type AccessGuard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

const optionalNumber = z.coerce.number().min(0).max(100_000).optional();

const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  discipline: z.enum(DISCIPLINES).optional(),
  /** Name or route number */
  q: z.string().trim().max(100).optional(),
  relief: z.enum(RELIEFS).optional(),
  /** Comma-separated slots, any of them (e.g. `wed_short,sat_short`) */
  slots: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',') : undefined))
    .pipe(z.array(z.enum(SLOTS)).optional()),
  distanceMinKm: optionalNumber,
  distanceMaxKm: optionalNumber,
  gainMinM: optionalNumber,
  gainMaxM: optionalNumber,
  /** Direction the wind comes from, for `sort=wind` */
  wind: z.enum(DIRECTIONS).optional(),
  sort: z.enum(ROUTE_SORTS).default('recent'),
});

/** Name of the downloaded file: short and neutral, `parcours-012.gpx` (the stored name stays internal). */
const downloadName = (id: number) => `parcours-${String(id).padStart(3, '0')}.gpx`;

/**
 * Public read-only API: paginated library, route detail, GPX download.
 * Rate limited per client IP, since anyone can call it for now.
 */
export async function publicRouteEndpoints(
  app: FastifyInstance,
  opts: {
    service: RouteService;
    access: AccessGuard;
    /** Public URL of the app, used to build absolute links. */
    baseUrl: string;
    limits: { default: number; gpx: number };
  },
) {
  const { service, access } = opts;
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const gpxUrl = (id: number) => `${baseUrl}/api/public/routes/${id}/gpx`;

  // The API description stays readable without a session; everything else requires a member
  app.addHook('onRequest', (req, reply) =>
    req.url.split('?')[0] === '/api/public/openapi.yaml' ? Promise.resolve() : access(req, reply),
  );
  await app.register(rateLimit, {
    max: opts.limits.default,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      error: 'Trop de requêtes, réessayez dans quelques instants.',
      code: 'rate_limited',
      retryAfterSeconds: Math.ceil(ctx.ttl / 1000),
    }),
  });

  // Error shape consistent with the admin API: { error, code? }
  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof RouteNotFoundError) return reply.code(404).send({ error: err.message });
    if (err instanceof GpxFileMissingError) {
      return reply.code(404).send({ error: err.message, code: 'gpx_missing' });
    }
    if (err.statusCode && err.statusCode < 500) {
      const { error, ...rest } = err as unknown as { error?: string };
      return reply.code(err.statusCode).send({ ...rest, error: error ?? err.message });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne.' });
  });

  /** Parses `:id`; anything that is not a positive integer is simply "not found". */
  const parseId = (req: FastifyRequest): number => {
    const id = z.coerce
      .number()
      .int()
      .positive()
      .safeParse((req.params as { id: string }).id);
    if (!id.success) throw new RouteNotFoundError();
    return id.data;
  };

  // Read once at startup: a missing file fails fast instead of on the first request
  const openapi = readFileSync(OPENAPI_PATH, 'utf8');
  app.get('/api/public/openapi.yaml', async (_req, reply) =>
    reply
      .header('content-type', 'application/yaml; charset=utf-8')
      .header('cache-control', 'public, max-age=300')
      .send(openapi),
  );

  app.get('/api/public/routes', async (req, reply): Promise<PublicRoutePage | undefined> => {
    const q = querySchema.safeParse(req.query);
    if (!q.success) {
      await reply.code(400).send({
        error: q.error.issues[0]?.message ?? 'Paramètres invalides.',
        code: 'invalid_query',
      });
      return undefined;
    }
    const { page, pageSize, ...filters } = q.data;
    const all = searchRoutes(service.listPublic(), filters);
    const total = all.length;
    const routes = all.slice((page - 1) * pageSize, page * pageSize);
    return {
      routes,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  });

  app.get('/api/public/routes/:id', async (req): Promise<PublicRouteDetail> => {
    const id = parseId(req);
    const r = await service.detail(id);
    return {
      ...toPublicSummary(r, r.outboundDirection),
      elevationMinM: r.elevationMinM,
      elevationMaxM: r.elevationMaxM,
      isLoop: r.isLoop,
      track: r.track,
      profile: r.profile,
      slopes: r.slopes,
      climbs: r.climbs ?? [],
      updatedAt: r.updatedAt,
      gpxUrl: r.gpxMissing ? null : gpxUrl(id),
    };
  });

  /** The download link, as JSON (404 `gpx_missing` when the file is no longer on the disk). */
  app.get('/api/public/routes/:id/gpx-link', async (req): Promise<PublicGpxLink> => {
    const id = parseId(req);
    const r = await service.detail(id);
    if (r.gpxMissing) throw new GpxFileMissingError();
    return { url: gpxUrl(id) };
  });

  /** The GPX file itself (the target of `gpxUrl`), under a stricter rate limit. */
  app.get(
    '/api/public/routes/:id/gpx',
    { config: { rateLimit: { max: opts.limits.gpx, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const id = parseId(req);
      const { content } = await service.getGpx(id);
      return reply
        .header('content-type', 'application/gpx+xml')
        .header('content-disposition', contentDisposition(downloadName(id)))
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff')
        .send(content);
    },
  );
}
