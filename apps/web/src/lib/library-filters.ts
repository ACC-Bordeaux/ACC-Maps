import {
  DISCIPLINES,
  isDirection,
  isRelief,
  isRouteSort,
  isSlot,
  type RouteFilters,
  type RouteSort,
} from '@accmaps/shared';

/** The library's default order. */
export const DEFAULT_SORT: RouteSort = 'distance_asc';

const num = (v: string | null) => {
  if (v === null || v.trim() === '') return undefined;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Desktop only: the library as a grid of cards or as a table. Lives in the URL (`?vue=liste`) too. */
export type LibraryView = 'grid' | 'list';

export const parseView = (p: Pick<URLSearchParams, 'get'>): LibraryView =>
  p.get('vue') === 'liste' ? 'list' : 'grid';

/** Filters and sort live in the URL (shareable search, back button): this reads them, ignoring anything invalid. */
export function parseFilters(p: Pick<URLSearchParams, 'get'>): RouteFilters {
  const discipline = p.get('pratique');
  const relief = p.get('relief');
  const wind = p.get('vent');
  const sort = p.get('tri');
  const slots = (p.get('pour') ?? '').split(',').filter(isSlot);
  return {
    q: p.get('q')?.trim() || undefined,
    discipline: DISCIPLINES.find((d) => d === discipline),
    relief: isRelief(relief) ? relief : undefined,
    slots: slots.length ? slots : undefined,
    distanceMinKm: num(p.get('kmmin')),
    distanceMaxKm: num(p.get('kmmax')),
    gainMinM: num(p.get('dmin')),
    gainMaxM: num(p.get('dmax')),
    wind: isDirection(wind) ? wind : undefined,
    sort: isRouteSort(sort) && sort !== 'recent' ? sort : DEFAULT_SORT,
  };
}

/** The query string (with its `?`, or empty) of a set of filters; defaults are left out. */
export function toQuery(f: RouteFilters, view: LibraryView = 'grid'): string {
  const p = new URLSearchParams();
  const set = (k: string, v: string | number | undefined) =>
    v !== undefined && v !== '' && p.set(k, String(v));
  set('q', f.q);
  set('pratique', f.discipline);
  set('relief', f.relief);
  set('pour', f.slots?.length ? f.slots.join(',') : undefined);
  set('kmmin', f.distanceMinKm);
  set('kmmax', f.distanceMaxKm);
  set('dmin', f.gainMinM);
  set('dmax', f.gainMaxM);
  set('vent', f.wind);
  if (f.sort && f.sort !== DEFAULT_SORT) set('tri', f.sort);
  if (view === 'list') set('vue', 'liste');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/**
 * The number on the "Filtres" button: what the sheet holds. The practice is left out, since it has its own
 * quick chips next to the button; the search text and the sort are not filters of the sheet either.
 */
export function activeFilterCount(f: RouteFilters): number {
  return [
    f.relief,
    f.slots?.length,
    f.distanceMinKm !== undefined || f.distanceMaxKm !== undefined,
    f.gainMinM !== undefined || f.gainMaxM !== undefined,
    f.wind,
  ].filter(Boolean).length;
}
