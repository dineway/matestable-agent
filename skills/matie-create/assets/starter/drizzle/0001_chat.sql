CREATE TABLE matie_personal_chats (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_turns (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  chat_id TEXT NOT NULL REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('running','completed','failed','interrupted')),
  error_code TEXT,
  error_message TEXT,
  model TEXT NOT NULL,
  model_mode TEXT NOT NULL,
  taste_hash TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  lease_until INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX matie_personal_running_chat ON matie_personal_turns(chat_id) WHERE status='running';
--> statement-breakpoint
CREATE INDEX matie_personal_chat_history ON matie_personal_turns(chat_id,sequence);
