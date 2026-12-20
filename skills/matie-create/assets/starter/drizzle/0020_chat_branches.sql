CREATE TABLE matie_personal_branches (
 chat_id TEXT NOT NULL REFERENCES matie_personal_chats(id) ON DELETE CASCADE,
 table_name TEXT NOT NULL,
 record_key TEXT NOT NULL,
 payload_json TEXT NOT NULL,
 PRIMARY KEY(chat_id,table_name,record_key)
);
--> statement-breakpoint
CREATE VIEW matie_personal_visible_turns AS SELECT t.* FROM matie_personal_turns t
 WHERE NOT EXISTS (SELECT 1 FROM matie_personal_branches b WHERE b.chat_id=t.chat_id AND b.table_name='branch_hidden' AND b.record_key=t.id);
--> statement-breakpoint
CREATE VIEW matie_personal_visible_jobs AS SELECT j.* FROM matie_personal_chat_jobs j
 WHERE NOT EXISTS (SELECT 1 FROM matie_personal_branches b WHERE b.chat_id=j.chat_id AND b.table_name='branch_hidden' AND b.record_key=j.id);
