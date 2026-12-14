import { describe, expect, it } from 'vitest';
import { fetchClubMember } from '../src/auth/slack-profile.js';
import { loadConfig } from '../src/config.js';

const TEAM = 'T0CLUB';
const profile = (over: Record<string, unknown> = {}) => ({
  ok: true,
  email: 'jeanne@example.org',
  email_verified: true,
  name: 'Jeanne D.',
  picture: 'https://example.org/a.png',
  'https://slack.com/team_id': TEAM,
  ...over,
});
const fakeFetch = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('Slack sign-in: club workspace only', () => {
  it('accepts a member of the club workspace', async () => {
    const m = await fetchClubMember('xoxp-token', TEAM, fakeFetch(profile()));
    expect(m).toMatchObject({ email: 'jeanne@example.org', name: 'Jeanne D.' });
  });

  it('refuses someone from another workspace', async () => {
    const other = profile({ 'https://slack.com/team_id': 'T0OTHER' });
    expect(await fetchClubMember('xoxp-token', TEAM, fakeFetch(other))).toBeNull();
  });

  it('refuses a profile without team, without email, or flagged not ok', async () => {
    expect(
      await fetchClubMember(
        't',
        TEAM,
        fakeFetch(profile({ 'https://slack.com/team_id': undefined })),
      ),
    ).toBeNull();
    expect(await fetchClubMember('t', TEAM, fakeFetch(profile({ email: undefined })))).toBeNull();
    expect(await fetchClubMember('t', TEAM, fakeFetch(profile({ ok: false })))).toBeNull();
  });

  it('refuses when Slack answers an error or garbage', async () => {
    expect(await fetchClubMember('t', TEAM, fakeFetch({}, 500))).toBeNull();
    const garbage = (async () => new Response('not json')) as unknown as typeof fetch;
    expect(await fetchClubMember('t', TEAM, garbage)).toBeNull();
  });

  it('sends the access token as a bearer token', async () => {
    let auth = '';
    const spy = (async (_url: unknown, init?: RequestInit) => {
      auth = new Headers(init?.headers).get('authorization') ?? '';
      return new Response(JSON.stringify(profile()));
    }) as unknown as typeof fetch;
    await fetchClubMember('xoxp-abc', TEAM, spy);
    expect(auth).toBe('Bearer xoxp-abc');
  });

  it('keeps name and photo in step with Slack at each sign-in', async () => {
    const { createAuth } = await import('../src/auth/auth.js');
    const { AUTH_MIGRATIONS_DIR, migrate, openDb } = await import('../src/db.js');
    const authDb = openDb(':memory:');
    migrate(authDb, AUTH_MIGRATIONS_DIR);
    const config = loadConfig({
      NODE_ENV: 'test',
      SLACK_CLIENT_ID: 'id',
      SLACK_CLIENT_SECRET: 's',
      SLACK_TEAM_ID: TEAM,
    });
    const ctx = await createAuth(config, authDb).$context;
    const slack = (ctx.options.socialProviders as Record<string, Record<string, unknown>>).slack!;
    expect(slack.overrideUserInfoOnSignIn).toBe(true);
    authDb.close();
  });

  it('hands the Slack photo to Better Auth', async () => {
    const m = await fetchClubMember('t', TEAM, fakeFetch(profile()));
    expect(m?.image).toBe('https://example.org/a.png');
    const big = profile({
      picture: undefined,
      'https://slack.com/user_image_512': 'https://e.org/b.png',
    });
    expect((await fetchClubMember('t', TEAM, fakeFetch(big)))?.image).toBe('https://e.org/b.png');
  });

  describe('configuration', () => {
    it('is off without the variables', () => {
      expect(loadConfig({}).SLACK_CLIENT_ID).toBeUndefined();
    });
    it('needs the three variables together', () => {
      expect(() => loadConfig({ SLACK_CLIENT_ID: 'id' })).toThrow('SLACK_CLIENT_SECRET');
      expect(() => loadConfig({ SLACK_CLIENT_ID: 'id', SLACK_CLIENT_SECRET: 's' })).toThrow(
        'SLACK_TEAM_ID',
      );
      expect(
        loadConfig({ SLACK_CLIENT_ID: 'id', SLACK_CLIENT_SECRET: 's', SLACK_TEAM_ID: TEAM }),
      ).toMatchObject({ SLACK_TEAM_ID: TEAM });
    });
    it('rejects a team id that is not one, without printing the secret', () => {
      const attempt = () =>
        loadConfig({
          SLACK_CLIENT_ID: 'id',
          SLACK_CLIENT_SECRET: 'top-secret',
          SLACK_TEAM_ID: 'club',
        });
      expect(attempt).toThrow('SLACK_TEAM_ID');
      expect(attempt).not.toThrow(/top-secret/);
    });
  });

  it('starts the Slack sign-in on the real app when configured', async () => {
    const { createTestApp } = await import('./helpers.js');
    const t = await createTestApp('2025-01-01', {
      env: { SLACK_CLIENT_ID: 'id', SLACK_CLIENT_SECRET: 's', SLACK_TEAM_ID: TEAM },
    });
    try {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/auth/sign-in/social',
        headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
        payload: { provider: 'slack', callbackURL: '/parcours', errorCallbackURL: '/connexion' },
      });
      expect(res.statusCode).toBe(200);
      const url = new URL(res.json().url);
      expect(url.origin + url.pathname).toBe('https://slack.com/openid/connect/authorize');
      expect(url.searchParams.get('client_id')).toBe('id');
      expect(url.searchParams.get('scope')).toContain('openid');
    } finally {
      await t.close();
    }
  });
});
