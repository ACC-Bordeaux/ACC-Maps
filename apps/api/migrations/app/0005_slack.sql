-- Slack announcements of the group rides. The bot token is a secret and lives in the environment
-- (SLACK_BOT_TOKEN), never here: this database can be versioned in dev.

-- One row per discipline and day once an admin has chosen a channel; no row = nothing is sent.
CREATE TABLE slack_settings (
  discipline TEXT NOT NULL CHECK (discipline IN ('road', 'gravel', 'mtb')),
  day TEXT NOT NULL CHECK (day IN ('wed', 'sat', 'sun')),
  channel_id TEXT NOT NULL,            -- Slack id (stable), the name is kept for display
  channel_name TEXT NOT NULL,
  send_offset_days INTEGER NOT NULL CHECK (send_offset_days BETWEEN 0 AND 3), -- 0 = the ride day itself
  send_time TEXT NOT NULL CHECK (send_time GLOB '[0-2][0-9]:[0-5][0-9]'),     -- Europe/Paris
  template TEXT NOT NULL,
  updated_at TEXT NOT NULL,            -- UTC ISO instant; a ride whose send moment is older is not announced
  PRIMARY KEY (discipline, day)
);

-- A group ride is announced once per saved configuration (saving the settings of a discipline and day
-- deletes the rows of its upcoming rides). The row is written before posting (at most once): message_ts stays
-- NULL if the process died between the two.
CREATE TABLE slack_deliveries (
  discipline TEXT NOT NULL CHECK (discipline IN ('road', 'gravel', 'mtb')),
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  channel_id TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  message_ts TEXT,
  PRIMARY KEY (discipline, date)
);
