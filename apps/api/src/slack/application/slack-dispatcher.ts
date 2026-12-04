import type { Discipline, IsoDate } from '@accmaps/shared';
import { SLACK_MAX_SEND_OFFSET_DAYS } from '@accmaps/shared';
import { clubMoment, dateOf, addDays, sendMoment } from '../domain/schedule.js';
import {
  SlackMissingScopeError,
  SlackNotInChannelError,
  SlackPublicChannelForbiddenError,
} from '../domain/errors.js';
import type {
  Logger,
  PlannedRides,
  RouteGpxFiles,
  SlackDeliveryLog,
  SlackGateway,
  SlackSettingsRepository,
} from './ports.js';
import { messageContextFor, rideLink, attachmentsOf } from './slack-service.js';
import { renderMessage } from '../domain/message.js';

export interface SlackDispatchResult {
  sent: number;
  failed: number;
}

/** After a failed post, the same announcement is not retried for this long (no log spam every minute). */
const RETRY_AFTER_MS = 10 * 60_000;

/**
 * Sends the automatic announcements. Run every minute: for each configured discipline and day, a group
 * ride whose send moment (ride date − offset, at the chosen time, Paris time) has passed is announced
 * once, as long as it is not in the past.
 *
 * Rules that keep it quiet:
 * - a ride is announced once per saved configuration (`SlackDeliveryLog`: without it the cron would post
 *   every minute), even if its routes change afterwards; saving the settings again re-arms it;
 * - settings saved after the send moment do not trigger a late message for that ride;
 * - outside production only private channels are posted to (`privateOnly`);
 * - a failed post is retried every 10 minutes while the ride is still to come (the server being down
 *   at the send moment is thus caught up on restart, within the same limits).
 */
export function createSlackDispatcher(deps: {
  gateway: SlackGateway;
  settings: SlackSettingsRepository;
  deliveries: SlackDeliveryLog;
  rides: PlannedRides;
  files: RouteGpxFiles;
  now: () => Date;
  publicUrl: string;
  /** Outside production: a public channel is never posted to, even if it was configured earlier */
  privateOnly: boolean;
  log: Logger;
}): () => Promise<SlackDispatchResult> {
  const { gateway, settings, deliveries, rides, files, now, publicUrl, privateOnly, log } = deps;
  const retryAt = new Map<string, number>();

  return async () => {
    const instant = now();
    const nowLocal = clubMoment(instant);
    const today: IsoDate = dateOf(nowLocal);
    const result: SlackDispatchResult = { sent: 0, failed: 0 };

    for (const s of settings.list()) {
      const savedAt = clubMoment(new Date(s.updatedAt));
      const upcoming = rides
        .list(s.discipline, today, addDays(today, SLACK_MAX_SEND_OFFSET_DAYS))
        .filter((r) => r.day === s.day);
      for (const ride of upcoming) {
        const at = sendMoment(ride.date, s.sendOffsetDays, s.sendTime);
        if (at > nowLocal || at < savedAt) continue;
        const key = `${s.discipline}/${ride.date}`;
        if ((retryAt.get(key) ?? 0) > instant.getTime()) continue;
        if (!deliveries.claim(s.discipline, ride.date, s.channelId, instant)) continue;

        try {
          if (privateOnly && !(await gateway.getChannel(s.channelId))?.isPrivate) {
            throw new SlackPublicChannelForbiddenError();
          }
          const text = renderMessage(
            s.template,
            messageContextFor(ride, rideLink(publicUrl, s.discipline as Discipline, ride.date)),
          );
          const { attachments, missing } = await files.forRoutes(attachmentsOf(ride));
          if (missing.length) {
            log.warn(
              { discipline: s.discipline, date: ride.date, routeIds: missing },
              'GPX file missing: announcement sent without it',
            );
          }
          let ts: string | undefined;
          try {
            ({ ts } = await gateway.postMessage(s.channelId, text, attachments));
          } catch (err) {
            // Without the files scope, announcing the ride without its GPX beats not announcing it
            if (!(err instanceof SlackMissingScopeError) || attachments.length === 0) throw err;
            log.warn(
              { discipline: s.discipline, date: ride.date, scope: err.scope },
              'Slack scope missing: announcement sent without the GPX files',
            );
            ({ ts } = await gateway.postMessage(s.channelId, text));
          }
          deliveries.markSent(s.discipline, ride.date, ts);
          retryAt.delete(key);
          result.sent++;
          log.info(
            { discipline: s.discipline, date: ride.date, channel: s.channelName },
            'Slack announcement sent',
          );
        } catch (err) {
          deliveries.release(s.discipline, ride.date);
          retryAt.set(key, instant.getTime() + RETRY_AFTER_MS);
          result.failed++;
          const hint = err instanceof SlackNotInChannelError ? 'app not in channel' : undefined;
          log.error(
            { discipline: s.discipline, date: ride.date, channel: s.channelName, hint, err },
            'Slack announcement failed',
          );
        }
      }
    }
    log.debug({ ...result, configured: settings.list().length }, 'Slack dispatch run');
    return result;
  };
}
