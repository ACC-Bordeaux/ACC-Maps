import type { RouteClimb, RouteSlopes } from '@accmaps/shared';

/**
 * Steepness distribution and climbs of a route, from its elevation along the distance.
 *
 * Hypotheses to validate with the club (like the relief thresholds):
 * - the elevation is resampled every 50 m and smoothed over 3 samples; a gradient is measured over 100 m;
 * - slopes: share of the distance by absolute gradient, < 3 %, 3 to 6 %, > 6 %;
 * - a climb is a run of 50 m steps rising at 2 % or more; two runs are joined across a plateau or dip of
 *   at most 500 m and 10 m of descent. It is kept from 500 m long, 20 m of net gain and 3 % on average;
 *   category 4 from 80 m of net gain.
 */
const STEP_M = 50;
const GRADE_WINDOW_STEPS = 2;
const RUN_MIN_GRADE = 2;
const MAX_GAP_M = 500;
const MAX_DIP_M = 10;
const MIN_CLIMB_LENGTH_M = 500;
const MIN_CLIMB_GAIN_M = 20;
const MIN_CLIMB_GRADE = 3;
const CATEGORY_4_GAIN_M = 80;

export interface Terrain {
  slopes: RouteSlopes;
  climbs: RouteClimb[];
}

/** Elevation every STEP_M along the route, from cumulative distances (m) and elevations (m) of the points. */
function resample(cum: number[], eles: number[]): number[] {
  const total = cum[cum.length - 1]!;
  const n = Math.max(2, Math.floor(total / STEP_M) + 1);
  const out: number[] = [];
  let j = 0;
  for (let s = 0; s < n; s++) {
    const target = Math.min(total, s * STEP_M);
    while (j < cum.length - 2 && cum[j + 1]! < target) j++;
    const span = cum[j + 1]! - cum[j]!;
    const t = span > 0 ? Math.min(1, Math.max(0, (target - cum[j]!) / span)) : 0;
    out.push(eles[j]! + t * (eles[j + 1]! - eles[j]!));
  }
  return out;
}

const smooth = (v: number[]) =>
  v.map((_, i) => {
    const a = v[Math.max(0, i - 1)]!;
    const c = v[Math.min(v.length - 1, i + 1)]!;
    return (a + v[i]! + c) / 3;
  });

export function analyseTerrain(cum: number[], eles: number[]): Terrain {
  const e = smooth(resample(cum, eles));
  const window = GRADE_WINDOW_STEPS * STEP_M;

  let below3 = 0;
  let from3to6 = 0;
  let above6 = 0;
  const windows = Math.max(1, e.length - GRADE_WINDOW_STEPS);
  for (let i = 0; i + GRADE_WINDOW_STEPS < e.length; i++) {
    const grade = (Math.abs(e[i + GRADE_WINDOW_STEPS]! - e[i]!) / window) * 100;
    if (grade < 3) below3++;
    else if (grade <= 6) from3to6++;
    else above6++;
  }
  // Rounded so that the three always add up to 100
  const pct = (n: number) => Math.round((n / windows) * 100);
  const slopes: RouteSlopes = { below3: pct(below3), from3to6: pct(from3to6), above6: pct(above6) };
  slopes.below3 += 100 - (slopes.below3 + slopes.from3to6 + slopes.above6);

  // Climbs: runs of steps going up at 2 % or more, joined across a short plateau or dip
  const runs: Array<[number, number]> = []; // [first index, last index] of each run
  for (let k = 0; k + 1 < e.length; k++) {
    if (((e[k + 1]! - e[k]!) / STEP_M) * 100 < RUN_MIN_GRADE) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === k) last[1] = k + 1;
    else runs.push([k, k + 1]);
  }
  const merged: Array<[number, number]> = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    const gapSteps = prev ? run[0] - prev[1] : 0;
    if (prev && gapSteps * STEP_M <= MAX_GAP_M && e[prev[1]]! - e[run[0]]! <= MAX_DIP_M)
      prev[1] = run[1];
    else merged.push([...run]);
  }
  const climbs: RouteClimb[] = [];
  for (const [from, to] of merged) {
    const lengthM = (to - from) * STEP_M;
    const gain = e[to]! - e[from]!;
    const grade = (gain / lengthM) * 100;
    if (lengthM < MIN_CLIMB_LENGTH_M || gain < MIN_CLIMB_GAIN_M || grade < MIN_CLIMB_GRADE)
      continue;
    climbs.push({
      startKm: Math.round((from * STEP_M) / 100) / 10,
      lengthKm: Math.round(lengthM / 100) / 10,
      gradePercent: Math.round(grade * 10) / 10,
      gainM: Math.round(gain),
      category: gain >= CATEGORY_4_GAIN_M ? 4 : null,
    });
  }
  return { slopes, climbs };
}
