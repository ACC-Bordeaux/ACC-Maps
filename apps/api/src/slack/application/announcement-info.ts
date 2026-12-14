import type { Discipline, IsoDate, PublicGroupRide } from '@accmaps/shared';
import type { GroupRideDay } from '@accmaps/shared';
import type { SlackDeliveryLog, SlackSettingsRepository } from './ports.js';
import { sendMoment } from '../domain/schedule.js';

/** `Date#getUTCDay()` (0 = Sunday) of the three ride days. */
const DAY_OF_WEEK: Partial<Record<number, GroupRideDay>> = { 3: 'wed', 6: 'sat', 0: 'sun' };

/**
 * What members see of a ride's Slack announcement (channel and moment), read from the settings and the
 * delivery log. Nothing is posted here.
 */
export function createAnnouncementInfo(deps: {
  settings: SlackSettingsRepository;
  deliveries: SlackDeliveryLog;
}) {
  return (discipline: Discipline, date: IsoDate): PublicGroupRide['announcement'] => {
    const day = DAY_OF_WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()];
    if (!day) return null; // not a ride day
    const s = deps.settings.list().find((x) => x.discipline === discipline && x.day === day);
    if (!s) return null;
    const delivery = deps.deliveries.find(discipline, date);
    return delivery?.sent
      ? { channelName: s.channelName, publishedAt: delivery.claimedAt, scheduledFor: null }
      : {
          channelName: s.channelName,
          publishedAt: null,
          scheduledFor: sendMoment(date, s.sendOffsetDays, s.sendTime),
        };
  };
}
