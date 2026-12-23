CREATE TABLE matie_personal_chat_uploads (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL,
 sha256 TEXT NOT NULL,
 object_key TEXT NOT NULL UNIQUE,
 origin TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
