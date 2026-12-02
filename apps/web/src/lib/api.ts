import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import type { ApiError, GpxAnalysis, Route, RouteMeta, RouteSummary } from '@accmaps/shared';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiRequestError('Serveur injoignable. Vérifiez la connexion et réessayez.', 0, null);
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.status === 401) {
    // Session expired: back to the sign-in page, then to the current page
    const back = encodeURIComponent(location.pathname);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query parameter
    void goto(`${resolve('/login')}?redirect=${back}`);
  }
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

export function createRoute(file: File, meta: RouteMeta): Promise<Route> {
  const form = new FormData();
  form.append('meta', JSON.stringify(meta)); // before the file: read first on the API side
  form.append('file', file);
  return request('/api/admin/routes', { method: 'POST', body: form });
}
