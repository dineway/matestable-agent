import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { defaultPersonalGameConfig, personalGameConfigSchema, personalGameConfigChangeSchema, type PersonalGameConfig, type PersonalGameState, type PersonalGameShowcase } from "@matestable/matie-contracts/travel/personal-game";
import { collectedPins, venueMotif, bagCost, completionCoins, expeditionAvailable, LUCKY_ITEMS, luckyItem, tripDurationMs, type TravelRules } from "@matestable/matie-contracts/travel/catalog";
import type { TravelBag, TravelDiaryEntry, TravelEvent, TravelPlan, TravelReward, TravelState, TravelTrip } from "@matestable/matie-contracts/travel/types";
import { departureSchema, journeyPosition } from "../travel/journey.ts";
import { settleJourney, TRAVEL_ENGINE_VERSION, type SettlementTrip } from "../travel/settlement.ts";
import { travelGearFind, travelWindowFinds, virtualArrivalEvents, findContext, photoOpportunity } from "../travel/outcomes.ts";
import { personalTasteOwner } from "./taste-store.ts";
import { PersonalSettingsStore, personalCharacterSchema, defaultPersonalCharacter } from "./settings.ts";
import type { PersonalDatabase, SqlValue, Statement } from "./database.ts";
import { gameMediaProgress } from "./game-media.ts";

type Account = { version: number; config_version: number; config_json: string; coins: number; fitness: number; courage: number; resourcefulness: number; gear_misses: number; supplies_day: string };
type SavedTrip = { id: string; request_key: string; request_json: string; rules_json: string; engine_version: string; seed: string; kind: TravelBag["kind"]; state: SettlementTrip["state"]; bag_json: string; plan_json: string; departed_at: string; returns_at: string; completed_at: string | null; stamina: number; processed_stops: number; processed_windows: number };
type RewardRow = { id: string; trip_id: string | null; window_index: number; kind: TravelReward["kind"]; item_id: string | null; venue_id: string | null; title: string; text: string; rarity: TravelReward["rarity"]; status: TravelReward["status"]; image_json: string | null; context_json: string | null; created_at: string;
 attempts?: number; lease_token?: string | null; lease_until?: number; error_code?: string | null; error_message?: string | null };
export type GamePlanner = (input: { bag: TravelBag; seed: string; now: Date; config: PersonalGameConfig; fitness: number; courage: number; resourcefulness: number; visited: Set<string>; visitCounts?: Map<string, number> }) => Promise<TravelPlan>;
type RewardPage = { cursor?: string | null; kind?: string | null; tripId?: string; public?: boolean };
const ownerGuard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=?)";
const mutationGuard = "EXISTS(SELECT 1 FROM matie_game_account WHERE id='personal' AND last_mutation=?)";
const configOf = (account: Account) => personalGameConfigSchema.parse(JSON.parse(account.config_json));
const changed = () => new ApiError(409, "TRAVEL_CHANGED", "Your world changed while saving. Reload its progress before trying again.");
export async function personalGameAvailable(db: PersonalDatabase) {
 const [row] = await db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('matie_game_account','matie_game_trips','matie_game_events','matie_game_rewards','matie_game_source_cache')" });
 return row?.count === 5;
}
function insert(table: string, row: Record<string, SqlValue>, mutation: string): Statement {
 return { sql: `INSERT OR IGNORE INTO ${table}(${Object.keys(row).join(",")}) SELECT ${Object.keys(row).map(() => "?").join(",")} WHERE ${mutationGuard}`, values: [...Object.values(row), mutation] };
}

/** Game authority is local and separate from the Taste instance's writable/custody flag. */
export class PersonalGame {
 constructor(private db: PersonalDatabase, private ownerId: string, private now: () => Date = () => new Date(), private initialConfig: PersonalGameConfig = defaultPersonalGameConfig, private basePath = "/api/personal") {}

 async initialize(initial = this.initialConfig) {
  await this.ensureWorld(initial);
 }

