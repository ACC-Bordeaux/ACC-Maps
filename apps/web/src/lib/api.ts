import type {
  ApiError,
  GpxAnalysis,
  Parcours,
  ParcoursMeta,
  ParcoursSummary,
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

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiRequestError('Serveur injoignable. Vérifiez la connexion et réessayez.', 0, null);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body as ApiError | null;
    throw new ApiRequestError(err?.error ?? `Erreur ${res.status}`, res.status, err);
  }
  return body as T;
}

export const listParcours = () =>
  request<{ parcours: ParcoursSummary[] }>('/api/admin/parcours').then((r) => r.parcours);

export function analyseGpx(file: File): Promise<GpxAnalysis> {
  const form = new FormData();
  form.append('file', file);
  return request('/api/admin/parcours/analyse', { method: 'POST', body: form });
}

export function createParcours(file: File, meta: ParcoursMeta): Promise<Parcours> {
  const form = new FormData();
  form.append('meta', JSON.stringify(meta)); // avant le fichier : lu en premier côté API
  form.append('file', file);
  return request('/api/admin/parcours', { method: 'POST', body: form });
}
