CREATE TABLE matie_personal_maintenance (
  id TEXT PRIMARY KEY CHECK (id='public-taste'),
  input_key TEXT NOT NULL DEFAULT '',
  completed_key TEXT NOT NULL DEFAULT '',
  cursor INTEGER NOT NULL DEFAULT 0,
  draft_json TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'idle',
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  updated_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE matie_personal_maintenance_keys (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  last_used_at TEXT
);
