CREATE TABLE matie_personal_consolidation (
  id TEXT PRIMARY KEY CHECK (id='private-taste'),
  input_key TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'idle',
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  updated_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE matie_personal_consolidation_receipts (
  memory_id TEXT PRIMARY KEY REFERENCES matie_personal_memories(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  considered INTEGER NOT NULL,
  supplied INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_taste_connections (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('equivalent','tension','connection')),
  text TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_taste_dismissals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('equivalent','tension','connection')),
  evidence_json TEXT NOT NULL,
  dismissed_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_transfers_next (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  state TEXT NOT NULL,
  digest TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  retention TEXT NOT NULL CHECK (retention IN ('retain', 'delete')),
  revision INTEGER NOT NULL,
  public_key_json TEXT,
  private_key_json TEXT,
  release_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archive_version INTEGER NOT NULL DEFAULT 1 CHECK (archive_version IN (1, 2, 3, 4)),
  history_included INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO matie_personal_transfers_next SELECT *,0 FROM matie_personal_transfers;
--> statement-breakpoint
DROP TABLE matie_personal_transfers;
--> statement-breakpoint
ALTER TABLE matie_personal_transfers_next RENAME TO matie_personal_transfers;
--> statement-breakpoint
CREATE UNIQUE INDEX matie_personal_pending_outbound ON matie_personal_transfers(direction)
  WHERE direction='outbound' AND state='prepared';
