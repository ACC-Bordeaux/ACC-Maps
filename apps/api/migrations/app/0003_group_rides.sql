-- Season planning, one calendar per discipline (road, gravel, mtb). A group ride is a ride day:
-- Wednesday, Saturday or Sunday. It carries up to two routes, one per slot (short / long).
-- Group rides are created when the first route is assigned and removed when the last one is taken off.
-- Past group rides are never purged: they are the history used to copy a season or a date range.
CREATE TABLE group_rides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discipline TEXT NOT NULL CHECK (discipline IN ('road', 'gravel', 'mtb')),
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  day TEXT NOT NULL CHECK (day IN ('wed', 'sat', 'sun')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (discipline, date)
);

CREATE TABLE group_ride_routes (
  group_ride_id INTEGER NOT NULL REFERENCES group_rides (id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (
    slot IN ('wed_short', 'wed_long', 'sat_short', 'sat_long', 'sun_short', 'sun_long')
  ),
  -- RESTRICT: a route that was scheduled (past or future) cannot be deleted from the library
  route_id INTEGER NOT NULL REFERENCES routes (id) ON DELETE RESTRICT,
  PRIMARY KEY (group_ride_id, slot)
);
CREATE INDEX group_ride_routes_route ON group_ride_routes (route_id);
