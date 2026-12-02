-- Route library. The GPX file lives on disk (GPX_DIR/<file_key>), never in the database.
CREATE TABLE routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  discipline TEXT NOT NULL CHECK (discipline IN ('road', 'gravel', 'mtb')),
  slots TEXT NOT NULL DEFAULT '[]',    -- JSON: ["wed_short", "weekend_long", ...]
  -- File
  file_name TEXT NOT NULL,             -- original name, display only
  file_key TEXT NOT NULL UNIQUE,       -- name on disk (uuid.gpx), never derived from user input
  file_sha256 TEXT NOT NULL UNIQUE,    -- refuses the same file twice
  file_size INTEGER NOT NULL,
  -- Computed from the GPX
  distance_m REAL NOT NULL,
  elevation_gain_m INTEGER,
  elevation_min_m INTEGER,
  elevation_max_m INTEGER,
  relief TEXT CHECK (relief IN ('flat', 'hilly', 'mountainous')),
  outbound_direction TEXT NOT NULL,
  is_loop INTEGER NOT NULL CHECK (is_loop IN (0, 1)),
  point_count INTEGER NOT NULL,
  track TEXT NOT NULL,                 -- JSON [[lat, lon], ...] simplified
  thumb TEXT NOT NULL,                 -- JSON, thumbnail for the list
  profile TEXT NOT NULL,               -- JSON [[km, elevation], ...]
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX routes_created_at ON routes (created_at DESC);
