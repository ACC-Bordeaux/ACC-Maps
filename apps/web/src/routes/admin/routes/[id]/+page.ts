import { error } from '@sveltejs/kit';
import { ApiRequestError, getRoute } from '../../../../lib/api.js';

export const load = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) error(404, 'Parcours introuvable.');
  try {
    return { route: await getRoute(id) };
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 404) error(404, 'Parcours introuvable.');
    throw e;
  }
};
