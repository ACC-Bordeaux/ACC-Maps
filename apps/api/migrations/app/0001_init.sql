-- Initial migration: application metadata table.
-- The real tables (routes, group rides…) come with the data model.
CREATE TABLE app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_meta (key, value) VALUES ('created_at', datetime('now'));
