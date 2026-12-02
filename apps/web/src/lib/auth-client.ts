import { createAuthClient } from 'better-auth/svelte';

/** Client Better Auth : même origine que l'appli, endpoints /api/auth/*. */
export const authClient = createAuthClient();

/** Chemin de retour après connexion : uniquement dans l'espace admin (pas de redirection ouverte). */
export function safeRedirect(target: string | null): string {
  return target && /^\/admin(\/|$)/.test(target) ? target : '/admin';
}
