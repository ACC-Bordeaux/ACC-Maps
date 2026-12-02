import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { HealthResponse } from '@accmaps/shared';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { createRouteService } from './routes/application/route-service.js';
import { FsGpxStorage } from './routes/infrastructure/fs-gpx-storage.js';
import { SqliteRouteRepository } from './routes/infrastructure/sqlite-route-repository.js';
import { createAuth } from './auth/auth.js';
import { authRoutes, createSessionGuard } from './auth/http.js';
import { routeEndpoints } from './routes/http/endpoints.js';

export const VERSION = process.env.APP_VERSION ?? 'dev';

/** `db`: application database (routes). `authDb`: authentication database, separate. */
export async function buildApp(config: Config, db: Db, authDb: Db): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL },
    // Behind Nginx Proxy Manager: trust X-Forwarded-*
    trustProxy: true,
  });

  app.get('/api/health', async (_req, reply): Promise<HealthResponse> => {
    let dbStatus: HealthResponse['db'] = 'ok';
    try {
      db.prepare('SELECT 1').get();
      authDb.prepare('SELECT 1').get();
    } catch {
      dbStatus = 'error';
    }
    const status = dbStatus === 'ok' ? 'ok' : 'degraded';
    if (status !== 'ok') reply.code(503);
    return { status, version: VERSION, db: dbStatus };
  });

  // Composition root: the only place that knows the concrete implementations
  const routes = createRouteService({
    repo: new SqliteRouteRepository(db),
    storage: new FsGpxStorage(config.GPX_DIR),
  });
  const auth = createAuth(config, authDb);
  await app.register(authRoutes, { auth });
  await app.register(routeEndpoints, {
    service: routes,
    guard: createSessionGuard(auth, config),
  });

  const webDist = config.WEB_DIST ? resolve(config.WEB_DIST) : undefined;
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    // SPA fallback: any non-API path returns index.html
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
