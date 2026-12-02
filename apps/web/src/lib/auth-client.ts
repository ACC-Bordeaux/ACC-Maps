import { createAuthClient } from 'better-auth/svelte';

/** Better Auth client: same origin as the app, /api/auth/* endpoints. */
export const authClient = createAuthClient();

/** Return path after sign-in: admin area only (no open redirect). */
export function safeRedirect(target: string | null): string {
  return target && /^\/admin(\/|$)/.test(target) ? target : '/admin';
}
