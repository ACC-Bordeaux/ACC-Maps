import type {
  Discipline,
  GroupRide,
  GroupRideDay,
  IsoDate,
  SlackChannel,
  SlackStatus,
} from '@accmaps/shared';

/**
 * Slack's side. Implementations throw `SlackNotInChannelError`, `SlackChannelNotFoundError` or
 * `SlackApiError` (domain errors), never the SDK's.
 */
export interface SlackGateway {
  workspace(): Promise<NonNullable<SlackStatus['workspace']>>;
  /** Public, non-archived channels of the workspace. */
  listChannels(): Promise<SlackChannel[]>;
  getChannel(id: string): Promise<SlackChannel | undefined>;
  /** Posts the message; the attachments (files) are posted with it, in the same message. */
  postMessage(
    channelId: string,
    text: string,
    attachments?: SlackAttachment[],
  ): Promise<{ ts?: string }>;
}

/** A file to attach to a message. */
export interface SlackAttachment {
  filename: string;
  content: Buffer;
}

/** A route's GPX file to attach, under the name it should have in Slack. */
export interface AttachmentRequest {
  routeId: number;
  filename: string;
}

/** The GPX files of routes, as attachments. */
export interface RouteGpxFiles {
  /** One attachment per request whose file could be read, in order; `missing` lists the other route ids. */
  forRoutes(
    requests: AttachmentRequest[],
  ): Promise<{ attachments: SlackAttachment[]; missing: number[] }>;
}

export interface StoredSlackSettings {
  discipline: Discipline;
  day: GroupRideDay;
  channelId: string;
  channelName: string;
  sendOffsetDays: number;
  sendTime: string;
  template: string;
  /** UTC ISO instant of the last save */
  updatedAt: string;
}

export interface SlackSettingsRepository {
  list(): StoredSlackSettings[];
  /**
   * Saves the settings and forgets the announcements already made for the upcoming group rides of that
   * discipline and day: a new schedule applies afresh (the rides are announced again at the new time).
   */
  save(settings: Omit<StoredSlackSettings, 'updatedAt'>, now: Date): StoredSlackSettings;
  /** False when nothing was saved for this discipline and day. */
  delete(discipline: Discipline, day: GroupRideDay): boolean;
}

/**
 * Which announcements went out under the current settings. It only stops the cron from posting the same
 * announcement every minute: saving the settings of a discipline and day wipes it for their upcoming rides.
 */
export interface SlackDeliveryLog {
  /**
   * Reserves the announcement of a ride; false when it is already reserved or sent. Reserving before
   * posting makes a crash lose a message rather than send it twice.
   */
  claim(discipline: Discipline, date: IsoDate, channelId: string, now: Date): boolean;
  markSent(discipline: Discipline, date: IsoDate, ts: string | undefined): void;
  /** Gives the reservation back after a failed post, so that the next run can retry. */
  release(discipline: Discipline, date: IsoDate): void;
  /** The announcement of a ride, if one was reserved: `sent` once Slack acknowledged it. */
  find(discipline: Discipline, date: IsoDate): { claimedAt: string; sent: boolean } | undefined;
}

/** The planning, as the Slack module reads it (the group rides repository fits). */
export interface PlannedRides {
  list(discipline: Discipline, from: IsoDate, to: IsoDate): GroupRide[];
}

/** The part of a logger the module uses (Fastify's logger fits). */
export interface Logger {
  debug(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}
