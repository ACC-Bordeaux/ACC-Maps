-- Bibliothèque de parcours. Le fichier GPX vit sur disque (GPX_DIR/<file_key>), jamais en base.
CREATE TABLE parcours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  pratique TEXT NOT NULL CHECK (pratique IN ('route', 'gravel', 'vtt')),
  creneaux TEXT NOT NULL DEFAULT '[]', -- JSON : ["mer_courte", "we_longue", ...]
  -- Fichier
  file_name TEXT NOT NULL,             -- nom d'origine, affichage seulement
  file_key TEXT NOT NULL UNIQUE,       -- nom sur disque (uuid.gpx), jamais dérivé de l'entrée utilisateur
  file_sha256 TEXT NOT NULL UNIQUE,    -- refuse d'ajouter deux fois le même fichier
  file_size INTEGER NOT NULL,
  -- Calculé à partir du GPX
  distance_m REAL NOT NULL,
  elevation_gain_m INTEGER,
  elevation_min_m INTEGER,
  elevation_max_m INTEGER,
  relief TEXT CHECK (relief IN ('plat', 'vallonne', 'montagneux')),
  outbound_direction TEXT NOT NULL,
  is_loop INTEGER NOT NULL CHECK (is_loop IN (0, 1)),
  point_count INTEGER NOT NULL,
  track TEXT NOT NULL,                 -- JSON [[lat, lon], ...] simplifié
  thumb TEXT NOT NULL,                 -- JSON, miniature pour la liste
  profile TEXT NOT NULL,               -- JSON [[km, alt], ...]
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX parcours_created_at ON parcours (created_at DESC);