 private async ensureWorld(initial: PersonalGameConfig) {
  const [, available] = await Promise.all([personalTasteOwner(this.db, this.ownerId), personalGameAvailable(this.db)]);
  if (!available) throw new ApiError(503, "TRAVEL_STORAGE_REQUIRED", "Ask Codex to finish updating this Site's game storage. Your existing data is kept.");
  const at = this.now().toISOString(), config = personalGameConfigSchema.parse(initial);
  const starters = LUCKY_ITEMS.filter(item => item.starter);
  const [ready] = await this.db.all<{ travelling: number }>({ sql: `SELECT EXISTS(SELECT 1 FROM matie_game_trips WHERE state='travelling') AS travelling
   FROM matie_game_account WHERE id='personal'
   AND (SELECT count(DISTINCT item_id) FROM matie_game_rewards WHERE kind='lucky-item' AND item_id IN (${starters.map(() => "?").join(",")}))=?
   AND (EXISTS (SELECT 1 FROM matie_game_rewards WHERE kind='lucky-item' AND item_id='warm-thermos')
    OR (SELECT count(*) FROM matie_game_trips WHERE kind='ordinary' AND state='completed')<json_extract(config_json,'$.rules.expeditionUnlockTrips'))`,
   values: [...starters.map(item => item.id), starters.length] });
  if (ready) return Boolean(ready.travelling);
  const thermos = luckyItem("warm-thermos")!;
  await this.db.batch([
   { sql: `INSERT OR IGNORE INTO matie_game_account(id,config_json,coins,supplies_day,created_at,updated_at) SELECT 'personal',?,?,?,?,? WHERE ${ownerGuard}`,
    values: [JSON.stringify(config), config.rules.starterCoins, at.slice(0, 10), at, at, this.ownerId] },
   ...starters.map(item => ({ sql: `INSERT OR IGNORE INTO matie_game_rewards(id,kind,item_id,title,text,created_at) SELECT ?,'lucky-item',?,?,?,? WHERE ${ownerGuard}`,
    values: [`starter:${item.id}`, item.id, item.name, item.effect, at, this.ownerId] })),
   { sql: `INSERT OR IGNORE INTO matie_game_rewards(id,kind,item_id,title,text,created_at)
     SELECT 'milestone:warm-thermos','lucky-item',?,?,?,? FROM matie_game_account WHERE id='personal' AND ${ownerGuard}
     AND (SELECT count(*) FROM matie_game_trips WHERE kind='ordinary' AND state='completed')>=json_extract(config_json,'$.rules.expeditionUnlockTrips')`,
    values: [thermos.id, thermos.name, thermos.effect, at, this.ownerId] },
  ]);
  // The world was updated. Check for a journey again under the new state.
  return true;
 }

 private async account() {
  const [account] = await this.db.all<Account>({ sql: "SELECT * FROM matie_game_account WHERE id='personal'" });
  if (!account) throw new ApiError(409, "TRAVEL_NOT_READY", "Open your personal Playground to create this world.");
  return account;
 }

 private async progress() {
  const [trips, rewards, events, visits] = await Promise.all([
   this.db.all<{ kind: string; count: number }>({ sql: "SELECT kind,count(*) AS count FROM matie_game_trips WHERE state='completed' GROUP BY kind" }),
   this.db.all<{ kind: string; item_id: string | null; count: number; opportunities: number }>({ sql: "SELECT kind,item_id,count(*) AS count, sum(CASE WHEN kind='diary' THEN json_extract(context_json,'$.photoOpportunity') ELSE 0 END) AS opportunities FROM matie_game_rewards WHERE id NOT LIKE 'takeaway:%' GROUP BY kind,item_id" }),
   this.db.all<{ kind: string; count: number }>({ sql: "SELECT json_extract(event_json,'$.kind') AS kind,count(*) AS count FROM matie_game_events GROUP BY kind" }),
   this.db.all<{ id: string; count: number }>({ sql: "SELECT json_extract(stop.value,'$.venue.id') AS id, count(*) AS count FROM matie_game_trips trip,json_each(trip.plan_json,'$.stops') stop WHERE cast(stop.key AS integer)<trip.processed_stops GROUP BY 1" }),
  ]);
  const count = (rows: { kind: string; count: number }[], kind: string) => rows.find(row => row.kind === kind)?.count ?? 0;
  return { ordinaryTrips: count(trips, "ordinary"), expeditions: count(trips, "expedition"), diaries: count(rewards, "diary"), collectibles: count(rewards, "collectible"),
   photos: count(rewards, "photo"), photoWindows: rewards.find(r => r.kind === "diary")?.opportunities ?? 0, companions: count(events, "companion"), weatherEvents: count(events, "weather"), visited: new Set(visits.map(visit => visit.id)), visitCounts: new Map(visits.map(visit => [visit.id, visit.count])), venues: visits.length,
   ownedItems: rewards.filter(reward => reward.kind === "lucky-item").map(reward => reward.item_id!) };
 }

