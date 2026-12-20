ALTER TABLE matie_personal_turns ADD COLUMN context_epoch TEXT;
--> statement-breakpoint
ALTER TABLE matie_personal_turns ADD COLUMN transcript_hash TEXT;
--> statement-breakpoint
CREATE TABLE matie_personal_handoffs (
  chat_id TEXT PRIMARY KEY REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
  epoch TEXT NOT NULL,
  cursor_json TEXT NOT NULL,
  entries_json TEXT NOT NULL DEFAULT '[]',
  source_seal TEXT NOT NULL,
  input_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ready','failed')),
  error_code TEXT,
  error_message TEXT,
  updated_at TEXT NOT NULL
);
