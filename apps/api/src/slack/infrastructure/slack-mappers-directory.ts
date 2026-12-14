import { WebClient } from '@slack/web-api';

/**
 * Membership of the mappers' private channel, read with the bot token. Needs the bot scope `groups:read`
 * and the app invited to the channel (Slack only lets a bot read the members of a channel it is in).
 * Only private channels are looked at: a public channel with the same name is never considered.
 */
export class SlackMappersDirectory {
  private readonly client: WebClient;
  private channelId?: string;

  constructor(
    token: string,
    private readonly channelName: string,
    client?: WebClient,
  ) {
    this.client = client ?? new WebClient(token, { retryConfig: { retries: 1 }, timeout: 15_000 });
  }

  async isMapper(slackUserId: string): Promise<boolean> {
    const channel = await this.channel();
    let cursor: string | undefined;
    do {
      const res = await this.client.conversations.members({ channel, limit: 200, cursor });
      if (res.members?.includes(slackUserId)) return true;
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
    return false;
  }

  /** The id of the channel, found once by its name (it does not change, unlike the name's case). */
  private async channel(): Promise<string> {
    if (this.channelId) return this.channelId;
    let cursor: string | undefined;
    do {
      const res = await this.client.conversations.list({
        types: 'private_channel',
        exclude_archived: true,
        limit: 200,
        cursor,
      });
      const found = res.channels?.find((c) => c.name === this.channelName && c.id);
      if (found?.id) return (this.channelId = found.id);
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
    throw new Error(
      `private channel "${this.channelName}" not found: invite the Slack app to it (scope groups:read)`,
    );
  }
}
