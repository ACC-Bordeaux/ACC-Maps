import { describe, expect, it } from 'vitest';
import type { GroupRide } from '@accmaps/shared';
import { attachmentsOf } from '../src/slack/application/slack-service.js';

const ride = (date: string, day: GroupRide['day'], slots: GroupRide['routes'][number]['slot'][]) =>
  ({
    discipline: 'road',
    date,
    day,
    routes: slots.map((slot, i) => ({ slot, route: { id: i + 1 } })),
  }) as unknown as GroupRide;

describe('attachment names', () => {
  it('names the files after the date (DDMMYYYY) and the length', () => {
    expect(attachmentsOf(ride('2026-12-06', 'sun', ['sun_short', 'sun_long']))).toEqual([
      { routeId: 1, filename: 'ACC_06122026_court.gpx' },
      { routeId: 2, filename: 'ACC_06122026_long.gpx' },
    ]);
  });
  it('gives the single Saturday ride no length', () => {
    expect(attachmentsOf(ride('2026-12-05', 'sat', ['sat']))).toEqual([
      { routeId: 1, filename: 'ACC_05122026.gpx' },
    ]);
  });
  it('keeps the leading zeros of the day and the month', () => {
    expect(attachmentsOf(ride('2027-01-03', 'sun', ['sun_long']))[0]!.filename).toBe(
      'ACC_03012027_long.gpx',
    );
  });
});
