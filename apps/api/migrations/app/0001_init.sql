-- Migration initiale : table de métadonnées applicatives.
-- Les vraies tables (utilisateurs, parcours, traces, sorties) viendront avec le modèle de données.
CREATE TABLE app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_meta (key, value) VALUES ('created_at', datetime('now'));
