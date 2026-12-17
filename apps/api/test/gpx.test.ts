import { describe, expect, it } from 'vitest';
import {
  bearingDeg,
  classifyRelief,
  elevationGain,
  guessDiscipline,
  simplify,
  suggestSlots,
  toDirection,
} from '../src/routes/domain/gpx.js';

describe('GPX computations', () => {
  it('elevation gain hysteresis ignores noise below 3 m', () => {
    expect(elevationGain([10, 11, 10, 12, 10, 11])).toBe(0);
    expect(elevationGain([10, 20, 15, 30])).toBe(25);
  });

  it('relief from elevation gain per km', () => {
    expect(classifyRelief(47_000, 222)).toBe('flat');
    expect(classifyRelief(81_500, 813)).toBe('hilly');
    expect(classifyRelief(50_000, 1500)).toBe('mountainous');
  });

  it('suggested slots from distance', () => {
    expect(suggestSlots(35_000)).toEqual(['wed_short']);
    expect(suggestSlots(47_000)).toEqual(['mon', 'wed_short']); // the single Monday ride: about 50 km
    expect(suggestSlots(55_000)).toEqual(['mon', 'wed_long']);
    expect(suggestSlots(59_900)).toEqual(['mon', 'wed_long']);
    expect(suggestSlots(65_000)).toEqual(['wed_long', 'sat']);
    expect(suggestSlots(72_000)).toEqual(['sat', 'sun_short']);
    expect(suggestSlots(81_500)).toEqual(['sun_short']);
    expect(suggestSlots(100_000)).toEqual(['sun_long']);
    expect(suggestSlots(159_000)).toEqual([]);
  });

  it('guesses the discipline from the (French) club file name', () => {
    expect(guessDiscipline('08112026_gravel_47km_222d.gpx')).toBe('gravel');
    expect(guessDiscipline('08112026_route_82km_813d.gpx')).toBe('road');
    expect(guessDiscipline('08112026_vtt_30km_400d.gpx')).toBe('mtb');
    expect(guessDiscipline('ride_road_30km.gpx')).toBe('road');
    expect(guessDiscipline('ride.gpx')).toBeNull();
  });

  it('bearing and compass rose', () => {
    expect(toDirection(bearingDeg([44, 0], [44, 0.1]))).toBe('E');
    expect(toDirection(bearingDeg([44, 0], [43.9, 0]))).toBe('S');
    expect(toDirection(bearingDeg([44, 0], [44, -0.1]))).toBe('W');
    expect(toDirection(350)).toBe('N');
    expect(toDirection(225)).toBe('SW');
    expect(toDirection(315)).toBe('NW');
  });

  it('simplify keeps both ends and respects the maximum', () => {
    const line: Array<[number, number]> = Array.from({ length: 2000 }, (_, i) => [
      44 + i * 1e-4,
      Math.sin(i / 20) * 1e-3,
    ]);
    const out = simplify(line, 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out[0]).toEqual(line[0]);
    expect(out.at(-1)).toEqual(line.at(-1));
  });
});
