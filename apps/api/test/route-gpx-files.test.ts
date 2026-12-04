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
  it('names the files after the day, the date and the length', () => {
    expect(attachmentsOf(ride('2026-12-05', 'sat', ['sat_short', 'sat_long']))).toEqual([
      { routeId: 1, filename: 'ACC Samedi 5 dec. court.gpx' },
      { routeId: 2, filename: 'ACC Samedi 5 dec. long.gpx' },
    ]);
  });
  it('abbreviates every month without accents', () => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const month = String(i + 1).padStart(2, '0');
      return attachmentsOf(ride(`2027-${month}-10`, 'sun', ['sun_long']))[0]!.filename;
    });
    expect(months.map((f) => f.split(' ')[3])).toEqual([
      'janv.',
      'fevr.',
      'mars',
      'avr.',
      'mai',
      'juin',
      'juil.',
      'aout',
      'sept.',
      'oct.',
      'nov.',
      'dec.',
    ]);
  });
  it('writes the day without a leading zero and the month abbreviated', () => {
    expect(attachmentsOf(ride('2027-01-03', 'sun', ['sun_long']))[0]!.filename).toBe(
      'ACC Dimanche 3 janv. long.gpx',
    );
  });
});
