import {
  DISCIPLINES,
  RELIEFS,
  SLOTS,
  isDirection,
  type Direction,
  type Discipline,
  type Relief,
  type Slot,
} from '@accmaps/shared';

export const SORT_KEYS = [
  'name',
  'discipline',
  'distance',
  'gain',
  'upcoming',
  'slots',
  'createdAt',
  'wind',
] as const;
export type SortKey = (typeof SORT_KEYS)[number];

/** State of the admin route list (`/admin/routes`): search, filters and sort live in the URL. */
export interface AdminRouteListState {
  q: string;
  disciplines: Discipline[];
  reliefs: Relief[];
  slots: Slot[];
  sortKey: SortKey | null;
  sortDir: 'asc' | 'desc';
  /** Direction the wind comes FROM: used by the `wind` sort ("Face au vent") */
  wind: Direction | undefined;
}

const list = <T extends string>(raw: string | null, allowed: readonly T[]): T[] =>
  (raw ?? '').split(',').filter((v): v is T => (allowed as readonly string[]).includes(v));

/** Reads the state from a query string, ignoring anything invalid. */
export function parseAdminRouteList(p: Pick<URLSearchParams, 'get'>): AdminRouteListState {
  const sort = p.get('tri');
  const sortKey = SORT_KEYS.find((k) => k === sort) ?? null;
  return {
    q: p.get('q') ?? '',
    disciplines: list(p.get('pratique'), DISCIPLINES),
    reliefs: list(p.get('relief'), RELIEFS),
    slots: list(p.get('pour'), SLOTS),
    sortKey,
    sortDir: sortKey !== null && p.get('sens') === 'desc' ? 'desc' : 'asc',
    wind: isDirection(p.get('vent')) ? (p.get('vent') as Direction) : undefined,
  };
}

/** The query string (with its `?`, or empty) of a state; defaults are left out. */
export function toAdminRouteListQuery(s: AdminRouteListState): string {
  const p = new URLSearchParams();
  if (s.q.trim() !== '') p.set('q', s.q);
  if (s.disciplines.length) p.set('pratique', s.disciplines.join(','));
  if (s.reliefs.length) p.set('relief', s.reliefs.join(','));
  if (s.slots.length) p.set('pour', s.slots.join(','));
  if (s.wind) p.set('vent', s.wind);
  if (s.sortKey) {
    p.set('tri', s.sortKey);
    if (s.sortDir === 'desc') p.set('sens', 'desc');
  }
  const q = p.toString();
  return q ? `?${q}` : '';
}

/** Cleans a query string taken from the URL (`?liste=`): only known parameters survive. */
export function sanitizeAdminRouteListQuery(raw: string | null): string {
  if (!raw) return '';
  return toAdminRouteListQuery(parseAdminRouteList(new URLSearchParams(raw)));
}
