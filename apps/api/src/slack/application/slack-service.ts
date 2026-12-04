import {
  SLACK_DEFAULT_TEMPLATE,
  SLACK_MAX_SEND_OFFSET_DAYS,
  type Discipline,
  DISCIPLINES,
  GROUP_RIDE_DAYS,
  GROUP_RIDE_DAY_LABELS,
  type GroupRide,
  type GroupRideDay,
  type IsoDate,
  type SaveSlackSettingsBody,
  type SlackChannel,
  type SlackPreview,
  type SlackPreviewBody,
  type SlackSettings,
  type SlackStatus,
  type SlackTestBody,
  type SlackTestResult,
} from '@accmaps/shared';
import {
  IncompleteTemplateError,
  InvalidSlackSettingsError,
  SlackChannelNotFoundError,
  SlackPublicChannelForbiddenError,
  SlackNotConfiguredError,
} from '../domain/errors.js';
import { missingVariables, renderMessage, type MessageContext } from '../domain/message.js';
import { addDays, clubMoment, dateOf, sendMoment } from '../domain/schedule.js';
import type {
  AttachmentRequest,
  PlannedRides,
  RouteGpxFiles,
  SlackGateway,
  SlackSettingsRepository,
  StoredSlackSettings,
} from './ports.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_TEMPLATE_LENGTH = 2000;
/** How far ahead the preview looks for a scheduled group ride before falling back to an example. */
const PREVIEW_LOOKAHEAD_DAYS = 120;

/** Defaults shown until a setting is saved: the day before, in the evening (Sunday: at noon). */
const DEFAULT_TIME: Record<GroupRideDay, string> = { wed: '18:00', sat: '18:00', sun: '12:00' };

/** Made-up routes for a preview when nothing is scheduled yet. */
const EXAMPLE = {
  short: { name: 'Parcours exemple court', distanceM: 45_300, elevationGainM: 241 },
  long: { name: 'Parcours exemple long', distanceM: 99_900, elevationGainM: 1004 },
};

/** `link` of a group ride: a page of the app, built from its public URL. */
export const rideLink = (publicUrl: string, discipline: Discipline, date: IsoDate) =>
  `${publicUrl.replace(/\/$/, '')}/sorties/${discipline}/${date}`;

/** The message of a group ride: short route first-slot, long route second. */
export function messageContextFor(ride: GroupRide, link: string): MessageContext {
  const [short, long] = ['short', 'long'].map(
    (kind) => ride.routes.find((r) => r.slot.endsWith(`_${kind}`))?.route,
  );
  return { date: ride.date, short, long, link };
}

/** Month abbreviations of the file names: ASCII only (no accent), safe on a Garmin device. */
const FILE_MONTHS = [
  'janv.',
  'fevr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'aout',
  'sept.',
  'oct.',
  'nov.',
  'dec.',
];

/**
 * The GPX files to attach to the announcement of a group ride, short route first, named like
 * `ACC Samedi 5 dec. long.gpx` (day, day of month, month, length).
 */
export function attachmentsOf(ride: GroupRide): AttachmentRequest[] {
  const [, month = '', day = ''] = ride.date.split('-');
  const when = `${GROUP_RIDE_DAY_LABELS[ride.day]} ${Number(day)} ${FILE_MONTHS[Number(month) - 1]}`;
  return ride.routes.map(({ slot, route }) => ({
    routeId: route.id,
    filename: `ACC ${when} ${slot.endsWith('_short') ? 'court' : 'long'}.gpx`,
  }));
}

export interface SlackService {
  status(): Promise<SlackStatus>;
  channels(query?: string): Promise<SlackChannel[]>;
  listSettings(): SlackSettings[];
  saveSettings(
    discipline: Discipline,
    day: GroupRideDay,
    body: SaveSlackSettingsBody,
  ): Promise<SlackSettings>;
  clearSettings(discipline: Discipline, day: GroupRideDay): void;
  preview(body: SlackPreviewBody): SlackPreview;
  sendTest(body: SlackTestBody): Promise<SlackTestResult>;
}

