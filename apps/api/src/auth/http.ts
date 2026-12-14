import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Auth } from './auth.js';
import { isStaffRole } from '@accmaps/shared';
import type { Config } from '../config.js';

/** Exposes Better Auth under /api/auth/* (sign-in, sign-out, session). */
export async function authRoutes(app: FastifyInstance, opts: { auth: Auth }) {
  const { auth } = opts;
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(req, reply) {
      // Fastify → standard fetch Request → Response → Fastify
      const url = new URL(req.url, `${req.protocol}://${req.hostname}`);
      const request = new Request(url, {
        method: req.method,
        headers: fromNodeHeaders(req.headers),
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
      });
      const response = await auth.handler(request);

      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'set-cookie') reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies); // several cookies: do not merge them
      return reply.send(response.body ? await response.text() : null);
    },
  });
}

export type SessionGuard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/**
 * Guard requiring a valid session (401 otherwise) and, for requests that change data, rejecting an
 * unknown origin (403) on top of the cookies' SameSite=Lax. `staffOnly` also requires an admin-team
 * role (`mapper` or `superadmin`): a member signed in with Slack gets 403 `forbidden_role`.
 * Admin endpoints use `staffOnly: true`; the member endpoints (library, group rides) any session.
 */
export function createSessionGuard(
  auth: Auth,
  config: Config,
  opts: { staffOnly?: boolean } = {},
): SessionGuard {
  const allowed = new Set([new URL(config.BETTER_AUTH_URL).origin, ...config.TRUSTED_ORIGINS]);
  const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

  return async (req, reply) => {
    const origin = req.headers.origin;
    if (!SAFE.has(req.method) && origin && !allowed.has(origin)) {
      return reply.code(403).send({ error: 'Origine non autorisée.', code: 'forbidden_origin' });
    }
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      return reply.code(401).send({ error: 'Authentification requise.', code: 'unauthenticated' });
    }
    if (opts.staffOnly && !isStaffRole((session.user as { role?: unknown }).role)) {
      return reply
        .code(403)
        .send({ error: 'Accès réservé à l’équipe d’administration.', code: 'forbidden_role' });
    }
  };
}
