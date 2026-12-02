import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { HealthResponse } from '@accmaps/shared';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { parcoursRoutes } from './parcours/routes.js';

export const VERSION = process.env.APP_VERSION ?? 'dev';

export async function buildApp(config: Config, db: Db): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL },
    // Derrière Nginx Proxy Manager : on fait confiance à X-Forwarded-*
    trustProxy: true,
  });

  app.get('/api/health', async (_req, reply): Promise<HealthResponse> => {
    let dbStatus: HealthResponse['db'] = 'ok';
    try {
      db.prepare('SELECT 1').get();
    } catch {
      dbStatus = 'error';
    }
    const status = dbStatus === 'ok' ? 'ok' : 'degraded';
    if (status !== 'ok') reply.code(503);
    return { status, version: VERSION, db: dbStatus };
  });

  await app.register(parcoursRoutes, { config, db });

  const webDist = config.WEB_DIST ? resolve(config.WEB_DIST) : undefined;
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    // Fallback SPA : toute route non-API renvoie index.html
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
