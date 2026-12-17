import type { Discipline } from './route.js';
import { isSingleRideDay, type GroupRideDay, type IsoDate } from './group-ride.js';

/**
 * Contract for the Slack integration: where and when the group rides are announced.
 * One configuration per discipline and per day (road/gravel/mtb × mon/wed/sat/sun).
 */

/**
 * Placeholders of the message template. They are part of the text the admin edits (French, as on the
 * settings screen), so they stay French; every one of the day's variables is mandatory in a saved
 * template. Monday and Saturday have a single ride (`{parcours}`), Wednesday and Sunday a short and a long one.
 */
export const SLACK_TEMPLATE_VARIABLES = [
  '{jour}',
  '{date}',
  '{parcours_court}',
  '{parcours_long}',
  '{parcours}',
  '{lien}',
] as const;
export type SlackTemplateVariable = (typeof SLACK_TEMPLATE_VARIABLES)[number];

/** The variables a template of this day must contain (and the ones offered by the "Insérer" buttons). */
export function slackTemplateVariables(day: GroupRideDay): readonly SlackTemplateVariable[] {
  return SLACK_TEMPLATE_VARIABLES.filter((v) =>
    isSingleRideDay(day) ? v !== '{parcours_court}' && v !== '{parcours_long}' : v !== '{parcours}',
  );
}

export function slackDefaultTemplate(day: GroupRideDay): string {
  return isSingleRideDay(day)
    ? 'Sortie du {jour} {date}\nParcours : {parcours}\nDétails et fichier GPX : {lien}'
    : 'Sortie du {jour} {date}\nCourte : {parcours_court}\nLongue : {parcours_long}\nDétails et fichiers GPX : {lien}';
}

/** How many days before the ride the message goes out (0 = the day itself). */
export const SLACK_MAX_SEND_OFFSET_DAYS = 3;

export interface SlackChannel {
  /** Slack channel id (`C0123ABCD`): what is stored, since a name can change */
  id: string;
  /** Name without the `#` */
  name: string;
  /** True when the app is already in the channel (it must be invited to post) */
  isMember: boolean;
  /** Private channels only appear once the app has been invited (and needs the `groups:read` scope) */
  isPrivate: boolean;
}

export interface SlackStatus {
  /** False when the server has no bot token: every other Slack endpoint answers 503 */
  configured: boolean;
  workspace: { name: string; url: string } | null;
  /** True outside production: public channels are neither offered nor usable */
  privateChannelsOnly: boolean;
}

export interface SlackSettings {
  discipline: Discipline;
  day: GroupRideDay;
  /** Null until a channel is chosen: nothing is sent for this discipline and day */
  channel: { id: string; name: string } | null;
  sendOffsetDays: number;
  /** `HH:MM`, Europe/Paris */
  sendTime: string;
  template: string;
  /** Null while the settings are the defaults, never saved */
  updatedAt: string | null;
}

export interface SaveSlackSettingsBody {
  channelId: string;
  sendOffsetDays: number;
  sendTime: string;
  template: string;
}

/** Renders `template` with the next scheduled group ride (or an example when there is none). */
export interface SlackPreviewBody {
  discipline: Discipline;
  day: GroupRideDay;
  template: string;
  sendOffsetDays: number;
  sendTime: string;
}

export interface SlackPreview {
  text: string;
  rideDate: IsoDate;
  /** When the message would go out, `YYYY-MM-DDTHH:MM` Europe/Paris time */
  sendAt: string;
  /** True when no group ride is scheduled and the text uses made-up routes */
  example: boolean;
}

/** Sends the preview of `template` to `channel` (`#name`, name or id), not to the configured channel. */
export interface SlackTestBody {
  discipline: Discipline;
  day: GroupRideDay;
  channel: string;
  template: string;
}

export interface SlackTestResult {
  channel: { id: string; name: string };
}
