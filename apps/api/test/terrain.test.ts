import { describe, expect, it } from 'vitest';
import { analyseTerrain } from '../src/routes/domain/terrain.js';
import { analyseGpx } from '../src/routes/domain/gpx.js';

/** Route of `km` km sampled every 100 m, elevation given by `ele(km)`. */
function route(km: number, ele: (km: number) => number) {
  const cum: number[] = [];
  const eles: number[] = [];
  for (let m = 0; m <= km * 1000; m += 100) {
    cum.push(m);
    eles.push(ele(m / 1000));
  }
  return { cum, eles };
}

describe('terrain: slopes and climbs', () => {
  it('a flat route has no climb and every metre under 3 %', () => {
    const { cum, eles } = route(10, () => 20);
    const t = analyseTerrain(cum, eles);
    expect(t.slopes).toEqual({ below3: 100, from3to6: 0, above6: 0 });
    expect(t.climbs).toEqual([]);
  });

  it('the three shares always add up to 100', () => {
    const { cum, eles } = route(30, (km) => 40 * Math.sin(km) + km * 3);
    const { slopes } = analyseTerrain(cum, eles);
    expect(slopes.below3 + slopes.from3to6 + slopes.above6).toBe(100);
  });

  it('finds a steady 5 % climb with its start, length, gradient and gain', () => {
    // Flat 5 km, then 2 km at 5 % (+100 m), then flat
    const { cum, eles } = route(10, (km) => (km < 5 ? 10 : km < 7 ? 10 + (km - 5) * 50 : 110));
    const { climbs, slopes } = analyseTerrain(cum, eles);
    expect(climbs).toHaveLength(1);
    const c = climbs[0]!;
    expect(c.startKm).toBeGreaterThanOrEqual(4.8);
    expect(c.startKm).toBeLessThanOrEqual(5.2);
    expect(c.lengthKm).toBeGreaterThan(1.8);
    expect(c.lengthKm).toBeLessThan(2.4);
    expect(c.gradePercent).toBeGreaterThan(4);
    expect(c.gradePercent).toBeLessThan(5.6);
    expect(c.gainM).toBeGreaterThan(90);
    expect(c.category).toBe(4); // 80 m of net gain or more
    expect(slopes.from3to6).toBeGreaterThan(15);
  });

  it('a short or shallow bump is not a climb, and a climb under 80 m has no category', () => {
    const bump = route(10, (km) => (km > 4 && km < 4.3 ? 30 : 10));
    expect(analyseTerrain(bump.cum, bump.eles).climbs).toEqual([]);
    const small = route(10, (km) => (km < 5 ? 10 : km < 6 ? 10 + (km - 5) * 40 : 50));
    const c = analyseTerrain(small.cum, small.eles).climbs;
    expect(c).toHaveLength(1);
    expect(c[0]!.category).toBeNull();
  });

  it('tolerates a short dip inside a climb (one climb, not two)', () => {
    const { cum, eles } = route(10, (km) => {
      if (km < 2) return 0;
      if (km < 3) return (km - 2) * 60;
      if (km < 3.2) return 60 - (km - 3) * 25; // dip of 5 m
      if (km < 4.2) return 55 + (km - 3.2) * 60;
      return 103;
    });
    expect(analyseTerrain(cum, eles).climbs).toHaveLength(1);
  });

  it('is part of the GPX analysis, absent without elevation', () => {
    const pts = (ele: boolean) =>
      Array.from(
        { length: 60 },
        (_, i) =>
          `<trkpt lat="${(44.8 + i * 0.001).toFixed(5)}" lon="-0.58">${ele ? `<ele>${10 + i}</ele>` : ''}</trkpt>`,
      ).join('');
    const xml = (ele: boolean) => `<gpx><trk><trkseg>${pts(ele)}</trkseg></trk></gpx>`;
    const withEle = analyseGpx(xml(true), 'a.gpx', 'A');
    expect(withEle.slopes).not.toBeNull();
    expect(Array.isArray(withEle.climbs)).toBe(true);
    const without = analyseGpx(xml(false), 'a.gpx', 'A');
    expect(without.slopes).toBeNull();
    expect(without.climbs).toEqual([]);
  });
});
