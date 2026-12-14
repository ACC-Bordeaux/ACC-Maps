import { redirect } from '@sveltejs/kit';
import { authClient, safeMemberNext } from '../../lib/auth-client.js';
import { getClubInfo } from '../../lib/member-api.js';

/** Already signed in: straight to where the member was going. A signed-out visitor sees the page. */
export const load = async ({ url }) => {
  const next = safeMemberNext(url.searchParams.get('next'));
  const { data } = await authClient.getSession();
  if (data) redirect(307, next);
  const club = await getClubInfo().catch(() => null);
  return { club, next };
};
