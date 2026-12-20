CREATE TABLE matie_personal_avatar_objects (
 object_key TEXT PRIMARY KEY,
 lease_until INTEGER NOT NULL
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
  archive_version INTEGER NOT NULL DEFAULT 1 CHECK (archive_version IN (1, 2, 3, 4, 5)),
  history_included INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO matie_personal_transfers_next SELECT * FROM matie_personal_transfers;
--> statement-breakpoint
DROP TABLE matie_personal_transfers;
--> statement-breakpoint
ALTER TABLE matie_personal_transfers_next RENAME TO matie_personal_transfers;
--> statement-breakpoint
CREATE UNIQUE INDEX matie_personal_pending_outbound ON matie_personal_transfers(direction)
  WHERE direction='outbound' AND state='prepared';
