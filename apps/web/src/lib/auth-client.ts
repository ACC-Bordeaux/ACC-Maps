import { createAuthClient } from 'better-auth/svelte';

/** Better Auth client: same origin as the app, /api/auth/* endpoints. */
export const authClient = createAuthClient();

/** Return path after sign-in: admin area only (no open redirect). */
export function safeRedirect(target: string | null): string {
  return target && /^\/admin(\/|$)/.test(target) ? target : '/admin';
}

/**
 * Return path after a member sign-in: the member area only (library, rides), query string included, so
 * that the link of a ride posted on Slack brings the member back to it. Anything else falls back to the programme.
 */
export function safeMemberNext(target: string | null): string {
  return target && /^\/(parcours|sorties)(\/[\w./-]*)?(\?[\w=&%,.-]*)?$/.test(target)
    ? target
    : '/sorties';
}

/** Initials for the avatar: first letters of the first two words of the name. */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
