import cron from 'node-cron';
import type { Logger } from '../application/ports.js';
import type { SlackDispatchResult } from '../application/slack-dispatcher.js';

/**
 * Runs the Slack dispatcher on a cron schedule (club time zone) and once shortly after startup.
 * Failures are logged, never thrown. Returns a function that stops the schedule.
 */
export function scheduleSlackDispatch(opts: {
  expression: string;
  dispatch: () => Promise<SlackDispatchResult>;
  log: Logger;
}): () => void {
  const { expression, dispatch, log } = opts;
  let running = false;
  const run = async (trigger: string) => {
    if (running) return; // a slow run is not started twice
    running = true;
    try {
      await dispatch();
    } catch (err) {
      log.error({ err, trigger }, 'Slack dispatch failed');
    } finally {
      running = false;
    }
  };
  const task = cron.schedule(expression, () => void run('cron'), { timezone: 'Europe/Paris' });
  const startup = setTimeout(() => void run('startup'), 10_000);
  startup.unref();
  return () => {
    clearTimeout(startup);
    void task.stop();
  };
}
