const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export const formatKm = (m: number) => `${nf1.format(m / 1000)} km`;
export const formatMeters = (m: number | null) => (m === null ? '—' : `${nf0.format(m)} m`);
export const formatDate = (iso: string) =>
  new Date(iso.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR');

const CLUB_TZ = 'Europe/Paris';

/** Estimated time at `speedKmh`, to the nearest 5 minutes: `≈ 2 h 40`. */
export function formatDuration(distanceM: number, speedKmh = 27): string {
  const minutes = Math.round(((distanceM / 1000 / speedKmh) * 60) / 5) * 5;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `≈ ${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
}

/** `2026-01-20` → `mercredi 20 janvier` (a calendar date, no time zone involved). */
export const formatLongDate = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

const moment = (d: Date, tz: string) => {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: tz,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('weekday')} ${get('day')} à ${get('hour')}h${get('minute')}`;
};

/** A UTC instant as the club sees it: `mardi 19 à 18h00`. */
export const formatPublishedAt = (utcInstant: string) => moment(new Date(utcInstant), CLUB_TZ);

/** A club-local moment (`2026-01-19T18:00`, Europe/Paris) as `mardi 19 à 18h00`. */
export const formatLocalMoment = (local: string) => {
  const [date = '', time = ''] = local.split('T');
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return `${day} à ${time.replace(':', 'h')}`;
};

/** `1 147 m` style thousands for the stats. */
export const formatInt = (n: number) => nf0.format(n);
