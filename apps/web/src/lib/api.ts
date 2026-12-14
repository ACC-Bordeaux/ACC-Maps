import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import type {
  ApiError,
  AutofillGroupRidesBody,
  AutofillGroupRidesResult,
  AutofillPreview,
  ClearGroupRidesBody,
  ClearGroupRidesResult,
  Discipline,
  GpxAnalysis,
  IsoDate,
  GroupRide,
  GroupRideList,
  Route,
  RouteDetail,
  RouteMeta,
  RouteSummary,
  RouteUsage,
  GroupRideDay,
  SaveSlackSettingsBody,
  SetGroupRideRouteBody,
  SlackChannel,
  SlackPreview,
  SlackPreviewBody,
  SlackSettings,
  SlackStatus,
  SlackTestBody,
  SlackTestResult,
  Slot,
} from '@accmaps/shared';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(message);
  }
}

/** Where to send a signed-out visitor: the admin sign-in by default, the member one for member pages. */
function toAdminSignIn() {
  const back = encodeURIComponent(location.pathname);
  // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query parameter
  void goto(`${resolve('/login')}?redirect=${back}`);
}

export async function request<T>(
  url: string,
  init?: RequestInit,
  onUnauthorized: () => void = toAdminSignIn,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiRequestError('Serveur injoignable. Vérifiez la connexion et réessayez.', 0, null);
  }
  const body: unknown = await res.json().catch(() => null);
  // Session expired: back to the sign-in page, then to the current page
  if (res.status === 401) onUnauthorized();
  if (!res.ok) {
    const err = body as ApiError | null;
    throw new ApiRequestError(err?.error ?? `Erreur ${res.status}`, res.status, err);
  }
  return body as T;
}

export const listRoutes = () =>
  request<{ routes: RouteSummary[] }>('/api/admin/routes').then((r) => r.routes);

export function analyseGpx(file: File): Promise<GpxAnalysis> {
  const form = new FormData();
  form.append('file', file);
  return request('/api/admin/routes/analyse', { method: 'POST', body: form });
}

export const getRoute = (id: number) => request<RouteDetail>(`/api/admin/routes/${id}`);

/** Puts back the GPX file of a route whose file went missing (it must be the file that was imported). */
export function restoreRouteGpx(id: number, file: File): Promise<null> {
  const form = new FormData();
  form.append('file', file);
  return request(`/api/admin/routes/${id}/gpx`, { method: 'PUT', body: form });
}

/** Edits name, discipline and slots; the track cannot be changed. */
export const updateRoute = (id: number, meta: RouteMeta) =>
  request<Route>(`/api/admin/routes/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(meta),
  });

export const deleteRoute = (id: number) =>
  request<null>(`/api/admin/routes/${id}`, { method: 'DELETE' });

/** URL that downloads the original GPX file (the session cookie authenticates the navigation). */
export const gpxDownloadUrl = (id: number) => `/api/admin/routes/${id}/gpx`;

export function createRoute(file: File, meta: RouteMeta): Promise<Route> {
  const form = new FormData();
  form.append('meta', JSON.stringify(meta)); // before the file: read first on the API side
  form.append('file', file);
  return request('/api/admin/routes', { method: 'POST', body: form });
}

export const listGroupRides = (discipline: Discipline, from: IsoDate, to: IsoDate) =>
  request<GroupRideList>(
    `/api/admin/group-rides?discipline=${discipline}&from=${from}&to=${to}`,
  ).then((r) => r.groupRides);

export const getRouteUsage = () =>
  request<{ usage: RouteUsage[] }>('/api/admin/group-rides/route-usage').then((r) => r.usage);

/** Puts a route in a slot of the group ride of `date` (replaces the one already there). */
export const setGroupRideRoute = (
  discipline: Discipline,
  date: IsoDate,
  slot: Slot,
  routeId: number,
) =>
  request<GroupRide>(`/api/admin/group-rides/${discipline}/${date}/slots/${slot}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ routeId } satisfies SetGroupRideRouteBody),
  });

export const clearGroupRideSlot = (discipline: Discipline, date: IsoDate, slot: Slot) =>
  request<null>(`/api/admin/group-rides/${discipline}/${date}/slots/${slot}`, { method: 'DELETE' });

/** Fills the empty slots of a period with the least recently scheduled suitable routes. */
export const autofillGroupRides = (discipline: Discipline, from: IsoDate, to: IsoDate) =>
  request<AutofillGroupRidesResult>('/api/admin/group-rides/autofill', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ discipline, from, to } satisfies AutofillGroupRidesBody),
  });

/** Empties a period of a calendar (today onwards; past group rides are kept). */
export const clearGroupRides = (discipline: Discipline, from: IsoDate, to: IsoDate) =>
  request<ClearGroupRidesResult>('/api/admin/group-rides/clear', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ discipline, from, to } satisfies ClearGroupRidesBody),
  });

/** Routes available and empty slots per slot type for an autofill of the period. */
export const getAutofillPreview = (discipline: Discipline, from: IsoDate, to: IsoDate) =>
  request<AutofillPreview>(
    `/api/admin/group-rides/autofill-preview?discipline=${discipline}&from=${from}&to=${to}`,
  );

const json = { 'content-type': 'application/json' };

/** Whether the server can talk to Slack, and to which workspace. */
export const getSlackStatus = () => request<SlackStatus>('/api/admin/slack/status');

/** Public channels of the Slack workspace. */
export const listSlackChannels = () =>
  request<{ channels: SlackChannel[] }>('/api/admin/slack/channels').then((r) => r.channels);

/** Settings of every discipline and day (defaults where nothing was saved). */
export const listSlackSettings = () =>
  request<{ settings: SlackSettings[] }>('/api/admin/slack/settings').then((r) => r.settings);

export const saveSlackSettings = (
  discipline: Discipline,
  day: GroupRideDay,
  body: SaveSlackSettingsBody,
) =>
  request<SlackSettings>(`/api/admin/slack/settings/${discipline}/${day}`, {
    method: 'PUT',
    headers: json,
    body: JSON.stringify(body),
  });

/** Stops the announcements of a discipline and day. */
export const clearSlackSettings = (discipline: Discipline, day: GroupRideDay) =>
  request<null>(`/api/admin/slack/settings/${discipline}/${day}`, { method: 'DELETE' });

export const previewSlackMessage = (body: SlackPreviewBody) =>
  request<SlackPreview>('/api/admin/slack/preview', {
    method: 'POST',
    headers: json,
    body: JSON.stringify(body),
  });

export const sendSlackTest = (body: SlackTestBody) =>
  request<SlackTestResult>('/api/admin/slack/test', {
    method: 'POST',
    headers: json,
    body: JSON.stringify(body),
  });
