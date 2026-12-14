-- Steepness distribution and climbs of a route, computed from the GPX (see routes/domain/terrain.ts).
-- NULL until computed: routes imported before this migration are filled at startup from their GPX file.
ALTER TABLE routes ADD COLUMN slopes TEXT;   -- JSON {"below3": 60, "from3to6": 30, "above6": 10}, % of the distance
ALTER TABLE routes ADD COLUMN climbs TEXT;   -- JSON [{"startKm", "lengthKm", "gradePercent", "gainM", "category"}, ...]
