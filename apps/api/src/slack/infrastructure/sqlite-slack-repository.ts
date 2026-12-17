import {
  GROUP_RIDE_DAY_WEEKDAY,
  type Discipline,
  type GroupRideDay,
  type IsoDate,
} from '@accmaps/shared';
import type { Db } from '../../db.js';
import type {
  SlackDeliveryLog,
  SlackSettingsRepository,
  StoredSlackSettings,
} from '../application/ports.js';

interface SettingsRow {
  discipline: Discipline;
  day: GroupRideDay;
  channel_id: string;
  channel_name: string;
  send_offset_days: number;
  send_time: string;
  template: string;
  updated_at: string;
}

const toStored = (r: SettingsRow): StoredSlackSettings => ({
  discipline: r.discipline,
  day: r.day,
  channelId: r.channel_id,
  channelName: r.channel_name,
  sendOffsetDays: r.send_offset_days,
  sendTime: r.send_time,
  template: r.template,
  updatedAt: r.updated_at,
});

export class SqliteSlackSettingsRepository implements SlackSettingsRepository {
  constructor(private readonly db: Db) {}

  list(): StoredSlackSettings[] {
    return (
      this.db
        .prepare('SELECT * FROM slack_settings ORDER BY discipline, day')
        .all() as SettingsRow[]
    ).map(toStored);
  }

  save(s: Omit<StoredSlackSettings, 'updatedAt'>, now: Date): StoredSlackSettings {
    const updatedAt = now.toISOString();
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO slack_settings
           (discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (discipline, day) DO UPDATE SET
           channel_id = excluded.channel_id, channel_name = excluded.channel_name,
           send_offset_days = excluded.send_offset_days, send_time = excluded.send_time,
           template = excluded.template, updated_at = excluded.updated_at`,
        )
        .run(
          s.discipline,
          s.day,
          s.channelId,
          s.channelName,
          s.sendOffsetDays,
          s.sendTime,
          s.template,
          updatedAt,
        );
      // A new schedule re-arms the upcoming rides of that day (SQLite %w: 0 = Sunday)
      this.db
        .prepare(
          `DELETE FROM slack_deliveries
           WHERE discipline = ? AND date >= date(?, '-1 day') AND strftime('%w', date) = ?`,
        )
        .run(s.discipline, updatedAt.slice(0, 10), String(GROUP_RIDE_DAY_WEEKDAY[s.day]));
    })();
    return { ...s, updatedAt };
  }

  delete(discipline: Discipline, day: GroupRideDay): boolean {
    return (
      this.db
        .prepare('DELETE FROM slack_settings WHERE discipline = ? AND day = ?')
        .run(discipline, day).changes > 0
    );
  }
}

export class SqliteSlackDeliveryLog implements SlackDeliveryLog {
  constructor(private readonly db: Db) {}

  claim(discipline: Discipline, date: IsoDate, channelId: string, now: Date): boolean {
    return (
      this.db
        .prepare(
          `INSERT OR IGNORE INTO slack_deliveries (discipline, date, channel_id, claimed_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(discipline, date, channelId, now.toISOString()).changes > 0
    );
  }

  markSent(discipline: Discipline, date: IsoDate, ts: string | undefined): void {
    this.db
      .prepare('UPDATE slack_deliveries SET message_ts = ? WHERE discipline = ? AND date = ?')
      .run(ts ?? null, discipline, date);
  }

  release(discipline: Discipline, date: IsoDate): void {
    this.db
      .prepare('DELETE FROM slack_deliveries WHERE discipline = ? AND date = ?')
      .run(discipline, date);
  }

  find(discipline: Discipline, date: IsoDate) {
    const row = this.db
      .prepare(
        'SELECT claimed_at, message_ts FROM slack_deliveries WHERE discipline = ? AND date = ?',
      )
      .get(discipline, date) as { claimed_at: string; message_ts: string | null } | undefined;
    return row && { claimedAt: row.claimed_at, sent: row.message_ts !== null };
  }
}
