import { afterEach, describe, expect, it } from 'vitest';
import { WebClient } from '@slack/web-api';
import { createAuth } from '../src/auth/auth.js';
import { syncMapperRole, type MapperDirectory } from '../src/auth/mappers.js';
import { loadConfig } from '../src/config.js';
import { AUTH_MIGRATIONS_DIR, migrate, openDb, type Db } from '../src/db.js';
import { SlackMappersDirectory } from '../src/slack/infrastructure/slack-mappers-directory.js';

const SLACK_ID = 'U0JEANNE';
const log = { warn: () => {}, info: () => {} };
const directory = (members: string[]): MapperDirectory => ({
  isMapper: async (id) => members.includes(id),
});
const broken: MapperDirectory = {
  isMapper: async () => {
    throw new Error('channel_not_found');
  },
};

describe('mappers channel: admin access follows Slack', () => {
  const dbs: Db[] = [];
  afterEach(() => dbs.splice(0).forEach((d) => d.close()));

  function setup() {
    const authDb = openDb(':memory:');
    dbs.push(authDb);
    migrate(authDb, AUTH_MIGRATIONS_DIR);
    const addUser = (
      id: string,
      role: string,
      accounts: { providerId: string; accountId: string }[],
    ) => {
      authDb
        .prepare(
          `insert into "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
           values (?, ?, ?, 1, ?, datetime('now'), datetime('now'))`,
        )
        .run(id, id, `${id}@acc.test`, role);
      for (const a of accounts) {
        authDb
          .prepare(
            `insert into "account" (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
             values (?, ?, ?, ?, datetime('now'), datetime('now'))`,
          )
          .run(`${id}-${a.providerId}`, a.accountId, a.providerId, id);
      }
    };
    const roleOf = (id: string) =>
      (authDb.prepare('select role from "user" where id = ?').get(id) as { role: string }).role;
    return { authDb, addUser, roleOf };
  }
  const slack = { providerId: 'slack', accountId: SLACK_ID };
  const password = { providerId: 'credential', accountId: 'x' };

  it('promotes a member who is in the channel', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('jeanne', 'member', [slack]);
    expect(await syncMapperRole(authDb, 'jeanne', directory([SLACK_ID]), log)).toBe('promoted');
    expect(roleOf('jeanne')).toBe('mapper');
  });

  it('keeps a member who is not in the channel', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('jeanne', 'member', [slack]);
    expect(await syncMapperRole(authDb, 'jeanne', directory(['U0AUTRE']), log)).toBe('unchanged');
    expect(roleOf('jeanne')).toBe('member');
  });

  it('demotes a Slack mapper who left the channel', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('jeanne', 'mapper', [slack]);
    expect(await syncMapperRole(authDb, 'jeanne', directory([]), log)).toBe('demoted');
    expect(roleOf('jeanne')).toBe('member');
  });

  it('never demotes an account created by hand (it has a password), nor a super admin', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('hand', 'mapper', [slack, password]);
    addUser('boss', 'superadmin', [slack, password]);
    expect(await syncMapperRole(authDb, 'hand', directory([]), log)).toBe('unchanged');
    expect(await syncMapperRole(authDb, 'boss', directory([]), log)).toBe('unchanged');
    expect(roleOf('hand')).toBe('mapper');
    expect(roleOf('boss')).toBe('superadmin');
  });

  it('can still promote a hand-made member account linked to Slack, and never promotes to superadmin', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('hand', 'member', [slack, password]);
    expect(await syncMapperRole(authDb, 'hand', directory([SLACK_ID]), log)).toBe('promoted');
    expect(roleOf('hand')).toBe('mapper');
  });

  it('ignores accounts that did not sign in with Slack', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('pwd', 'member', [password]);
    expect(await syncMapperRole(authDb, 'pwd', directory(['x']), log)).toBe('unchanged');
    expect(roleOf('pwd')).toBe('member');
  });

  it('changes nothing when Slack cannot answer, and logs it', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('up', 'member', [slack]);
    addUser('down', 'mapper', [{ providerId: 'slack', accountId: 'U0DOWN' }]);
    const warnings: string[] = [];
    const spy = { ...log, warn: (_o: object, msg: string) => warnings.push(msg) };
    expect(await syncMapperRole(authDb, 'up', broken, spy)).toBe('unchanged');
    expect(await syncMapperRole(authDb, 'down', broken, spy)).toBe('unchanged');
    expect(roleOf('up')).toBe('member');
    expect(roleOf('down')).toBe('mapper');
    expect(warnings).toHaveLength(2);
  });

  it('refuses an account id that is not a Slack user id', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('odd', 'member', [{ providerId: 'slack', accountId: 'not-a-slack-id' }]);
    expect(await syncMapperRole(authDb, 'odd', directory(['not-a-slack-id']), log)).toBe(
      'unchanged',
    );
    expect(roleOf('odd')).toBe('member');
  });

  it('runs when Better Auth creates the session, before the sign-in completes', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('jeanne', 'member', [slack]);
    const auth = createAuth(loadConfig({ NODE_ENV: 'test' }), authDb, {
      mappers: directory([SLACK_ID]),
      log,
    });
    const ctx = await auth.$context;
    await ctx.internalAdapter.createSession('jeanne');
    expect(roleOf('jeanne')).toBe('mapper');
    // someone who left is demoted at the next sign-in
    const left = createAuth(loadConfig({ NODE_ENV: 'test' }), authDb, {
      mappers: directory([]),
      log,
    });
    await (await left.$context).internalAdapter.createSession('jeanne');
    expect(roleOf('jeanne')).toBe('member');
  });

  it('does nothing without a directory (Slack not configured)', async () => {
    const { authDb, addUser, roleOf } = setup();
    addUser('jeanne', 'mapper', [slack]);
    const auth = createAuth(loadConfig({ NODE_ENV: 'test' }), authDb);
    await (await auth.$context).internalAdapter.createSession('jeanne');
    expect(roleOf('jeanne')).toBe('mapper');
  });
});

