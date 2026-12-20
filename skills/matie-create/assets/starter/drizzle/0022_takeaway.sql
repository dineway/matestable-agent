CREATE TABLE matie_takeaway_state (
 pet_id TEXT PRIMARY KEY NOT NULL REFERENCES matie_game_account(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 state_json TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE matie_takeaway_dishes (
 pet_id TEXT NOT NULL REFERENCES matie_takeaway_state(pet_id) ON DELETE CASCADE,
 shop_id TEXT NOT NULL,
 dish TEXT NOT NULL,
 entry_json TEXT NOT NULL,
 PRIMARY KEY(pet_id,shop_id,dish)
);
