CREATE TABLE matie_personal_transcripts (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 source_origin TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 archived_at TEXT,
 body_json TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_transcript_messages (
 id TEXT PRIMARY KEY,
 transcript_id TEXT NOT NULL REFERENCES matie_personal_transcripts(id) ON DELETE CASCADE,
 sequence INTEGER NOT NULL,
 body_json TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX matie_original_messages ON matie_personal_transcript_messages(transcript_id,sequence);
--> statement-breakpoint
CREATE TABLE matie_personal_transcript_files (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL,
 sha256 TEXT NOT NULL,
 object_key TEXT NOT NULL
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
 archive_version INTEGER NOT NULL DEFAULT 1 CHECK (archive_version IN (1, 2, 3, 4, 5, 6)),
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
