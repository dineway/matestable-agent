CREATE TABLE matie_personal_hosted_chat_grants (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT
);
--> statement-breakpoint
CREATE INDEX matie_hosted_chat_grants_owner ON matie_personal_hosted_chat_grants(owner_id, expires_at);