describe('SlackMappersDirectory', () => {
  /** A WebClient whose Web API answers from fixtures: pages of members and of private channels. */
  function client(opts: { channels: { id: string; name: string }[]; pages: string[][] }) {
    const calls: string[] = [];
    const web = {
      conversations: {
        list: async (args: { types: string }) => {
          calls.push(`list:${args.types}`);
          return { channels: opts.channels, response_metadata: {} };
        },
        members: async (args: { channel: string; cursor?: string }) => {
          calls.push(`members:${args.channel}:${args.cursor ?? ''}`);
          const i = Number(args.cursor ?? 0);
          return {
            members: opts.pages[i] ?? [],
            response_metadata: { next_cursor: i + 1 < opts.pages.length ? String(i + 1) : '' },
          };
        },
      },
    } as unknown as WebClient;
    return { web, calls };
  }

  it('finds the private channel by name, then reads its members across pages', async () => {
    const { web, calls } = client({
      channels: [
        { id: 'C0OTHER', name: 'general' },
        { id: 'G0MAP', name: 'mappeurs' },
      ],
      pages: [['U0A'], ['U0B', SLACK_ID]],
    });
    const dir = new SlackMappersDirectory('xoxb-test', 'mappeurs', web);
    expect(await dir.isMapper(SLACK_ID)).toBe(true);
    expect(await dir.isMapper('U0NOBODY')).toBe(false);
    expect(calls[0]).toBe('list:private_channel'); // never looks at public channels
    expect(calls.filter((c) => c.startsWith('list')).length).toBe(1); // channel id remembered
  });

  it('fails clearly when the app is not in a private channel of that name', async () => {
    const { web } = client({ channels: [{ id: 'C0', name: 'general' }], pages: [[]] });
    const dir = new SlackMappersDirectory('xoxb-test', 'mappeurs', web);
    await expect(dir.isMapper(SLACK_ID)).rejects.toThrow(/not found.*invite/);
  });
});

describe('configuration', () => {
  it('defaults to the "mappeurs" channel, accepts a # prefix, and can be turned off', () => {
    expect(loadConfig({}).SLACK_MAPPERS_CHANNEL).toBe('mappeurs');
    expect(loadConfig({ SLACK_MAPPERS_CHANNEL: '#equipe-mappeurs' }).SLACK_MAPPERS_CHANNEL).toBe(
      'equipe-mappeurs',
    );
    expect(loadConfig({ SLACK_MAPPERS_CHANNEL: 'off' }).SLACK_MAPPERS_CHANNEL).toBe('off');
    expect(() => loadConfig({ SLACK_MAPPERS_CHANNEL: 'Les Mappeurs' })).toThrow(
      'SLACK_MAPPERS_CHANNEL',
    );
  });
});
