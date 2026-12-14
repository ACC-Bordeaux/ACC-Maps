/** What we need from Slack's OpenID Connect `userInfo` answer. */
export interface SlackUserInfo {
  ok?: boolean;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  'https://slack.com/team_id'?: string;
  'https://slack.com/user_image_512'?: string;
}

/**
 * Reads the profile of the Slack user behind `accessToken` and refuses anyone who is not in the club's
 * workspace (`teamId`): returns null (Better Auth then reports the sign-in as failed). Slack is the
 * source of truth for membership, so this check runs on every sign-in, not only on the first one.
 */
export async function fetchClubMember(
  accessToken: string,
  teamId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ profile: SlackUserInfo; name: string; email: string; image?: string } | null> {
  const res = await fetchImpl('https://slack.com/api/openid.connect.userInfo', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const profile = (await res.json().catch(() => null)) as SlackUserInfo | null;
  if (!profile?.ok || !profile.email) return null;
  if (profile['https://slack.com/team_id'] !== teamId) return null;
  return {
    profile,
    name: profile.name || profile.email,
    email: profile.email,
    image: profile.picture || profile['https://slack.com/user_image_512'],
  };
}
