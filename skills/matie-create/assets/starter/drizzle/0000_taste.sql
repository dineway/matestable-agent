CREATE TABLE matie_personal_instance (
  id TEXT PRIMARY KEY CHECK (id = 'personal'),
  owner_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  writable INTEGER NOT NULL DEFAULT 1,
  last_mutation TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_sources (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  url TEXT,
  direct INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_cabinets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_fields (
  id TEXT PRIMARY KEY,
  cabinet TEXT NOT NULL,
  label TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE(cabinet, label)
);
--> statement-breakpoint
CREATE TABLE matie_personal_memories (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES matie_personal_sources(id),
  category TEXT NOT NULL,
  text TEXT NOT NULL,
  basis TEXT NOT NULL CHECK (basis IN ('statement', 'inference')),
  cabinet_id TEXT,
  field_key TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  corrected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
--> statement-breakpoint
CREATE TABLE matie_personal_memory_revisions (
  memory_id TEXT NOT NULL REFERENCES matie_personal_memories(id),
  version INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(memory_id, version)
);
--> statement-breakpoint
CREATE TABLE matie_personal_public_taste (
  id TEXT PRIMARY KEY CHECK (id = 'personal'),
  entries_json TEXT NOT NULL DEFAULT '[]',
  edits_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX matie_personal_memories_field ON matie_personal_memories(field_key, deleted_at);
--> statement-breakpoint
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
--> statement-breakpoint
CREATE UNIQUE INDEX matie_personal_pending_outbound ON matie_personal_transfers(direction)
  WHERE direction='outbound' AND state='prepared';
--> statement-breakpoint
CREATE TABLE matie_personal_settings (
  id TEXT PRIMARY KEY CHECK (id = 'personal'),
  version INTEGER NOT NULL DEFAULT 1,
  character_json TEXT NOT NULL,
  model_json TEXT NOT NULL,
  showcase INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
