import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { authClient } from '../../lib/auth-client.js';

/** Everything under /admin requires a session; otherwise sign in, then return to the requested page. */
export const load = async ({ url }) => {
  const { data } = await authClient.getSession();
  if (!data) {
    redirect(307, `${resolve('/login')}?redirect=${encodeURIComponent(url.pathname)}`);
  }
  return { user: data.user };
};
