CREATE TABLE matie_personal_client_keys (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, owner_id TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE, scope TEXT NOT NULL CHECK(scope IN ('taste','owner')),
 created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT
);
--> statement-breakpoint
CREATE INDEX matie_personal_client_keys_owner ON matie_personal_client_keys(owner_id,revoked_at,expires_at);
