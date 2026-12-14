import type { Db } from '../db.js';

/**
 * Who belongs to the private Slack channel of the mappers (the admin team). The Slack side lives in
 * `slack/infrastructure/`; auth only needs this question answered.
 */
export interface MapperDirectory {
  /** Throws when Slack cannot be asked (channel not found, missing scope, network…). */
  isMapper(slackUserId: string): Promise<boolean>;
}

interface Logger {
  warn(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
}

/** A Slack user id (`U…`, or `W…` for Enterprise Grid) */
const SLACK_USER_ID = /^[UW][A-Z0-9]+$/;

/**
 * Slack decides who is an admin: a member of the mappers channel gets the `mapper` role, someone who
 * is no longer in it is back to `member`. Runs at every sign-in (before the session exists), so a removal
 * takes effect at the next sign-in, not before.
 *
 * Deliberately narrow, so that Slack can neither lock out nor promote the wrong account:
 * - only accounts that signed in with Slack are looked at (an email + password sign-in changes nothing);
 * - `superadmin` is never touched;
 * - a `mapper` is demoted only when it has no password: accounts created by hand (`user:create`) keep
 *   their role whatever the channel says, they are not managed by Slack;
 * - if Slack cannot answer, the role is left as it is (and a warning logged): an outage neither promotes
 *   nor demotes anyone.
 */
export async function syncMapperRole(
  authDb: Db,
  userId: string,
  directory: MapperDirectory,
  log: Logger,
): Promise<'promoted' | 'demoted' | 'unchanged'> {
  const accounts = authDb
    .prepare('select "providerId", "accountId" from "account" where "userId" = ?')
    .all(userId) as { providerId: string; accountId: string }[];
  const slack = accounts.find((a) => a.providerId === 'slack');
  if (!slack) return 'unchanged';
  const role = (
    authDb.prepare('select "role" from "user" where "id" = ?').get(userId) as
      { role: string } | undefined
  )?.role;
  if (role !== 'member' && role !== 'mapper') return 'unchanged'; // superadmin, or unknown

  if (!SLACK_USER_ID.test(slack.accountId)) {
    log.warn(
      { userId },
      'mappers channel: the Slack account id is not a Slack user id, role unchanged',
    );
    return 'unchanged';
  }
  let inChannel: boolean;
  try {
    inChannel = await directory.isMapper(slack.accountId);
  } catch (err) {
    log.warn({ err: String(err), userId }, 'mappers channel: cannot ask Slack, role unchanged');
    return 'unchanged';
  }

  const set = (next: 'mapper' | 'member') =>
    authDb.prepare('update "user" set "role" = ? where "id" = ?').run(next, userId);
  if (inChannel && role === 'member') {
    set('mapper');
    log.info({ userId }, 'mappers channel: member promoted to mapper');
    return 'promoted';
  }
  const hasPassword = accounts.some((a) => a.providerId === 'credential');
  if (!inChannel && role === 'mapper' && !hasPassword) {
    set('member');
    log.info({ userId }, 'mappers channel: left the channel, back to member');
    return 'demoted';
  }
  return 'unchanged';
}
