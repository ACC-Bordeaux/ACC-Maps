import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { isStaffRole } from '@accmaps/shared';
import { authClient } from '../../lib/auth-client.js';

/** Everything under /admin requires a session; otherwise sign in, then return to the requested page. */
export const load = async ({ url }) => {
  const { data } = await authClient.getSession();
  if (!data) {
    redirect(307, `${resolve('/login')}?redirect=${encodeURIComponent(url.pathname)}`);
  }
  // A member signed in with Slack has no business here: back to the library
  if (!isStaffRole((data.user as { role?: unknown }).role)) redirect(307, resolve('/parcours'));
  return { user: data.user };
};
