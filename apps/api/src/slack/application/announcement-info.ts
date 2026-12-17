import type { Discipline, IsoDate, PublicGroupRide } from '@accmaps/shared';
import { GROUP_RIDE_DAY_WEEKDAY, GROUP_RIDE_DAYS } from '@accmaps/shared';
import type { SlackDeliveryLog, SlackSettingsRepository } from './ports.js';
import { sendMoment } from '../domain/schedule.js';

/**
 * What members see of a ride's Slack announcement (channel and moment), read from the settings and the
 * delivery log. Nothing is posted here.
 */
export function createAnnouncementInfo(deps: {
  settings: SlackSettingsRepository;
  deliveries: SlackDeliveryLog;
}) {
  return (discipline: Discipline, date: IsoDate): PublicGroupRide['announcement'] => {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const day = GROUP_RIDE_DAYS.find((d) => GROUP_RIDE_DAY_WEEKDAY[d] === weekday);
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
