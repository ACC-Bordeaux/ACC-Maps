import cron from 'node-cron';
import type { GpxCheckResult, Logger } from '../application/gpx-integrity.js';

/**
 * Runs the GPX files check on a cron schedule (club time zone) and once shortly after startup.
 * Failures are logged, never thrown: a broken check must not take the server down.
 * Returns a function that stops the schedule.
 */
export function scheduleGpxCheck(opts: {
  expression: string;
  check: () => Promise<GpxCheckResult>;
  log: Logger;
}): () => void {
  const { expression, check, log } = opts;
  let running = false;
  const run = async (trigger: string) => {
    if (running) return; // a slow run is not started twice
    running = true;
    try {
      await check();
    } catch (err) {
      log.error({ err, trigger }, 'GPX files check failed');
    } finally {
      running = false;
    }
  };
  const task = cron.schedule(expression, () => void run('cron'), { timezone: 'Europe/Paris' });
  const startup = setTimeout(() => void run('startup'), 5_000);
  startup.unref();
  return () => {
    clearTimeout(startup);
    void task.stop();
  };
}
