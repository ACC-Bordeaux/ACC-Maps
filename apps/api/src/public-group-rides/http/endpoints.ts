import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  DISCIPLINES,
  lastPlannableDate,
  type IsoDate,
  type PublicGroupRide,
  type PublicProgram,
} from '@accmaps/shared';
import type { GroupRideService } from '../../group-rides/application/group-ride-service.js';
import { InvalidGroupRideError } from '../../group-rides/domain/errors.js';
import { groupRideDayOf, isValidDate } from '../../group-rides/domain/group-ride.js';
import { toPublicSummary } from '../../routes/domain/public.js';
import type { RouteService } from '../../routes/application/route-service.js';
import type { AccessGuard } from '../../public-routes/http/endpoints.js';

const programQuerySchema = z.object({
  discipline: z.enum(DISCIPLINES).default('road'),
  from: z.string().optional(),
  to: z.string().optional(),
});

const paramsSchema = z.object({ discipline: z.enum(DISCIPLINES), date: z.string() });

/**
 * Member read-only API of the group rides: the page behind the link posted on Slack
 * (`/sorties/<discipline>/<date>`). HTTP layer only: it composes the group ride service, the route
 * service and the Slack announcement lookup.
 */
export async function publicGroupRideEndpoints(
  app: FastifyInstance,
  opts: {
    groupRides: GroupRideService;
    routes: RouteService;
    announcementOf: (
      discipline: PublicGroupRide['discipline'],
      date: string,
    ) => PublicGroupRide['announcement'];
    access: AccessGuard;
    /** Public URL of the app, for absolute GPX links. */
    baseUrl: string;
    /** Today's date in the club's time zone: the programme starts there by default. */
    today: () => IsoDate;
  },
) {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  app.addHook('onRequest', opts.access);

  /**
   * The programme: every scheduled ride day of a discipline, from today to the end of the planning
   * horizon by default. 400 `invalid_query` for a bad discipline, date or period.
   */
  app.get('/api/public/group-rides', async (req, reply) => {
    const q = programQuerySchema.safeParse(req.query);
    const today = opts.today();
    const from = q.success ? (q.data.from ?? today) : today;
    const to = q.success ? (q.data.to ?? lastPlannableDate(today)) : today;
    if (!q.success || !isValidDate(from) || !isValidDate(to) || from > to) {
      return reply.code(400).send({ error: 'Requête invalide.', code: 'invalid_query' });
    }
    let rides;
    try {
      rides = opts.groupRides.list(q.data.discipline, from, to);
    } catch (e) {
      if (e instanceof InvalidGroupRideError) {
        return reply.code(400).send({ error: 'Requête invalide.', code: 'invalid_query' });
      }
      throw e;
    }
    const body: PublicProgram = {
      discipline: q.data.discipline,
      from,
      to,
      rides: rides
        .filter((r) => r.routes.length > 0)
        .map((r) => ({
          date: r.date,
          day: r.day,
          routes: r.routes.map(({ slot, route }) => ({
            slot,
            routeId: route.id,
            name: route.name,
            distanceM: route.distanceM,
            elevationGainM: route.elevationGainM,
          })),
        })),
    };
    return body;
  });

  /** 404 `group_ride_not_found` when nothing is scheduled that day (never scheduled, or emptied since). */
  app.get('/api/public/group-rides/:discipline/:date', async (req, reply) => {
    const p = paramsSchema.safeParse(req.params);
    if (!p.success || !isValidDate(p.data.date) || !groupRideDayOf(p.data.date)) {
      return reply.code(404).send({ error: 'Sortie introuvable.', code: 'group_ride_not_found' });
    }
    const { discipline, date } = p.data;
    const ride = opts.groupRides.list(discipline, date, date)[0];
    if (!ride) {
      return reply.code(404).send({ error: 'Sortie introuvable.', code: 'group_ride_not_found' });
    }
    const routes = await Promise.all(
      ride.routes.map(async ({ slot, route }) => {
        const detail = await opts.routes.detail(route.id);
        return {
          slot,
          route: toPublicSummary(route, detail.outboundDirection),
          profile: detail.profile,
          gpxUrl: detail.gpxMissing ? null : `${baseUrl}/api/public/routes/${route.id}/gpx`,
        };
      }),
    );
    const body: PublicGroupRide = {
      discipline,
      date,
      day: ride.day,
      routes,
      announcement: opts.announcementOf(discipline, date),
    };
    return body;
  });
}
