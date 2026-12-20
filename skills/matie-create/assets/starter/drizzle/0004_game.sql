CREATE TABLE matie_game_account (
 id TEXT PRIMARY KEY CHECK (id='personal'),
 version INTEGER NOT NULL DEFAULT 1,
 config_version INTEGER NOT NULL DEFAULT 0,
 config_json TEXT NOT NULL,
 coins INTEGER NOT NULL CHECK (coins>=0),
 fitness INTEGER NOT NULL DEFAULT 0,
 courage INTEGER NOT NULL DEFAULT 0,
 resourcefulness INTEGER NOT NULL DEFAULT 0,
 gear_misses INTEGER NOT NULL DEFAULT 0,
 supplies_day TEXT,
 last_mutation TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_game_trips (
 id TEXT PRIMARY KEY,
 request_key TEXT NOT NULL UNIQUE,
 request_json TEXT NOT NULL,
 rules_json TEXT NOT NULL,
 engine_version TEXT NOT NULL,
 seed TEXT NOT NULL,
 kind TEXT NOT NULL CHECK (kind IN ('ordinary','expedition')),
 state TEXT NOT NULL CHECK (state IN ('travelling','completed','exhausted')),
 bag_json TEXT NOT NULL,
 plan_json TEXT NOT NULL,
 departed_at TEXT NOT NULL,
 returns_at TEXT NOT NULL,
 completed_at TEXT,
 stamina REAL NOT NULL,
 processed_stops INTEGER NOT NULL DEFAULT 0,
 processed_windows INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX matie_game_one_active_trip ON matie_game_trips(state) WHERE state='travelling';
--> statement-breakpoint
CREATE INDEX matie_game_trip_history ON matie_game_trips(departed_at DESC,id);
--> statement-breakpoint
CREATE TABLE matie_game_events (
 id TEXT PRIMARY KEY,
 trip_id TEXT NOT NULL REFERENCES matie_game_trips(id),
 event_json TEXT NOT NULL,
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX matie_game_event_history ON matie_game_events(created_at DESC,id);
--> statement-breakpoint
CREATE TABLE matie_game_rewards (
 id TEXT PRIMARY KEY,
 trip_id TEXT REFERENCES matie_game_trips(id),
 window_index INTEGER NOT NULL DEFAULT 0,
 kind TEXT NOT NULL,
 item_id TEXT,
 venue_id TEXT,
 title TEXT NOT NULL,
 text TEXT NOT NULL,
 rarity TEXT NOT NULL DEFAULT 'ordinary',
 status TEXT NOT NULL DEFAULT 'ready',
 image_json TEXT,
 context_json TEXT,
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX matie_game_owned_item ON matie_game_rewards(item_id) WHERE item_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX matie_game_reward_history ON matie_game_rewards(created_at DESC,id);
--> statement-breakpoint
CREATE TABLE matie_game_source_cache (
 id TEXT PRIMARY KEY,
 value_json TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