 async packingOptions() {
  await personalTasteOwner(this.db, this.ownerId);
  const [account, { visited }] = await Promise.all([this.account(), this.progress()]);
  return { city: configOf(account).city, visited };
 }

 async configure(input: unknown) {
  await personalTasteOwner(this.db, this.ownerId);
  const parsed = personalGameConfigChangeSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "TRAVEL_CONFIG_INVALID", "Review the city, showcase setting and game rules.");
  const { version, ...config } = parsed.data;
  if (!await personalGameAvailable(this.db)) throw new ApiError(503, "TRAVEL_STORAGE_REQUIRED", "Ask Codex to finish updating this Site's game storage. Your existing data is kept.");
  const [existing] = await this.db.all<Account>({ sql: "SELECT * FROM matie_game_account WHERE id='personal'" });
  if (!existing && version !== 0) throw changed();
  await this.initialize(config);
  const account = await this.account();
  if (account.config_version !== version) throw changed();
  const result = await this.db.batch([{ sql: `UPDATE matie_game_account SET config_json=?,config_version=config_version+1,version=version+1,updated_at=? WHERE id='personal' AND config_version=? AND ${ownerGuard}`,
   values: [JSON.stringify(config), this.now().toISOString(), version, this.ownerId] }]);
  if (result[0].changes !== 1) throw changed();
  return { ...config, version: version + 1 };
 }

 async open() {
  await this.initialize(); await this.settleInitialized();
  for (let attempt = 0; attempt < 3; attempt++) {
   const account = await this.account(), day = this.now().toISOString().slice(0, 10);
   if (account.supplies_day >= day) return this.readState();
   const result = await this.db.batch([{ sql: `UPDATE matie_game_account SET coins=coins+?,supplies_day=?,version=version+1,updated_at=? WHERE id='personal' AND version=? AND supplies_day<? AND ${ownerGuard}`,
    values: [configOf(account).rules.dailyCoins, day, this.now().toISOString(), account.version, day, this.ownerId] }]);
   if (result[0].changes === 1) return this.readState();
  }
  throw changed();
 }

 async start(input: unknown, planner: GamePlanner, validate?: (plan: TravelPlan) => Promise<void>, maxCoins = Infinity) {
  await this.initialize(); await this.settleInitialized();
  const parsed = departureSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "TRAVEL_BAG_INVALID", "Choose food, an available travel budget and one lucky item.");
  const { requestKey, ...bag } = parsed.data, request = JSON.stringify(bag);
  const replay = async () => {
   const [existing] = await this.db.all<SavedTrip>({ sql: "SELECT * FROM matie_game_trips WHERE request_key=?", values: [requestKey] });
   if (existing && existing.request_json !== request) throw new ApiError(409, "TRAVEL_REQUEST_CHANGED", "This departure request has changed. Prepare a new bag.");
   return existing;
  };
  const prior = await replay(); if (prior) return { tripId: prior.id };
  const initial = await this.account(), config = configOf(initial), progress = await this.progress();
  if (bagCost(bag, config.rules) > maxCoins) throw new ApiError(409, "TRAVEL_SCHEDULE_BUDGET", "The trip exceeds the approved coin limit.");
  if (!config.city) throw new ApiError(409, "TRAVEL_CITY_REQUIRED", "Choose a city for your virtual world before departing.");
  const validateBag = async (account: Account) => {
   if ((await this.db.all({ sql: "SELECT id FROM matie_game_trips WHERE state='travelling'" })).length) throw new ApiError(409, "TRAVEL_ALREADY_AWAY", "Matie is already travelling. Open Trips status.");
   if (!progress.ownedItems.includes(bag.luckyItem)) throw new ApiError(409, "TRAVEL_ITEM_LOCKED", "Find this lucky item before packing it.");
   if (bag.kind === "ordinary" && luckyItem(bag.luckyItem)?.expeditionOnly) throw new ApiError(400, "TRAVEL_ITEM_NOT_APPLICABLE", "Choose an ordinary-trip lucky item.");
   if (bag.kind === "expedition" && !expeditionAvailable(progress, config.rules)) throw new ApiError(409, "TRAVEL_EXPEDITION_LOCKED", "Complete the required ordinary trips and find Warm Thermos first.");
   if (account.coins < bagCost(bag, config.rules)) throw new ApiError(409, "TRAVEL_INSUFFICIENT_COINS", "There are not enough coins for this bag. Pack a smaller bag or return for daily supplies.");
  };
  const validateOrReplay = async (account: Account) => {
   try { await validateBag(account); return undefined; }
   catch (error) { const saved = await replay(); if (saved) return saved; throw error; }
  };
  const initialReplay = await validateOrReplay(initial); if (initialReplay) return { tripId: initialReplay.id };
  const seed = randomUUID(), plannedAt = this.now();
  const plan = await planner({ bag, seed, now: plannedAt, config, fitness: initial.fitness, courage: initial.courage, resourcefulness: initial.resourcefulness, visited: progress.visited, visitCounts: progress.visitCounts });
  if (!plan.stops.length || plan.stops.length > 4 || !Number.isFinite(Date.parse(plan.returnsAt)) || Date.parse(plan.departedAt) !== plannedAt.getTime()
   || Math.abs(Date.parse(plan.returnsAt) - plannedAt.getTime() - tripDurationMs(bag.kind, bag.food, config.rules)) >= 1 || JSON.stringify(plan).length > 1_000_000)
   throw new ApiError(503, "TRAVEL_PLAN_UNAVAILABLE", "This journey could not be prepared. Nothing has been spent.");
  await validate?.(plan);
  const accepted = this.now(), shift = accepted.getTime() - plannedAt.getTime(), shiftAt = (value: string) => new Date(Date.parse(value) + shift).toISOString();
  const frozen = { ...plan, completionCoins: completionCoins(bag, config.rules), departedAt: shiftAt(plan.departedAt), returningAt: shiftAt(plan.returningAt), returnsAt: shiftAt(plan.returnsAt),
   stops: plan.stops.map(stop => ({ ...stop, arrivalAt: shiftAt(stop.arrivalAt), leaveAt: shiftAt(stop.leaveAt) })) };
  const retried = await replay(); if (retried) return { tripId: retried.id };
  const current = await this.account();
  if (current.config_version !== initial.config_version) throw new ApiError(409, "TRAVEL_CONFIG_CHANGED", "The world rules changed while preparing. Try again with the current rules.");
  const lateReplay = await validateOrReplay(current); if (lateReplay) return { tripId: lateReplay.id };
  const mutation = randomUUID(), tripId = randomUUID();
  const result = await this.db.batch([
   { sql: `UPDATE matie_game_account SET coins=coins-?,version=version+1,last_mutation=?,updated_at=? WHERE id='personal' AND version=? AND coins>=? AND ${ownerGuard} AND NOT EXISTS(SELECT 1 FROM matie_game_trips WHERE state='travelling' OR request_key=?)`,
    values: [bagCost(bag, config.rules), mutation, accepted.toISOString(), current.version, bagCost(bag, config.rules), this.ownerId, requestKey] },
   insert("matie_game_trips", { id: tripId, request_key: requestKey, request_json: request, rules_json: JSON.stringify(config.rules), engine_version: TRAVEL_ENGINE_VERSION, seed, kind: bag.kind, state: "travelling",
    bag_json: request, plan_json: JSON.stringify(frozen), departed_at: frozen.departedAt, returns_at: frozen.returnsAt, stamina: frozen.startingStamina }, mutation),
  ]);
  if (result[0].changes !== 1) { const saved = await replay(); if (saved) return { tripId: saved.id }; throw changed(); }
  return { tripId };
 }

 async settle() {
  await personalTasteOwner(this.db, this.ownerId);
  if (!await personalGameAvailable(this.db)) throw new ApiError(503, "TRAVEL_STORAGE_REQUIRED", "Ask Codex to finish updating this Site's game storage. Your existing data is kept.");
  return this.settleInitialized();
 }

 private async settleInitialized() {
  for (let attempt = 0; attempt < 3; attempt++) {
   const [account] = await this.db.all<Account>({ sql: `SELECT * FROM matie_game_account WHERE id='personal'
    AND EXISTS(SELECT 1 FROM matie_game_trips WHERE state='travelling')` });
   if (!account) return;
   const [saved] = await this.db.all<SavedTrip>({ sql: "SELECT * FROM matie_game_trips WHERE state='travelling'" });
   if (!saved) return;
   if (saved.engine_version !== TRAVEL_ENGINE_VERSION) throw new ApiError(426, "TRAVEL_ENGINE_UNSUPPORTED", "Install a compatible Matie server to finish this saved journey. Its progress has not been changed.");
   const plan: TravelPlan = JSON.parse(saved.plan_json), bag: TravelBag = JSON.parse(saved.bag_json), rules: TravelRules = JSON.parse(saved.rules_json);
   const state: SettlementTrip = { state: saved.state, stamina: saved.stamina, processedStops: saved.processed_stops, processedWindows: saved.processed_windows, completedAt: saved.completed_at };
   const [progress, priorEvents, priorRewards] = await Promise.all([
    this.progress(),
    this.db.all<{ event_json: string }>({ sql: "SELECT event_json FROM matie_game_events ORDER BY created_at" }),
    this.db.all<{ id: string }>({ sql: "SELECT id FROM matie_game_rewards WHERE trip_id=?", values: [saved.id] }),
   ]);
   const mutation = randomUUID(), statements: Statement[] = [], events = new Map<string, TravelEvent>();
   for (const row of priorEvents) { const event: TravelEvent = JSON.parse(row.event_json); events.set(event.id, event); }
   const knownRewards = new Set(priorRewards.map(row => row.id));
   await settleJourney(state, plan, bag, this.now(), {
    persist: async () => {},
    arrived: async index => {
     const stop = plan.stops[index]; progress.visited.add(stop.venue.id); progress.venues = progress.visited.size;
     const familiar = [...events.values()].filter(event => event.companion?.virtual && event.at < stop.arrivalAt).sort((a, b) => a.at.localeCompare(b.at));
     for (const event of virtualArrivalEvents(saved.id, plan, bag, saved.seed, index, familiar, rules.expeditionHoursPerFood * 3_600_000)) {
      if (events.has(event.id)) continue; events.set(event.id, event);
      if (event.kind === "companion") progress.companions++; if (event.kind === "weather") progress.weatherEvents++;
      statements.push(insert("matie_game_events", { id: event.id, trip_id: saved.id, event_json: JSON.stringify(event), created_at: event.at }, mutation));
     }
    },
    completed: async (growth, exhausted) => {
     account.coins += growth.coins; account.fitness += growth.fitness; account.courage += growth.courage; account.resourcefulness += growth.resourcefulness;
     if (!exhausted) { if (bag.kind === "ordinary") progress.ordinaryTrips++; else progress.expeditions++; }
    },
    window: async (window, stops, at) => {
     if (!stops.length) return;
     const recent = [...events.values()].filter(event => event.id.startsWith(saved.id + ":"));
     const add = (kind: TravelReward["kind"], title: string, text: string, pending: boolean, rarity: TravelReward["rarity"], itemId: string | null, stopIndex = stops.at(-1)!) => {
      const id = saved.id + ":" + window + ":" + kind; if (knownRewards.has(id)) return; knownRewards.add(id);
      const venue = plan.stops[stopIndex].venue;
      const details = findContext(plan, bag, stops, at, recent, kind, stopIndex, progress.photos);
      if (kind === "photo") progress.photos++;
      if (kind === "diary" && photoOpportunity(plan, stops)) progress.photoWindows++;
      statements.push(insert("matie_game_rewards", { id, trip_id: saved.id, window_index: window, kind, item_id: itemId, venue_id: venue.id, title, text, rarity,
       status: pending ? "pending" : "ready", context_json: JSON.stringify(pending ? details : {motif: venueMotif(venue), venues: [{id: venue.id, name: venue.name, city: venue.city, cityName: venue.cityName, href: venue.href, cuisine: venue.cuisine, specialties: venue.specialties}], visit: plan.stops[stopIndex].visit }), created_at: at }, mutation));
      if (kind === "diary") progress.diaries++; if (kind === "collectible") progress.collectibles++; if (itemId) progress.ownedItems.push(itemId);
     };
     for (const reward of travelWindowFinds(plan, bag, saved.seed, window, stops, progress)) add(reward.kind, reward.title, reward.text, reward.pending, reward.rarity, reward.itemId, reward.stopIndex);
     const gear = travelGearFind(saved.seed, window, progress, account.gear_misses, rules); account.gear_misses = gear.misses;
     if (gear.item) add("lucky-item", gear.item.name, gear.item.effect, false, "ordinary", gear.item.id);
    },
   }, rules);
   if (state.processedStops === saved.processed_stops && state.processedWindows === saved.processed_windows && state.state === saved.state) return;
   const result = await this.db.batch([
    { sql: `UPDATE matie_game_account SET version=version+1,last_mutation=?,coins=?,fitness=?,courage=?,resourcefulness=?,gear_misses=?,updated_at=? WHERE id='personal' AND version=? AND ${ownerGuard}`,
     values: [mutation, account.coins, account.fitness, account.courage, account.resourcefulness, account.gear_misses, this.now().toISOString(), account.version, this.ownerId] },
    { sql: `UPDATE matie_game_trips SET state=?,stamina=?,processed_stops=?,processed_windows=?,completed_at=? WHERE id=? AND ${mutationGuard}`,
     values: [state.state, state.stamina, state.processedStops, state.processedWindows, state.completedAt, saved.id, mutation] },
    ...statements,
   ]);
   if (result[0].changes === 1) return;
  }
  throw changed();
 }

 async trip(id: string): Promise<TravelTrip> {
  await personalTasteOwner(this.db, this.ownerId);
  const [row] = await this.db.all<SavedTrip>({ sql: "SELECT * FROM matie_game_trips WHERE id=?", values: [id] });
  if (!row) throw new ApiError(404, "TRAVEL_TRIP_NOT_FOUND", "This journey is unavailable.");
  const plan: TravelPlan = JSON.parse(row.plan_json), position = journeyPosition(plan, row.completed_at ? Date.parse(row.completed_at) : this.now().getTime());
  const events = await this.db.all<{ event_json: string }>({ sql: "SELECT event_json FROM matie_game_events WHERE trip_id=? ORDER BY created_at,id", values: [id] });
  return { id, kind: row.kind, stage: row.state === "travelling" ? position.stage : row.state, plan, bag: JSON.parse(row.bag_json), completedAt: row.completed_at,
   rules: JSON.parse(row.rules_json), engineVersion: row.engine_version,
   stamina: row.stamina, events: events.map(event => JSON.parse(event.event_json)), progress: row.state === "completed" ? 1 : position.progress, currentStop: position.currentStop, visitedStops: row.processed_stops };
 }

 async rewards(options: RewardPage = {}) {
  if (options.public) {
   await this.requireShowcase();
   if (options.tripId) throw new ApiError(403, "TRAVEL_PRIVATE_TRIP", "Trip history belongs to this world's owner.");
  } else await personalTasteOwner(this.db, this.ownerId);
  return this.readRewards(options);
 }

 private async readRewards(options: RewardPage) {
  const clauses: string[] = [], values: SqlValue[] = [];
  let publicDate = "", publicOffset = 0;
  if (options.public || options.kind === "collection") clauses.push("kind IN ('lucky-item','specialty','collectible')");
  if (options.kind && options.kind !== "collection") {
   if (!["diary", "photo", "postcard", "specialty", "collectible", "lucky-item"].includes(options.kind)) throw new ApiError(400, "TRAVEL_KIND_INVALID", "Choose a travel collection.");
   clauses.push("kind=?"); values.push(options.kind);
  }
  if (options.tripId) { clauses.push("trip_id=?"); values.push(options.tripId); }
  if (options.cursor) {
   let cursor; try { cursor = JSON.parse(Buffer.from(options.cursor, "base64url").toString()); } catch {}
   if (options.cursor.length > 600 || !Array.isArray(cursor) || cursor.length !== 2 || typeof cursor[0] !== "string" || cursor[0].length > 100
    || (options.public ? !Number.isSafeInteger(cursor[1]) || cursor[1] < 0 || cursor[1] > 10_000 : typeof cursor[1] !== "string" || cursor[1].length > 150))
    throw new ApiError(400, "TRAVEL_CURSOR_INVALID", "Reload this collection to continue.");
   if (options.public) { publicDate = cursor[0]; publicOffset = cursor[1]; clauses.push("created_at<=?"); values.push(publicDate); }
   else { clauses.push("(created_at<? OR (created_at=? AND id<?))"); values.push(cursor[0], cursor[0], cursor[1]); }
  }
  const rows = await this.db.all<RewardRow>({ sql: `SELECT * FROM matie_game_rewards${clauses.length ? ` WHERE ${clauses.join(" AND ")}` : ""} ORDER BY created_at DESC,id DESC LIMIT 61 OFFSET ?`, values: [...values, publicOffset] });
  const items = rows.slice(0, 60).map(row => this.rewardView(row, Boolean(options.public)));
  const last = rows[59], continuation = last ? [last.created_at, options.public ? rows.slice(0, 60).filter(row => row.created_at === last.created_at).length + (publicDate === last.created_at ? publicOffset : 0) : last.id] : null;
  const pins = options.kind === "collectible" && !options.public && !options.tripId
   ? collectedPins(await this.db.all<{ title: string; motif: string | null }>({ sql: "SELECT DISTINCT title, json_extract(context_json, '$.motif') AS motif FROM matie_game_rewards WHERE kind='collectible'" })) : undefined;
  return { items, ...(pins ? { pins } : {}), cursor: rows.length > 60 ? Buffer.from(JSON.stringify(continuation)).toString("base64url") : null };
 }

 private rewardView(row: RewardRow, isPublic: boolean): TravelReward {
  if (isPublic) return { id: createHash("sha256").update(row.id).digest("hex").slice(0, 24), kind: row.kind, title: row.title,
   text: row.kind === "lucky-item" ? row.text : "A keepsake from Matie's virtual travels.", tripId: null, venueId: null, itemId: row.item_id,
   rarity: row.rarity, status: "ready", image: null, createdAt: row.created_at };
  const stored = row.image_json ? JSON.parse(row.image_json) : null;
  const processing = row.attempts === undefined ? undefined : gameMediaProgress({ status: row.status, attempts: row.attempts, lease_token: row.lease_token ?? null,
   lease_until: row.lease_until ?? 0, error_code: row.error_code ?? null, error_message: row.error_message ?? null }, this.now().getTime());
  const reward: TravelReward = { id: row.id, kind: row.kind, title: row.title, text: row.text, tripId: row.trip_id, venueId: row.venue_id, itemId: row.item_id,
   rarity: row.rarity, status: processing?.state === "failed" ? "failed" : row.status,
   image: stored?.storageKey ? { src: `${this.basePath.replace(/\/$/, "")}/travel/media/${encodeURIComponent(row.id)}`, alt: row.title } : stored,
   createdAt: row.created_at, ...(processing ? { processing } : {}) };
  if (row.context_json) {
   const context = JSON.parse(row.context_json), venue = context.venues?.find((venue: { id: string }) => venue.id === row.venue_id) ?? context.venues?.at(-1);
   if (context.takeaway) {
    reward.venueName = context.shop;
    reward.venueHref = context.href;
    reward.diaryPreview = { motif: context.motif, venueImage: null, character: context.character ?? null,
    portrait: context.takeaway === "portrait" ? { dish: context.dish } : undefined };
   }
   if (venue) { reward.venueName = venue.name; reward.venueHref = venue.href; reward.diaryPreview = { city: venue.city, cityName: venue.cityName, visit: context.visit ?? context.moments?.find((entry: { place: string }) => entry.place === venue.name)?.visit, motif: venueMotif({ ...venue, specialties: venue.specialties ?? [] }), venueImage: venue.image ?? null, character: context.character ?? null }; }
  }
  return reward;
 }

 async diary(id: string): Promise<TravelDiaryEntry> {
  const [trip, rewards] = await Promise.all([this.trip(id), this.rewards({ tripId: id })]);
  return { trip, rewards: rewards.items, serverTime: this.now().toISOString() };
 }

 async state(): Promise<PersonalGameState> {
  if (await this.ensureWorld(this.initialConfig)) await this.settleInitialized();
  return this.readState();
 }

 private async readState(): Promise<PersonalGameState> {
  type RecentTrip = Pick<SavedTrip, "id" | "kind" | "state" | "departed_at" | "completed_at"> & {
   place: string | null; thumbnail: string | null; city: string | null; cityName: string | null;
  };
  const [account, progress, { settings }, trips, rewards, events] = await Promise.all([
   this.account(), this.progress(), new PersonalSettingsStore(this.db, this.ownerId).workspace(),
   this.db.all<RecentTrip>({ sql: `SELECT id,kind,state,departed_at,completed_at,json_extract(plan_json,'$.home.city') AS city,
    json_extract(plan_json,'$.home.cityName') AS cityName,json_extract(plan_json,'$.stops[0].venue.name') AS place,
    json_extract(plan_json,'$.stops[0].venue.image') AS thumbnail FROM matie_game_trips ORDER BY departed_at DESC,id DESC LIMIT 20` }),
   this.readRewards({}),
   this.db.all<{ event_json: string; trip_id: string }>({ sql: "SELECT event_json,trip_id FROM matie_game_events ORDER BY created_at DESC,id DESC LIMIT 8" }),
  ]);
  const config = configOf(account);
  const active = trips.find(trip => trip.state === "travelling"), activeTrip = active ? await this.trip(active.id) : null;
  const home = activeTrip?.plan.home ?? trips[0];
  const cityName = home && home.city === config.city ? home.cityName :
   config.city?.replaceAll("-", " ").replace(/\b[a-z]/g, initial => initial.toUpperCase()) ?? null;
  return { owner: true, authority: "personal", name: settings.character.name, city: config.city, cityName,
   status: !activeTrip ? "at-home" : activeTrip.stage === "returning" ? "returning" : "away", coins: account.coins, rules: config.rules, config: { ...config, version: account.config_version },
   dailySupplies: { amount: config.rules.dailyCoins, receivedToday: account.supplies_day >= this.now().toISOString().slice(0, 10) },
   growth: { fitness: account.fitness, courage: account.courage, resourcefulness: account.resourcefulness, trips: progress.ordinaryTrips + progress.expeditions },
   expeditionUnlocked: expeditionAvailable(progress, config.rules), ownedItems: progress.ownedItems, activeTrip,
   history: trips.filter(trip => trip.completed_at).map(trip => {
    return { id: trip.id, kind: trip.kind, departedAt: trip.departed_at, completedAt: trip.completed_at!,
     place: trip.place ?? undefined, thumbnail: trip.thumbnail ? JSON.parse(trip.thumbnail) : null };
   }),
   recentEvents: events.map(row => ({ ...JSON.parse(row.event_json), tripId: row.trip_id })), rewards: rewards.items, rewardCursor: rewards.cursor,
   unavailableReason: config.city ? undefined : "Choose a city for your virtual world.", serverTime: this.now().toISOString() };
 }

 private async requireShowcase() {
  if (!await personalGameAvailable(this.db)) throw new ApiError(404, "TRAVEL_SHOWCASE_UNAVAILABLE", "This world is private.");
  const [account] = await this.db.all<Account>({ sql: "SELECT * FROM matie_game_account WHERE id='personal'" });
  if (!account || !configOf(account).showcase) throw new ApiError(404, "TRAVEL_SHOWCASE_UNAVAILABLE", "This world is private.");
 }

 async showcase(options: { cursor?: string | null; kind?: string | null } = {}): Promise<PersonalGameShowcase> {
  await this.requireShowcase();
  const [settings] = await this.db.all<{ character_json: string }>({ sql: "SELECT character_json FROM matie_personal_settings WHERE id='personal'" });
  const [active] = await this.db.all<SavedTrip>({ sql: "SELECT * FROM matie_game_trips WHERE state='travelling'" });
  const position = active ? journeyPosition(JSON.parse(active.plan_json), this.now().getTime()) : null;
  const rewards = await this.rewards({ ...options, public: true });
  const character = settings ? personalCharacterSchema.parse(JSON.parse(settings.character_json)) : defaultPersonalCharacter;
  return { owner: false, name: character.name, avatar: character.avatar, city: null, cityName: null,
   status: !position || position.stage === "completed" ? "at-home" : position.stage === "returning" ? "returning" : "away",
   rewards: rewards.items, rewardCursor: rewards.cursor, serverTime: this.now().toISOString() };
 }
}
