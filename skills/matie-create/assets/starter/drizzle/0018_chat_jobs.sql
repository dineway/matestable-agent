CREATE TABLE matie_personal_chat_jobs (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  chat_id TEXT NOT NULL REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','waiting','completed','failed','stopped','skipped','withdrawn')),
  lease_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  available_at INTEGER NOT NULL,
  partials_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX matie_personal_chat_job_order ON matie_personal_chat_jobs(chat_id,sequence);
--> statement-breakpoint
CREATE INDEX matie_personal_chat_job_due ON matie_personal_chat_jobs(state,available_at);
