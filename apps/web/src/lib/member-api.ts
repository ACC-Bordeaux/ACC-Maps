import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import type {
  ClubInfo,
  Discipline,
  PublicGroupRide,
  PublicProgram,
  PublicRouteDetail,
  PublicRoutePage,
  PublicRouteSummary,
  Slot,
} from '@accmaps/shared';
import { request } from './api.js';

/** A signed-out visitor of a member page: sign in, then come back to where they were (path and filters). */
function toMemberSignIn() {
  const back = encodeURIComponent(location.pathname + location.search);
  // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query parameter
  void goto(`${resolve('/connexion')}?next=${back}`);
}

const get = <T>(url: string) => request<T>(url, undefined, toMemberSignIn);

export const getClubInfo = () => request<ClubInfo>('/api/club');

/**
 * The whole library, loaded once: the library page filters and sorts it on the device (same code as the
 * API, `searchRoutes`), so the "Voir N parcours" counter answers instantly.
 */
export async function listLibrary(): Promise<PublicRouteSummary[]> {
  const pageSize = 100;
  const first = await get<PublicRoutePage>(`/api/public/routes?pageSize=${pageSize}`);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) =>
      get<PublicRoutePage>(`/api/public/routes?pageSize=${pageSize}&page=${i + 2}`),
    ),
  );
  return [first, ...rest].flatMap((p) => p.routes);
}

export const getPublicRoute = (id: number) => get<PublicRouteDetail>(`/api/public/routes/${id}`);

/** Same-origin download of the GPX (the session cookie authenticates it). */
export const publicGpxUrl = (id: number) => `/api/public/routes/${id}/gpx`;

/** Same-origin download of the GPX of a ride slot, named like the file attached on Slack. */
export const publicRideGpxUrl = (discipline: Discipline, date: string, slot: Slot) =>
  `/api/public/group-rides/${discipline}/${date}/${slot}/gpx`;

export const getPublicGroupRide = (discipline: Discipline, date: string) =>
  get<PublicGroupRide>(`/api/public/group-rides/${discipline}/${date}`);

/** The season programme: every scheduled ride day from today to the end of the planning horizon. */
export const getProgram = (discipline: Discipline) =>
  get<PublicProgram>(`/api/public/group-rides?discipline=${discipline}`);
