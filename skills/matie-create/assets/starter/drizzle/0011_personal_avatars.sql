CREATE TABLE matie_personal_avatars (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('upload','illustration')),
 object_key TEXT NOT NULL UNIQUE,
 image_json TEXT NOT NULL,
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_personal_avatar_job (
 id TEXT PRIMARY KEY CHECK(id='personal'),
 theme TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('running','ready','failed','cancelled')),
 lease_token TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 avatar_id TEXT,
 error_message TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
