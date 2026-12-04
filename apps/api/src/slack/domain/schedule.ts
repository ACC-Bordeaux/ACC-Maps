const DAY_MS = 86_400_000;

/** Local moment in the club's time zone, `YYYY-MM-DDTHH:MM`: strings compare chronologically. */
export type LocalMoment = string;

const clubFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** An instant as club-local `YYYY-MM-DDTHH:MM`, whatever the server's time zone. */
export const clubMoment = (instant: Date): LocalMoment =>
  clubFormat.format(instant).replace(' ', 'T');

export const dateOf = (moment: LocalMoment) => moment.slice(0, 10);

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** When the announcement of the ride held on `rideDate` goes out: `offsetDays` before, at `time`. */
export const sendMoment = (rideDate: string, offsetDays: number, time: string): LocalMoment =>
  `${addDays(rideDate, -offsetDays)}T${time}`;
