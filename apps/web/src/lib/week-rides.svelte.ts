import type { PublicProgramRide } from '@accmaps/shared';
import { ENABLED_DISCIPLINES } from './disciplines.js';
import { getProgram } from './member-api.js';
import { groupByWeek, mondayOf } from './program.js';

/** The rides of the current week, for the side column of the desktop layout. Loaded once per visit. */
export const weekRides = $state<{ rides: PublicProgramRide[]; loaded: boolean }>({
  rides: [],
  loaded: false,
});

let started = false;

export async function loadWeekRides() {
  if (started) return;
  started = true;
  try {
    const program = await getProgram(ENABLED_DISCIPLINES[0] ?? 'road');
    const week = groupByWeek(program.rides)[0];
    // Only the week in progress: the first ride day may be weeks away
    weekRides.rides =
      week && week.monday === mondayOf(program.from)
        ? week.rides.filter((r) => r.routes.length > 0)
        : [];
  } catch {
    // The side column simply shows no rides: the pages report their own errors
    started = false;
  }
  weekRides.loaded = true;
}
