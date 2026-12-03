import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DISCIPLINES, SLOTS } from '@accmaps/shared';
import type { SessionGuard } from '../../auth/http.js';
import type { GroupRideService } from '../application/group-ride-service.js';
import {
  InvalidGroupRideError,
  GroupRideRouteNotFoundError,
  GroupRideSlotEmptyError,
  BeyondPlanningHorizonError,
  PastGroupRideError,
  RouteDisciplineMismatchError,
} from '../domain/errors.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.');
const rangeSchema = z.object({ discipline: z.enum(DISCIPLINES), from: isoDate, to: isoDate });
const slotParams = z.object({
  discipline: z.enum(DISCIPLINES),
  date: isoDate,
  slot: z.enum(SLOTS),
});
const bodySchema = z.object({ routeId: z.number().int().positive() });
const autofillSchema = z.object({ discipline: z.enum(DISCIPLINES), from: isoDate, to: isoDate });
const clearSchema = autofillSchema;
const duplicateSchema = z.object({
  discipline: z.enum(DISCIPLINES),
  from: isoDate,
  to: isoDate,
  targetFrom: isoDate,
  onConflict: z.enum(['skip', 'replace']).optional(),
});

/**
 * Endpoints of the season planning (admin area). Business errors become response codes; messages are
 * user-facing, hence French. Every endpoint requires a signed-in mapper (session guard).
 */
export async function groupRideEndpoints(
  app: FastifyInstance,
  opts: { service: GroupRideService; guard: SessionGuard },
) {
  const { service, guard } = opts;
  app.addHook('onRequest', guard);

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof InvalidGroupRideError) return reply.code(400).send({ error: err.message });
    if (err instanceof GroupRideRouteNotFoundError || err instanceof GroupRideSlotEmptyError) {
      return reply.code(404).send({ error: err.message });
    }
    if (err instanceof BeyondPlanningHorizonError) {
      return reply.code(409).send({ error: err.message, code: 'beyond_planning_horizon' });
    }
    if (err instanceof PastGroupRideError) {
      return reply.code(409).send({ error: err.message, code: 'past_group_ride' });
    }
    if (err instanceof RouteDisciplineMismatchError) {
      return reply.code(422).send({ error: err.message, code: 'discipline_mismatch' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne.' });
  });

  /** Group rides of a discipline's calendar between `from` and `to` (inclusive). */
  app.get('/api/admin/group-rides', async (req) => {
    const q = rangeSchema.safeParse(req.query);
    if (!q.success) throw new InvalidGroupRideError('Pratique ou période invalide.');
    return { groupRides: service.list(q.data.discipline, q.data.from, q.data.to) };
  });

  /** Last scheduled date of each route, to suggest the least recently ridden. */
  app.get('/api/admin/group-rides/route-usage', async () => ({ usage: service.routeUsage() }));

  /** Routes available and empty slots per slot type, to preview an autofill. */
  app.get('/api/admin/group-rides/autofill-preview', async (req) => {
    const q = rangeSchema.safeParse(req.query);
    if (!q.success) throw new InvalidGroupRideError('Pratique ou période invalide.');
    return service.autofillPreview(q.data.discipline, q.data.from, q.data.to);
  });

  /** Fills the empty slots of a period with the least recently scheduled routes that suit them. */
  app.post('/api/admin/group-rides/autofill', async (req) => {
    const body = autofillSchema.safeParse(req.body);
    if (!body.success) throw new InvalidGroupRideError('Demande de remplissage invalide.');
    return service.autofill(body.data.discipline, body.data.from, body.data.to);
  });

  /** Empties the group rides of a period (today onwards; past ones are read-only and kept). */
  app.post('/api/admin/group-rides/clear', async (req) => {
    const body = clearSchema.safeParse(req.body);
    if (!body.success) throw new InvalidGroupRideError('Demande de vidage invalide.');
    return service.clearPeriod(body.data.discipline, body.data.from, body.data.to);
  });

  /** Copies a date range of a calendar to another (a season to the next one, or date to date). */
  app.post('/api/admin/group-rides/duplicate', async (req) => {
    const body = duplicateSchema.safeParse(req.body);
    if (!body.success) throw new InvalidGroupRideError('Demande de copie invalide.');
    return service.duplicate(body.data);
  });

  /** Puts a route in a slot of the group ride of `date` (replaces the one there). */
  app.put('/api/admin/group-rides/:discipline/:date/slots/:slot', async (req) => {
    const p = slotParams.safeParse(req.params);
    const body = bodySchema.safeParse(req.body);
    if (!p.success) throw new InvalidGroupRideError('Pratique, date ou créneau invalide.');
    if (!body.success) throw new InvalidGroupRideError('Parcours manquant.');
    return service.setRoute(p.data.discipline, p.data.date, p.data.slot, body.data.routeId);
  });

  /** Takes the route off a slot. */
  app.delete('/api/admin/group-rides/:discipline/:date/slots/:slot', async (req, reply) => {
    const p = slotParams.safeParse(req.params);
    if (!p.success) throw new InvalidGroupRideError('Pratique, date ou créneau invalide.');
    service.clearSlot(p.data.discipline, p.data.date, p.data.slot);
    return reply.code(204).send();
  });
}
