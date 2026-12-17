import type { GroupRideDay, IsoDate, PublicProgramRide } from '@accmaps/shared';

/** The ride days of one ISO week (Monday to Sunday) in the programme. */
export interface ProgramWeek {
  /** The Monday and the Sunday of the week */
  monday: IsoDate;
  sunday: IsoDate;
  rides: PublicProgramRide[];
}

export const addDays = (date: IsoDate, n: number): IsoDate => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The Monday of the week containing `date`. */
export const mondayOf = (date: IsoDate): IsoDate => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
};

/** Groups the rides by week, keeping their order (weeks without a ride are left out). `day` keeps one weekday. */
export function groupByWeek(rides: PublicProgramRide[], day?: GroupRideDay): ProgramWeek[] {
  const weeks: ProgramWeek[] = [];
  for (const ride of rides) {
    if (day && ride.day !== day) continue;
    const monday = mondayOf(ride.date);
    let week = weeks.at(-1);
    if (week?.monday !== monday) {
      week = { monday, sunday: addDays(monday, 6), rides: [] };
      weeks.push(week);
    }
    week.rides.push(ride);
  }
  return weeks;
}

const dayNumber = (date: IsoDate) => Number(date.slice(8));
const monthName = (date: IsoDate) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' });

/** `Du 4 au 10 janvier`, `Du 28 décembre au 3 janvier` when the week straddles two months. */
export function formatWeek(monday: IsoDate, sunday: IsoDate): string {
  const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7);
  return sameMonth
    ? `Du ${dayNumber(monday)} au ${dayNumber(sunday)} ${monthName(sunday)}`
    : `Du ${dayNumber(monday)} ${monthName(monday)} au ${dayNumber(sunday)} ${monthName(sunday)}`;
}

/** `Mer. 6` */
export const formatShortDay = (date: IsoDate): string => {
  const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const label = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${label.endsWith('.') ? label : `${label}.`} ${dayNumber(date)}`;
};

const DAY_OFFSETS: Record<GroupRideDay, number> = { mon: 0, wed: 2, sat: 5, sun: 6 };

/** The date of a ride day within the week starting on `monday`. */
export const dateOfDay = (monday: IsoDate, day: GroupRideDay): IsoDate =>
  addDays(monday, DAY_OFFSETS[day]);

/** `Mercredi 16`, `Samedi 2 janv.` (the month only when it differs from the week's Monday). */
export function formatDayLabel(date: IsoDate, monday: IsoDate): string {
  const d = new Date(`${date}T00:00:00Z`);
  const weekday = d.toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'UTC' });
  const month =
    date.slice(0, 7) === monday.slice(0, 7)
      ? ''
      : ` ${d.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' })}`;
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${dayNumber(date)}${month}`;
}
