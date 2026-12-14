import { describe, expect, it } from 'vitest';
import { headwindScore, searchRoutes, type PublicRouteSummary } from '@accmaps/shared';

let n = 0;
const r = (over: Partial<PublicRouteSummary> = {}): PublicRouteSummary => ({
  id: ++n,
  name: `Parcours ${String(n).padStart(3, '0')}`,
  discipline: 'road',
  slots: ['wed_short'],
  distanceM: 50_000,
  elevationGainM: 300,
  relief: 'flat',
  outboundDirection: 'N',
  thumb: [],
  createdAt: `2026-01-${String(n).padStart(2, '0')} 10:00:00`,
  ...over,
});

describe('member library search', () => {
  const lib = [
    r({
      name: 'Parcours 012',
      distanceM: 71_000,
      elevationGainM: 740,
      relief: 'hilly',
      slots: ['sat_short', 'sun_short'],
      outboundDirection: 'SE',
    }),
    r({
      name: 'Parcours 004',
      discipline: 'gravel',
      distanceM: 46_900,
      elevationGainM: 222,
      slots: ['wed_short'],
      outboundDirection: 'N',
    }),
    r({
      name: 'Boucle de l’Éntre-deux-Mers',
      distanceM: 102_000,
      elevationGainM: 1147,
      relief: 'hilly',
      slots: ['sat_long'],
      outboundDirection: 'SW',
    }),
    r({
      name: 'Sans altitude',
      distanceM: 30_000,
      elevationGainM: null,
      relief: null,
      outboundDirection: 'W',
    }),
  ];
  const names = (f: Parameters<typeof searchRoutes>[1]) => searchRoutes(lib, f).map((x) => x.name);

  it('finds by name without caring for case or accents', () => {
    expect(names({ q: 'entre-deux' })).toEqual(['Boucle de l’Éntre-deux-Mers']);
    expect(names({ q: 'ENTRE' })).toHaveLength(1);
  });

  it('finds by route number, with or without leading zeros', () => {
    const library = [r(), r(), r()];
    const id = library[1]!.id;
    expect(searchRoutes(library, { q: String(id) }).map((x) => x.id)).toContain(id);
    expect(searchRoutes(library, { q: `0${id}` }).map((x) => x.id)).toContain(id);
  });

  it('filters by discipline, relief and slots (any of them)', () => {
    expect(names({ discipline: 'gravel' })).toEqual(['Parcours 004']);
    expect(names({ relief: 'hilly', sort: 'distance_asc' })).toEqual([
      'Parcours 012',
      'Boucle de l’Éntre-deux-Mers',
    ]);
    expect(names({ slots: ['sat_long', 'wed_short'], sort: 'distance_asc' })).toEqual(
      expect.arrayContaining(['Parcours 004', 'Boucle de l’Éntre-deux-Mers']),
    );
    expect(names({ slots: ['sun_long'] })).toEqual([]);
  });

  it('filters by distance and elevation gain bounds, excluding routes without elevation', () => {
    expect(names({ distanceMinKm: 60, sort: 'distance_asc' })).toEqual([
      'Parcours 012',
      'Boucle de l’Éntre-deux-Mers',
    ]);
    expect(names({ distanceMaxKm: 50, sort: 'distance_asc' })).toEqual([
      'Sans altitude',
      'Parcours 004',
    ]);
    expect(names({ gainMinM: 500, sort: 'gain_asc' })).toEqual([
      'Parcours 012',
      'Boucle de l’Éntre-deux-Mers',
    ]);
    expect(names({ gainMaxM: 300 })).toEqual(['Parcours 004']);
  });

  it('sorts by distance and elevation gain, routes without elevation last', () => {
    expect(names({ sort: 'distance_asc' })[0]).toBe('Sans altitude');
    expect(names({ sort: 'distance_desc' })[0]).toBe('Boucle de l’Éntre-deux-Mers');
    expect(names({ sort: 'gain_asc' })).toEqual([
      'Parcours 004',
      'Parcours 012',
      'Boucle de l’Éntre-deux-Mers',
      'Sans altitude',
    ]);
    expect(names({ sort: 'gain_desc' })).toEqual([
      'Boucle de l’Éntre-deux-Mers',
      'Parcours 012',
      'Parcours 004',
      'Sans altitude',
    ]);
  });

  it('"Face au vent" puts the routes that start into the wind first', () => {
    // wind from the south-west: the route that heads south-west goes first, the one heading north-east last
    expect(names({ sort: 'wind', wind: 'SW' })[0]).toBe('Boucle de l’Éntre-deux-Mers');
    expect(names({ sort: 'wind', wind: 'N' })[0]).toBe('Parcours 004');
    expect(headwindScore('N', 'N')).toBe(1);
    expect(headwindScore('S', 'N')).toBe(-1);
    expect(Math.abs(headwindScore('E', 'N'))).toBeLessThan(1e-9);
  });

  it('"Face au vent" without a direction falls back to the shortest distance', () => {
    expect(names({ sort: 'wind' })).toEqual(names({ sort: 'distance_asc' }));
  });

  it('newest first by default', () => {
    expect(names({})[0]).toBe('Sans altitude');
  });
});
