CREATE TABLE matie_personal_settings (
  id TEXT PRIMARY KEY CHECK (id = 'personal'),
  version INTEGER NOT NULL DEFAULT 1,
  character_json TEXT NOT NULL,
  model_json TEXT NOT NULL,
  showcase INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
