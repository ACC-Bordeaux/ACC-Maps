import { WebAPIPlatformError, WebClient } from '@slack/web-api';
import type { SlackChannel } from '@accmaps/shared';
import type { SlackAttachment, SlackGateway } from '../application/ports.js';
import {
  SlackApiError,
  SlackMissingScopeError,
  SlackChannelNotFoundError,
  SlackNotInChannelError,
} from '../domain/errors.js';

/** The workspace's channel list changes rarely and is slow to fetch: keep it a minute. */
const CHANNELS_TTL_MS = 60_000;

/**
 * Slack Web API through the official SDK. Needs the bot scopes `channels:read` and `chat:write`, plus
 * `groups:read` to see private channels (those the app was invited to). Without `groups:read`, only the
 * public channels are offered.
 */
export class SlackWebGateway implements SlackGateway {
  private readonly client: WebClient;
  private cache?: { at: number; channels: SlackChannel[] };

  constructor(token: string, client?: WebClient) {
    // Few retries: an admin is waiting on the other end of an HTTP request
    this.client = client ?? new WebClient(token, { retryConfig: { retries: 1 }, timeout: 15_000 });
  }

  async workspace() {
    const res = await this.call(() => this.client.auth.test());
    return { name: res.team ?? '', url: (res.url ?? '').replace(/\/$/, '') };
  }

  async listChannels(): Promise<SlackChannel[]> {
    if (this.cache && Date.now() - this.cache.at < CHANNELS_TTL_MS) return this.cache.channels;
    let channels: SlackChannel[];
    try {
      channels = await this.fetchChannels('public_channel,private_channel');
    } catch (err) {
      if (!(err instanceof SlackMissingScopeError)) throw err;
      channels = await this.fetchChannels('public_channel'); // no `groups:read`: public only
    }
    channels.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    this.cache = { at: Date.now(), channels };
    return channels;
  }

  private async fetchChannels(types: string): Promise<SlackChannel[]> {
    const channels: SlackChannel[] = [];
    let cursor: string | undefined;
    do {
      const res = await this.call(() =>
        this.client.conversations.list({ types, exclude_archived: true, limit: 200, cursor }),
      );
      for (const c of res.channels ?? []) {
        if (c.id && c.name) {
          channels.push({
            id: c.id,
            name: c.name,
            isMember: !!c.is_member,
            isPrivate: !!c.is_private,
          });
        }
      }
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
    return channels;
  }

  async getChannel(id: string): Promise<SlackChannel | undefined> {
    try {
      const res = await this.call(() => this.client.conversations.info({ channel: id }));
      const c = res.channel;
      // Channels only: refuse direct messages and group DMs
      if (!c?.id || !c.name || c.is_archived || !(c.is_channel || c.is_group)) return undefined;
      return { id: c.id, name: c.name, isMember: !!c.is_member, isPrivate: !!c.is_private };
    } catch (err) {
      if (err instanceof SlackChannelNotFoundError) return undefined;
      throw err;
    }
  }

  async postMessage(channelId: string, text: string, attachments: SlackAttachment[] = []) {
    if (attachments.length === 0) {
      const res = await this.call(() =>
        this.client.chat.postMessage({ channel: channelId, text, unfurl_links: false }),
      );
      return { ts: res.ts };
    }
    // The text becomes the comment of the files: one message carrying all the GPX files
    const res = await this.call(() =>
      this.client.filesUploadV2({
        channel_id: channelId,
        initial_comment: text,
        file_uploads: attachments.map((a) => ({ file: a.content, filename: a.filename })),
      }),
    );
    return { ts: shareTimestamp(res, channelId) };
  }

  /** Runs an SDK call and turns its failures into domain errors. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      const { code, needed } = platformError(err);
      if (code === 'not_in_channel') throw new SlackNotInChannelError();
      if (code === 'channel_not_found' || code === 'is_archived') {
        throw new SlackChannelNotFoundError();
      }
      if (code === 'missing_scope') throw new SlackMissingScopeError(needed);
      throw new SlackApiError(code ?? (err instanceof Error ? err.message : 'unknown'));
    }
  }
}

const KNOWN_CODES = /not_in_channel|channel_not_found|is_archived|missing_scope/;

/**
 * Slack's error code of a failure. `filesUploadV2` wraps the platform error in its own error, so the
 * cause and the message are searched too.
 */
function platformError(err: unknown): { code?: string; needed?: string } {
  const direct = err instanceof WebAPIPlatformError ? err : (err as { cause?: unknown })?.cause;
  if (direct instanceof WebAPIPlatformError) {
    const needed = (direct.data as { needed?: string }).needed;
    return { code: direct.data.error, needed };
  }
  const code = KNOWN_CODES.exec(err instanceof Error ? err.message : '')?.[0];
  return { code };
}

type Shares = Record<string, Record<string, { ts?: string }[]>>;

/** Timestamp of the message that shares the uploaded files in `channelId`, when Slack gives it. */
function shareTimestamp(res: unknown, channelId: string): string | undefined {
  const files = (res as { files?: { files?: { shares?: Shares }[] }[] }).files;
  const shares = files?.[0]?.files?.[0]?.shares;
  return (shares?.public?.[channelId] ?? shares?.private?.[channelId])?.[0]?.ts;
}
