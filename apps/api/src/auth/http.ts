import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Auth } from './auth.js';
import type { Config } from '../config.js';

/** Expose Better Auth sous /api/auth/* (connexion, déconnexion, session). */
export async function authRoutes(app: FastifyInstance, opts: { auth: Auth }) {
  const { auth } = opts;
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(req, reply) {
      // Fastify → Request standard (fetch) → Response → Fastify
      const url = new URL(req.url, `${req.protocol}://${req.hostname}`);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.append(k, Array.isArray(v) ? v.join(', ') : v);
      }
      const request = new Request(url, {
        method: req.method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
      });
      const response = await auth.handler(request);

      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'set-cookie') reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies); // plusieurs cookies : ne pas les fusionner
      return reply.send(response.body ? await response.text() : null);
    },
  });
}

export type SessionGuard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/**
 * Garde des routes d'admin : exige une session valide (401 sinon) et, pour les requêtes qui modifient
 * des données, refuse une origine inconnue (403) en complément du SameSite=Lax des cookies.
 */
export function createSessionGuard(auth: Auth, config: Config): SessionGuard {
  const allowed = new Set([new URL(config.BETTER_AUTH_URL).origin, ...config.TRUSTED_ORIGINS]);
  const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

  return async (req, reply) => {
    const origin = req.headers.origin;
    if (!SAFE.has(req.method) && origin && !allowed.has(origin)) {
      return reply.code(403).send({ error: 'Origine non autorisée.', code: 'forbidden_origin' });
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) headers.append(k, Array.isArray(v) ? v.join(', ') : v);
    }
    const session = await auth.api.getSession({ headers });
    if (!session) {
      return reply.code(401).send({ error: 'Authentification requise.', code: 'unauthenticated' });
    }
  };
}
