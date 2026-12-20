ALTER TABLE matie_game_rewards ADD COLUMN lease_token TEXT;
--> statement-breakpoint
ALTER TABLE matie_game_rewards ADD COLUMN lease_until INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE matie_game_rewards ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE matie_game_rewards ADD COLUMN error_code TEXT;
--> statement-breakpoint
ALTER TABLE matie_game_rewards ADD COLUMN error_message TEXT;
--> statement-breakpoint
ALTER TABLE matie_game_rewards ADD COLUMN updated_at TEXT;
--> statement-breakpoint
CREATE TABLE matie_game_media_settings (
 id TEXT PRIMARY KEY CHECK (id='personal'),
 version INTEGER NOT NULL DEFAULT 0,
 image_model_json TEXT,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_game_media_objects (
 key TEXT PRIMARY KEY,
 reward_id TEXT NOT NULL REFERENCES matie_game_rewards(id),
 lease_token TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
