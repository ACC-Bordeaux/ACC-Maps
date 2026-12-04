import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DISCIPLINES, GROUP_RIDE_DAYS } from '@accmaps/shared';
import type { SessionGuard } from '../../auth/http.js';
import type { SlackService } from '../application/slack-service.js';
import {
  IncompleteTemplateError,
  InvalidSlackSettingsError,
  SlackApiError,
  SlackChannelNotFoundError,
  SlackMissingScopeError,
  SlackNotConfiguredError,
  SlackNotInChannelError,
  SlackPublicChannelForbiddenError,
} from '../domain/errors.js';

const target = z.object({ discipline: z.enum(DISCIPLINES), day: z.enum(GROUP_RIDE_DAYS) });
const template = z.string().min(1);
const saveSchema = z.object({
  channelId: z.string().min(1),
  sendOffsetDays: z.number(),
  sendTime: z.string(),
  template,
});
const previewSchema = target.extend({
  template,
  sendOffsetDays: z.number(),
  sendTime: z.string(),
});
const testSchema = target.extend({ channel: z.string().trim().min(1), template });
const channelsQuery = z.object({ q: z.string().max(80).optional() });

/**
 * Endpoints of the Slack integration (admin area): channel search, announcement settings, preview and
 * test message. The automatic sending itself is a cron job (see `server.ts`), not an endpoint. Every
 * endpoint requires a signed-in user (session guard). Messages are user-facing, hence French.
 */
export async function slackEndpoints(
  app: FastifyInstance,
  opts: { service: SlackService; guard: SessionGuard },
) {
  const { service, guard } = opts;
  app.addHook('onRequest', guard);

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof InvalidSlackSettingsError)
      return reply.code(400).send({ error: err.message });
    if (err instanceof IncompleteTemplateError) {
      return reply
        .code(422)
        .send({ error: err.message, code: 'incomplete_template', missing: err.missing });
    }
    if (err instanceof SlackNotConfiguredError) {
      return reply.code(503).send({ error: err.message, code: 'slack_not_configured' });
    }
    if (err instanceof SlackChannelNotFoundError) {
      return reply.code(404).send({ error: err.message, code: 'channel_not_found' });
    }
    if (err instanceof SlackNotInChannelError) {
      return reply.code(409).send({ error: err.message, code: 'not_in_channel' });
    }
    if (err instanceof SlackPublicChannelForbiddenError) {
      return reply.code(403).send({ error: err.message, code: 'public_channel_forbidden' });
    }
    if (err instanceof SlackMissingScopeError) {
      return reply.code(502).send({ error: err.message, code: 'missing_scope' });
    }
    if (err instanceof SlackApiError) {
      req.log.error({ reason: err.reason }, 'Slack API call failed');
      return reply.code(502).send({ error: err.message, code: 'slack_error' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne.' });
  });

  /** Whether the server can talk to Slack, and to which workspace. */
  app.get('/api/admin/slack/status', async () => service.status());

  /** Public channels of the workspace, optionally filtered by name (`?q=`). */
  app.get('/api/admin/slack/channels', async (req) => {
    const q = channelsQuery.safeParse(req.query);
    if (!q.success) throw new InvalidSlackSettingsError('Recherche invalide.');
    return { channels: await service.channels(q.data.q) };
  });

  /** The settings of every discipline and day (defaults where nothing was saved). */
  app.get('/api/admin/slack/settings', async () => ({ settings: service.listSettings() }));

  app.put('/api/admin/slack/settings/:discipline/:day', async (req) => {
    const p = target.safeParse(req.params);
    const body = saveSchema.safeParse(req.body);
    if (!p.success) throw new InvalidSlackSettingsError('Pratique ou jour invalide.');
    if (!body.success) throw new InvalidSlackSettingsError('Réglages invalides.');
    return service.saveSettings(p.data.discipline, p.data.day, body.data);
  });

  /** Stops the announcements of a discipline and day (back to the defaults, no channel). */
  app.delete('/api/admin/slack/settings/:discipline/:day', async (req, reply) => {
    const p = target.safeParse(req.params);
    if (!p.success) throw new InvalidSlackSettingsError('Pratique ou jour invalide.');
    service.clearSettings(p.data.discipline, p.data.day);
    return reply.code(204).send();
  });

  /** The message as it would be sent for the next scheduled group ride (nothing is sent). */
  app.post('/api/admin/slack/preview', async (req) => {
    const body = previewSchema.safeParse(req.body);
    if (!body.success) throw new InvalidSlackSettingsError("Demande d'aperçu invalide.");
    return service.preview(body.data);
  });

  /** Sends the preview to a channel chosen for the test, not to the configured one. */
  app.post('/api/admin/slack/test', async (req) => {
    const body = testSchema.safeParse(req.body);
    if (!body.success) throw new InvalidSlackSettingsError('Demande de test invalide.');
    return service.sendTest(body.data);
  });
}
