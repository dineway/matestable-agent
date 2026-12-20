CREATE TABLE matie_chat_positions (
  reader_id TEXT NOT NULL,
  chat_id TEXT NOT NULL REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  message_id TEXT,
  paragraph INTEGER NOT NULL,
  PRIMARY KEY(reader_id, chat_id)
);
--> statement-breakpoint
CREATE TABLE matie_chat_seen (
  reader_id TEXT NOT NULL,
  chat_id TEXT NOT NULL REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  PRIMARY KEY(reader_id, chat_id, message_id)
);
