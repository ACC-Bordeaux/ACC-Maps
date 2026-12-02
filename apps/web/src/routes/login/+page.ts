import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { authClient } from '../../lib/auth-client.js';

/** Already signed in: no need for the form. */
export const load = async () => {
  const { data } = await authClient.getSession();
  if (data) redirect(307, resolve('/admin'));
};
