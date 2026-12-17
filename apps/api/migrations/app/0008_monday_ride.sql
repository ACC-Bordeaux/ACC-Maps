-- Monday ride: a new ride day (`mon`) with a single route (about 50 km), like Saturday. It has one slot, `mon`.
-- The CHECK constraints of `day` and `slot` cannot be altered: the three tables are rebuilt.
-- Foreign keys are on and cannot be switched off inside a migration transaction: dropping `group_rides`
-- would delete the rows of `group_ride_routes` through ON DELETE CASCADE. Both are copied aside first,
-- dropped child first, then recreated with the same ids.

CREATE TABLE tmp_group_rides AS SELECT id, discipline, date, day, created_at FROM group_rides;
CREATE TABLE tmp_group_ride_routes AS SELECT group_ride_id, slot, route_id FROM group_ride_routes;

DROP TABLE group_ride_routes;
DROP TABLE group_rides;

CREATE TABLE group_rides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discipline TEXT NOT NULL CHECK (discipline IN ('road', 'gravel', 'mtb')),
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  day TEXT NOT NULL CHECK (day IN ('mon', 'wed', 'sat', 'sun')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (discipline, date)
);

CREATE TABLE group_ride_routes (
  group_ride_id INTEGER NOT NULL REFERENCES group_rides (id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (slot IN ('mon', 'wed_short', 'wed_long', 'sat', 'sun_short', 'sun_long')),
  -- RESTRICT: a route that was scheduled (past or future) cannot be deleted from the library
  route_id INTEGER NOT NULL REFERENCES routes (id) ON DELETE RESTRICT,
  PRIMARY KEY (group_ride_id, slot)
);
CREATE INDEX group_ride_routes_route ON group_ride_routes (route_id);

INSERT INTO group_rides (id, discipline, date, day, created_at)
SELECT id, discipline, date, day, created_at FROM tmp_group_rides;
INSERT INTO group_ride_routes (group_ride_id, slot, route_id)
SELECT group_ride_id, slot, route_id FROM tmp_group_ride_routes;

DROP TABLE tmp_group_ride_routes;
DROP TABLE tmp_group_rides;

-- Slack settings: same rebuild for the `day` CHECK.
CREATE TABLE slack_settings_new (
  discipline TEXT NOT NULL CHECK (discipline IN ('road', 'gravel', 'mtb')),
  day TEXT NOT NULL CHECK (day IN ('mon', 'wed', 'sat', 'sun')),
  channel_id TEXT NOT NULL,            -- Slack id (stable), the name is kept for display
  channel_name TEXT NOT NULL,
  send_offset_days INTEGER NOT NULL CHECK (send_offset_days BETWEEN 0 AND 3), -- 0 = the ride day itself
  send_time TEXT NOT NULL CHECK (send_time GLOB '[0-2][0-9]:[0-5][0-9]'),     -- Europe/Paris
  template TEXT NOT NULL,
  updated_at TEXT NOT NULL,            -- UTC ISO instant; a ride whose send moment is older is not announced
  PRIMARY KEY (discipline, day)
);
INSERT INTO slack_settings_new
SELECT discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at
FROM slack_settings;
DROP TABLE slack_settings;
ALTER TABLE slack_settings_new RENAME TO slack_settings;
