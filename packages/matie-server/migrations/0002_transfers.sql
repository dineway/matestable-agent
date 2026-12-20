CREATE TABLE matie_personal_transfers (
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
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX matie_personal_pending_outbound ON matie_personal_transfers(direction)
  WHERE direction='outbound' AND state='prepared';
