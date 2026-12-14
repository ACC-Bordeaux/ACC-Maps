-- Saturday has a single ride (about 70 km): the slots sat_short and sat_long become one slot, `sat`.

-- Routes that suited either Saturday slot now suit `sat` (once, order kept).
UPDATE routes
SET slots = (
  SELECT COALESCE(json_group_array(s), '[]')
  FROM (
    SELECT CASE WHEN value IN ('sat_short', 'sat_long') THEN 'sat' ELSE value END AS s
    FROM json_each(routes.slots)
    GROUP BY s
    ORDER BY MIN(key)
  )
)
WHERE slots LIKE '%"sat_%';

-- The CHECK of the slot column cannot be altered: rebuild the table. A Saturday that held both a short
-- and a long route keeps the short one (closest to the new distance range).
CREATE TABLE group_ride_routes_new (
  group_ride_id INTEGER NOT NULL REFERENCES group_rides (id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (slot IN ('wed_short', 'wed_long', 'sat', 'sun_short', 'sun_long')),
  -- RESTRICT: a route that was scheduled (past or future) cannot be deleted from the library
  route_id INTEGER NOT NULL REFERENCES routes (id) ON DELETE RESTRICT,
  PRIMARY KEY (group_ride_id, slot)
);
INSERT INTO group_ride_routes_new (group_ride_id, slot, route_id)
SELECT group_ride_id, CASE WHEN slot = 'sat_long' THEN 'sat' ELSE slot END, route_id
FROM group_ride_routes
WHERE slot <> 'sat_short';
INSERT OR REPLACE INTO group_ride_routes_new (group_ride_id, slot, route_id)
SELECT group_ride_id, 'sat', route_id FROM group_ride_routes WHERE slot = 'sat_short';
DROP TABLE group_ride_routes;
ALTER TABLE group_ride_routes_new RENAME TO group_ride_routes;
CREATE INDEX group_ride_routes_route ON group_ride_routes (route_id);

-- Saturday announcements use {parcours} instead of {parcours_court} / {parcours_long}: the saved
-- Saturday templates are reset to the new default.
UPDATE slack_settings
SET template = 'Sortie du {jour} {date}' || char(10) || 'Parcours : {parcours}' || char(10) || 'Détails et fichier GPX : {lien}'
WHERE day = 'sat';
