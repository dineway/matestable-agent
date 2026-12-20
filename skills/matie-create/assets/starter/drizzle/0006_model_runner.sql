CREATE TABLE matie_model_pairs (
 token_hash TEXT PRIMARY KEY,
 code TEXT NOT NULL UNIQUE,
 owner_id TEXT NOT NULL,
 label TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','denied')),
 expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_model_runners (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL UNIQUE,
 owner_id TEXT NOT NULL,
 label TEXT NOT NULL,
 session_id TEXT,
 profile_id TEXT,
 profile_label TEXT,
 models_json TEXT NOT NULL DEFAULT '[]',
 available INTEGER NOT NULL DEFAULT 0,
 last_seen INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 completed_at TEXT,
 revoked_at TEXT
);
--> statement-breakpoint
CREATE TABLE matie_model_jobs (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 runner_id TEXT NOT NULL REFERENCES matie_model_runners(id),
 session_id TEXT NOT NULL,
 profile_id TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('taste','game')),
 model TEXT NOT NULL,
 request_json TEXT,
 reply TEXT NOT NULL DEFAULT '',
 sequence INTEGER NOT NULL DEFAULT 0,
 result_hash TEXT,
 lease_token TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','completed','failed','cancelled')),
 error_code TEXT,
 error_message TEXT,
 deadline INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX matie_model_queue ON matie_model_jobs(runner_id,session_id,state,deadline,created_at);
