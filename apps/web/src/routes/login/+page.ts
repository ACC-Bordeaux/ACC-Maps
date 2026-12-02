import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { authClient } from '../../lib/auth-client.js';

/** Déjà connecté : inutile de passer par le formulaire. */
export const load = async () => {
  const { data } = await authClient.getSession();
  if (data) redirect(307, resolve('/admin'));
};
