import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { Discovery, TakeawayView } from "@matestable/matie-contracts/travel/takeaway";
import type { PersonalGameConfig } from "@matestable/matie-contracts/travel/personal-game";
import { MatestableContentClient } from "../content/client.ts";
import { emptyTakeaway, foodFlavours, takeawayGame, takeawayReward } from "../travel/takeaway-game.ts";
import type { PersonalDatabase, Statement } from "./database.ts";
import { PersonalGame, personalGameAvailable } from "./game.ts";
import { PersonalSettingsStore } from "./settings.ts";
import { personalTasteOwner, PersonalTasteStore } from "./taste-store.ts";

const guard = "EXISTS(SELECT 1 FROM matie_game_account WHERE id='personal' AND last_mutation=?)";

export async function personalTakeawayAvailable(db: PersonalDatabase) {
 const [row] = await db.all<{ count: number }>({ sql: `SELECT count(*) AS count FROM sqlite_master
  WHERE type='table' AND name IN ('matie_takeaway_state','matie_takeaway_dishes')` });
 return row?.count === 2;
}

export async function personalDishBook(db: PersonalDatabase) {
 const rows = await db.all<{ entry_json: string }>({ sql: "SELECT entry_json FROM matie_takeaway_dishes WHERE pet_id='personal'" });
 return rows.map(row => JSON.parse(row.entry_json) as Discovery).sort((a,b) => b.last - a.last);
}

export async function personalTakeaway(db: PersonalDatabase, owner: string, input: unknown, options: {
 now?: () => Date; content?: MatestableContentClient; signal?: AbortSignal; initialConfig?: PersonalGameConfig;
} = {}) {
 const [, ...ready] = await Promise.all([personalTasteOwner(db, owner), personalGameAvailable(db), personalTakeawayAvailable(db)]);
 if (!ready.every(Boolean)) throw new ApiError(503, "TAKEAWAY_STORAGE_REQUIRED", "Finish updating this Site’s Takeaway storage. Your saved game is safe.");
 const clock = options.now ?? (() => new Date());
 const readTable = () => Promise.all([
  db.all<{ coins: number; revision: number; version: number | null; state_json: string | null }>({
   sql: `SELECT a.coins,a.version AS revision,s.version,s.state_json FROM matie_game_account a
    LEFT JOIN matie_takeaway_state s ON s.pet_id=a.id WHERE a.id='personal'`,
  }), personalDishBook(db),
 ] as const);
 // Only a read-only request can reuse the first snapshot. A mutation must reread on every retry.
 const [settings, taste, visits, [last], initial] = await Promise.all([
  new PersonalSettingsStore(db, owner).read(), new PersonalTasteStore(db, owner).publicSections(),
  db.all<TakeawayView["visits"][number]>({ sql: `SELECT json_extract(s.value,'$.venue.id') AS id,
   json_extract(s.value,'$.venue.name') AS name, json_extract(s.value,'$.venue.city') AS city
   FROM matie_game_trips t, json_each(t.plan_json,'$.stops') s WHERE s.key<t.processed_stops
   ORDER BY t.departed_at DESC,s.key DESC LIMIT 24` }),
  db.all<{ departed_at: string }>({ sql: "SELECT departed_at FROM matie_game_trips ORDER BY departed_at DESC LIMIT 1" }),
  input === undefined ? readTable() : undefined,
 ]);
 const flavours = foodFlavours(taste, settings.character.personality, settings.character.name);
 let accountVersion: number | undefined;
 return takeawayGame({
  async read() {
   const [[row], book] = initial ?? await readTable();
   accountVersion = row?.revision;
   return { state: row?.state_json ? JSON.parse(row.state_json) : emptyTakeaway(), version: row?.version ?? 0,
    coins: row?.coins ?? 0, book, flavours, lastDeparture: last ? Date.parse(last.departed_at) : 0,
    visits: [...new Map(visits.map(v => [v.id,v])).values()] };
  },
  async lookup(choices) {
   const catalogue = options.content ?? new MatestableContentClient();
   return (await catalogue.call("matie_takeaway_dishes", { choices }, options.signal)).choices;
  },
  async commit(snapshot, changes, credit, receipt) {
   if (accountVersion === undefined) {
    await new PersonalGame(db, owner, clock, options.initialConfig).initialize();
    return false;
   }
   const mutation = randomUUID();
   const writes: Statement[] = [
    { sql: `UPDATE matie_game_account SET version=version+1,last_mutation=?,coins=coins+?,updated_at=?
      WHERE id='personal' AND version=? AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=?)
      AND coalesce((SELECT version FROM matie_takeaway_state WHERE pet_id='personal'),0)=?`,
      values: [mutation, credit, clock().toISOString(), accountVersion, owner, snapshot.version] },
    { sql: `INSERT INTO matie_takeaway_state(pet_id,version,state_json) SELECT 'personal',?,? WHERE ${guard}
      ON CONFLICT(pet_id) DO UPDATE SET version=excluded.version,state_json=excluded.state_json`,
      values: [snapshot.version + 1, JSON.stringify(snapshot.state), mutation] },
   ];
   for (const entry of changes) writes.push({
    sql: `INSERT INTO matie_takeaway_dishes(pet_id,shop_id,dish,entry_json) SELECT 'personal',?,?,? WHERE ${guard}
     ON CONFLICT(pet_id,shop_id,dish) DO UPDATE SET entry_json=excluded.entry_json`,
    values: [entry.shopId, entry.dish, JSON.stringify(entry), mutation],
   });
   const reward = receipt && takeawayReward(receipt, settings.character.avatar);
   if (reward) writes.push({
    sql: `INSERT INTO matie_game_rewards(id,kind,title,text,rarity,venue_id,created_at,context_json)
     SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,
    values: [reward.id, reward.kind, reward.title, reward.text, reward.rarity, reward.venue_id, reward.created_at, reward.context_json, mutation],
   });
   const [result] = await db.batch(writes);
   return result.changes === 1;
  },
 }, input, clock);
}
