import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { authClient } from './auth-client.js';

/**
 * The member area (library, ride pages) needs a session, from Slack or from an admin account. A signed-out
 * visitor is sent to the sign-in page and brought back afterwards, ride links included. Used by the
 * `+layout.ts` of each member section.
 *
 * Only the path is read from `url` (reading `url.search` would rerun the guard, and its session request,
 * at every keystroke of the library search); the query string comes from `location`, which is the entry
 * URL when the guard runs for the first time.
 */
export async function requireMember(url: URL) {
  const { data } = await authClient.getSession();
  if (!data) {
    const search = typeof location === 'undefined' ? '' : location.search;
    redirect(307, `${resolve('/connexion')}?next=${encodeURIComponent(url.pathname + search)}`);
  }
  return {
    user: data.user as {
      name: string;
      email: string;
      role?: string;
      image?: string | null;
    },
  };
}
