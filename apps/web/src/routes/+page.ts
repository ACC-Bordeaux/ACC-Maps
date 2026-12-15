import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** The app opens on the member programme (which sends a signed-out visitor to the sign-in page). */
export const load = () => redirect(307, resolve('/sorties'));
