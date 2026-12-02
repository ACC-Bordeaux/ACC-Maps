import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { authClient } from '../../lib/auth-client.js';

/** Tout /admin exige une session ; sinon, connexion puis retour sur la page demandée. */
export const load = async ({ url }) => {
  const { data } = await authClient.getSession();
  if (!data) {
    redirect(307, `${resolve('/login')}?redirect=${encodeURIComponent(url.pathname)}`);
  }
  return { user: data.user };
};