export function createSlackService(deps: {
  /** Undefined when the server has no bot token. */
  gateway: SlackGateway | undefined;
  settings: SlackSettingsRepository;
  rides: PlannedRides;
  files: RouteGpxFiles;
  now: () => Date;
  publicUrl: string;
  /** Outside production: public channels are hidden and refused */
  privateOnly: boolean;
}): SlackService {
  const { settings, rides, files, now, publicUrl, privateOnly } = deps;
  const gateway = () => {
    if (!deps.gateway) throw new SlackNotConfiguredError();
    return deps.gateway;
  };

  function validate(offset: number, time: string, template: string) {
    if (!Number.isInteger(offset) || offset < 0 || offset > SLACK_MAX_SEND_OFFSET_DAYS) {
      throw new InvalidSlackSettingsError(
        `Le jour d'envoi doit être entre le jour J et J-${SLACK_MAX_SEND_OFFSET_DAYS}.`,
      );
    }
    if (!TIME.test(time)) throw new InvalidSlackSettingsError("Heure d'envoi invalide.");
    if (template.length > MAX_TEMPLATE_LENGTH) {
      throw new InvalidSlackSettingsError(
        `Le message est limité à ${MAX_TEMPLATE_LENGTH} caractères.`,
      );
    }
  }

  function assertComplete(template: string) {
    const missing = missingVariables(template);
    if (missing.length) throw new IncompleteTemplateError(missing);
  }

  function toSettings(
    discipline: Discipline,
    day: GroupRideDay,
    stored?: StoredSlackSettings,
  ): SlackSettings {
    return {
      discipline,
      day,
      channel: stored ? { id: stored.channelId, name: stored.channelName } : null,
      sendOffsetDays: stored?.sendOffsetDays ?? 1,
      sendTime: stored?.sendTime ?? DEFAULT_TIME[day],
      template: stored?.template ?? SLACK_DEFAULT_TEMPLATE,
      updatedAt: stored?.updatedAt ?? null,
    };
  }

  /** The next scheduled group ride of this discipline and day, or a made-up one. */
  function sampleRide(discipline: Discipline, day: GroupRideDay) {
    const today = dateOf(clubMoment(now()));
    const next = rides
      .list(discipline, today, addDays(today, PREVIEW_LOOKAHEAD_DAYS))
      .find((r) => r.day === day);
    if (next) {
      return {
        ctx: messageContextFor(next, rideLink(publicUrl, discipline, next.date)),
        example: false,
        ride: next,
      };
    }
    // Next date that falls on that day of the week
    const weekday = { wed: 3, sat: 6, sun: 0 }[day];
    let date = today;
    while (new Date(`${date}T00:00:00Z`).getUTCDay() !== weekday) date = addDays(date, 1);
    return {
      ctx: { date, ...EXAMPLE, link: rideLink(publicUrl, discipline, date) },
      example: true,
      ride: undefined,
    };
  }

  function render(body: Pick<SlackPreviewBody, 'discipline' | 'day' | 'template'>) {
    const { ctx, example, ride } = sampleRide(body.discipline, body.day);
    return { text: renderMessage(body.template, ctx), rideDate: ctx.date, example, ride };
  }

  return {
    async status() {
      if (!deps.gateway)
        return { configured: false, workspace: null, privateChannelsOnly: privateOnly };
      return {
        configured: true,
        workspace: await deps.gateway.workspace(),
        privateChannelsOnly: privateOnly,
      };
    },

    async channels(query) {
      const q = query?.trim().replace(/^#/, '').toLowerCase();
      const all = (await gateway().listChannels()).filter((c) => !privateOnly || c.isPrivate);
      return q ? all.filter((c) => c.name.toLowerCase().includes(q)) : all;
    },

    listSettings() {
      const stored = new Map(settings.list().map((s) => [`${s.discipline}/${s.day}`, s]));
      return DISCIPLINES.flatMap((discipline) =>
        GROUP_RIDE_DAYS.map((day) =>
          toSettings(discipline, day, stored.get(`${discipline}/${day}`)),
        ),
      );
    },

    async saveSettings(discipline, day, body) {
      validate(body.sendOffsetDays, body.sendTime, body.template);
      assertComplete(body.template);
      const channel = await gateway().getChannel(body.channelId);
      if (!channel) throw new SlackChannelNotFoundError();
      if (privateOnly && !channel.isPrivate) throw new SlackPublicChannelForbiddenError();
      const saved = settings.save(
        {
          discipline,
          day,
          channelId: channel.id,
          channelName: channel.name,
          sendOffsetDays: body.sendOffsetDays,
          sendTime: body.sendTime,
          template: body.template,
        },
        now(),
      );
      return toSettings(discipline, day, saved);
    },

    clearSettings(discipline, day) {
      settings.delete(discipline, day);
    },

    preview(body) {
      validate(body.sendOffsetDays, body.sendTime, body.template);
      const { text, rideDate, example } = render(body);
      return {
        text,
        rideDate,
        example,
        sendAt: sendMoment(rideDate, body.sendOffsetDays, body.sendTime),
      };
    },

    async sendTest(body) {
      assertComplete(body.template);
      const slack = gateway();
      const wanted = body.channel.trim().replace(/^#/, '');
      const channel = (await slack.listChannels()).find(
        (c) => c.name.toLowerCase() === wanted.toLowerCase() || c.id === wanted,
      );
      if (!channel) throw new SlackChannelNotFoundError();
      if (privateOnly && !channel.isPrivate) throw new SlackPublicChannelForbiddenError();
      const { text, ride } = render(body);
      // Like the real announcement, the GPX files of a scheduled ride are attached (nothing for the example)
      const { attachments } = ride
        ? await files.forRoutes(attachmentsOf(ride))
        : { attachments: [] };
      await slack.postMessage(channel.id, `*[Test]*\n${text}`, attachments);
      return { channel: { id: channel.id, name: channel.name } };
    },
  };
}
