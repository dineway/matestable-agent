CREATE TABLE matie_personal_chat_preferences (
  chat_id TEXT PRIMARY KEY REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0,
  pinned_at TEXT,
  archived_at TEXT
);
