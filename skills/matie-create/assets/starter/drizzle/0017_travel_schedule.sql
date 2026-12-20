CREATE TABLE IF NOT EXISTS matie_travel_schedule (
  owner_id TEXT PRIMARY KEY,
  settings_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  last_slot TEXT,
  last_result TEXT
);
