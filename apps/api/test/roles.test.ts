import { afterEach, describe, expect, it } from 'vitest';
import { authed, createTestApp, login, TEST_MEMBER } from './helpers.js';

describe('roles: members versus the admin team', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  async function setup() {
    const t = await createTestApp();
    cleanups.push(t.close);
    return {
      ...t,
      member: authed(t.app, await login(t.app, TEST_MEMBER)),
      mapper: authed(t.app, await login(t.app)),
    };
  }

  it('lets a member read the member API', async () => {
    const { member } = await setup();
    expect((await member('/api/public/routes')).statusCode).toBe(200);
  });

  it.each([
    '/api/admin/routes',
    '/api/admin/group-rides?discipline=road&from=2025-01-01&to=2025-01-31',
    '/api/admin/slack/settings',
  ])('refuses a member on %s (403 forbidden_role)', async (url) => {
    const { member } = await setup();
    const res = await member(url);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('forbidden_role');
  });

  it('keeps the admin API open to the admin team, which also reads the member API', async () => {
    const { mapper } = await setup();
    expect((await mapper('/api/admin/routes')).statusCode).toBe(200);
    expect((await mapper('/api/public/routes')).statusCode).toBe(200);
  });

  it('does not let a member write to the admin API either', async () => {
    const { member } = await setup();
    const res = await member({ method: 'POST', url: '/api/admin/group-rides/clear', payload: {} });
    expect(res.statusCode).toBe(403);
  });

  it('tells the sign-in page whether Slack sign-in is available, without a session', async () => {
    const { app } = await setup();
    expect((await app.inject('/api/club')).json()).toEqual({
      slackLoginEnabled: false,
      slackDomain: null,
      websiteUrl: 'https://acc-bordeaux.fr/',
    });
    const t = await createTestApp('2025-01-01', {
      env: {
        SLACK_CLIENT_ID: 'id',
        SLACK_CLIENT_SECRET: 's',
        SLACK_TEAM_ID: 'T0CLUB',
        SLACK_WORKSPACE_DOMAIN: 'acc-bordeaux.slack.com',
      },
    });
    cleanups.push(t.close);
    expect((await t.app.inject('/api/club')).json()).toMatchObject({
      slackLoginEnabled: true,
      slackDomain: 'acc-bordeaux.slack.com',
    });
  });
});
