import assert from "node:assert/strict";
import test from "node:test";
import { PersonalGame, type GamePlanner } from "@matestable/matie-server-sdk/game";
import { start, bag, planner, fixture } from "./helpers/personal-game.ts";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { defaultPersonalGameConfig } from "@matestable/matie-contracts/travel/personal-game";

test("owner deployment defaults seed a world once and invalid initial configuration creates nothing", async () => {
 const f = await personalMatieFixture();
 try {
  const defaults = { ...defaultPersonalGameConfig, city: "sydney", rules: { ...defaultPersonalGameConfig.rules, starterCoins: 300 } };
  const game = new PersonalGame(f.db, "site-owner", () => start, defaults);
  await assert.rejects(game.configure({ ...defaults, version: 9 }), { code: "TRAVEL_CHANGED" });
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_account").get()!.n, 0);
  await assert.rejects(game.configure({ ...defaults, version: 0, unexpected: true }), { code: "TRAVEL_CONFIG_INVALID" });
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_account").get()!.n, 0);
  const state = await game.state(); assert.equal(state.coins, 300);
  await game.configure({ ...state.config, rules: { ...state.rules, starterCoins: 900 } });
  assert.equal((await new PersonalGame(f.db, "site-owner").state()).coins, 300);
 } finally { f.sqlite.close(); }
});

test("browsing a ready personal game does not issue writes, and still restores missing starter gear", async () => {
 const f = await fixture();
 try {
  await f.game.state();
  const batch = f.db.batch.bind(f.db);
  let writes = 0;
  f.db.batch = async statements => { writes++; return batch(statements); };
  assert.equal((await f.game.state()).coins, 120);
  assert.equal(writes, 0);
  f.sqlite.prepare("DELETE FROM matie_game_rewards WHERE item_id='pocket-compass'").run();
  const state = await f.game.state();
  assert.equal(writes, 1);
  assert.ok(state.ownedItems?.includes("pocket-compass"));
  assert.equal(state.coins, 120);
 } finally { f.sqlite.close(); }
});

test("personal departure spends once and replays the same saved trip without asking for new content", async () => {
 const f = await fixture();
 try {
  assert.equal((await f.game.state()).coins, 120);
  const input = bag(), first = await f.game.start(input, planner);
  assert.equal((await f.game.state()).coins, 106);
  assert.deepEqual(await f.game.start(input, async () => { throw new Error("Replays must not retrieve content"); }), first);
  await assert.rejects(f.game.start({ ...input, food: 2 }, planner), { code: "TRAVEL_REQUEST_CHANGED" });
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_trips").get()!.n, 1);
  assert.equal((await f.game.state()).coins, 106);
 } finally { f.sqlite.close(); }
});

test("simultaneous identical departures converge; different departures cannot double-spend", async () => {
 for (const identical of [true, false]) {
  const f = await fixture();
  try {
   let release!: () => void; const ready = new Promise<void>(resolve => { release = resolve; }); let entered = 0;
   const wait: GamePlanner = async input => { if (++entered === 2) release(); await ready; return planner(input); };
   const input = bag();
   const results = await Promise.allSettled([f.game.start(input, wait), f.game.start(identical ? input : bag(), wait)]);
   const succeeded = results.filter(result => result.status === "fulfilled");
   assert.equal(succeeded.length, identical ? 2 : 1);
   if (identical) assert.deepEqual((results[0] as PromiseFulfilledResult<unknown>).value, (results[1] as PromiseFulfilledResult<unknown>).value);
   assert.equal((await f.game.state()).coins, 106);
   assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_trips").get()!.n, 1);
  } finally { f.sqlite.close(); }
 }
});

test("saved rules and journey context complete during an outage and later edits affect only new departures", async () => {
 const f = await fixture();
 try {
  const trip = await f.game.start(bag(), planner), saved = await f.game.trip(trip.tripId);
  const config = (await f.game.state()).config;
  await f.game.configure({ ...config, rules: { ...config.rules, ordinaryReward: 999, ordinaryMinutesPerFood: 30 } });
  f.setNow(new Date(start.getTime() + 5 * 60_000));
  await Promise.all([f.game.settle(), f.game.settle()]);
  const state = await f.game.state();
  assert.equal(state.coins, 120); assert.equal(state.activeTrip, null); assert.equal(state.growth?.trips, 1);
  assert.equal((await f.game.trip(trip.tripId)).plan.returnsAt, saved.plan.returnsAt);
  const count = (await f.game.rewards()).items.length;
  await f.game.settle(); assert.equal((await f.game.rewards()).items.length, count);
  await assert.rejects(f.game.start(bag(), async () => { throw new Error("Content unavailable"); }), /Content unavailable/);
  assert.equal((await f.game.state()).coins, 120);
  const next = await f.game.start(bag(), planner);
  assert.equal(Date.parse((await f.game.trip(next.tripId)).plan.returnsAt) - Date.parse((await f.game.trip(next.tripId)).plan.departedAt), 30 * 60_000);
 } finally { f.sqlite.close(); }
});

test("a failed settlement batch rolls back coins, trip status and rewards before a safe retry", async () => {
 const f = await fixture();
 try {
  await f.game.start(bag(), planner);
  f.sqlite.exec("CREATE TRIGGER interrupt_game BEFORE INSERT ON matie_game_rewards WHEN NEW.trip_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'fixture interruption'); END");
  f.setNow(new Date(start.getTime() + 300_000));
  await assert.rejects(f.game.settle(), /fixture interruption/);
  assert.equal(f.sqlite.prepare("SELECT coins FROM matie_game_account").get()!.coins, 106);
  assert.equal(f.sqlite.prepare("SELECT state FROM matie_game_trips").get()!.state, "travelling");
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_rewards WHERE trip_id IS NOT NULL").get()!.n, 0);
  f.sqlite.exec("DROP TRIGGER interrupt_game");
  await f.game.settle(); assert.equal((await f.game.state()).coins, 120);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_rewards WHERE kind='diary'").get()!.n, 1);
 } finally { f.sqlite.close(); }
});

test("game authority survives Taste custody freeze; daily supplies are once per UTC day without accumulation", async () => {
 const f = await fixture();
 try {
  const taste = await f.store.read();
  f.sqlite.prepare("UPDATE matie_personal_instance SET writable=0").run();
  const config = (await f.game.state()).config; await f.game.configure({ ...config, rules: { ...config.rules, dailyCoins: 7 } });
  f.setNow(new Date(start.getTime() + 3 * 86_400_000));
  await Promise.all([f.game.open(), f.game.open(), f.game.open()]);
  assert.equal((await f.game.state()).coins, 127);
  await f.game.start(bag(), planner); f.setNow(new Date(start.getTime() + 3 * 86_400_000 + 300_000));
  assert.equal((await f.game.state()).coins, 127);
  assert.equal((await f.store.read()).revision, taste.revision);
  assert.deepEqual((await f.store.read()).memories, taste.memories);
  await assert.rejects(new PersonalGame(f.db, "different-owner").state(), { code: "TASTE_OWNER_REQUIRED" });
 } finally { f.sqlite.close(); }
});

test("showcase is opt-in and visitors receive neither private travel context nor control", async () => {
 const f = await fixture();
 try {
  const visitor = new PersonalGame(f.db, "visitor", () => start);
  await assert.rejects(visitor.showcase(), { code: "TRAVEL_SHOWCASE_UNAVAILABLE" });
  await assert.rejects(visitor.rewards({ public: true }), { code: "TRAVEL_SHOWCASE_UNAVAILABLE" });
  const trip = await f.game.start(bag(), planner);
  const config = (await f.game.state()).config; await f.game.configure({ ...config, showcase: true });
  const publicState = await visitor.showcase();
  assert.equal(publicState.owner, false); assert.equal(publicState.status, "away");
  assert.doesNotMatch(JSON.stringify(publicState), /PRIVATE_WISH|coordinates|fixture-venue|Synthetic venue|coins|rules|activeTrip|site-owner/);
  await assert.rejects(visitor.trip(trip.tripId), { code: "TASTE_OWNER_REQUIRED" });
  await assert.rejects(visitor.start(bag(), planner), { code: "TASTE_OWNER_REQUIRED" });
  await assert.rejects(visitor.configure(config), { code: "TASTE_OWNER_REQUIRED" });
  await assert.rejects(visitor.rewards({ public: true, tripId: trip.tripId }), { code: "TRAVEL_PRIVATE_TRIP" });
  assert.equal(f.sqlite.prepare("SELECT processed_stops FROM matie_game_trips").get()!.processed_stops, 0);
 } finally { f.sqlite.close(); }
});

test("personal trips recover the thermos, cap default refunds and keep the original grant on an old save", async () => {
 const f = await fixture();
 try {
  for (let trip = 1; trip <= 3; trip++) {
   const { tripId } = await f.game.start(bag(), planner);
   if (trip === 1) f.sqlite.prepare("UPDATE matie_game_trips SET plan_json=json_remove(plan_json,'$.completionCoins') WHERE id=?").run(tripId);
   f.setNow(new Date(start.getTime() + trip * 300_000));
   const state = await f.game.state();
   assert.equal(state.coins, 122);
   assert.equal(state.cityName, "Sydney");
   assert.equal(state.expeditionUnlocked, trip === 3);
   assert.ok(state.rewards.some(item => item.kind === "collectible"));
  }
  f.sqlite.prepare("DELETE FROM matie_game_rewards WHERE item_id='warm-thermos'").run();
  await Promise.all([f.game.open(),f.game.open()]);
  assert.deepEqual((await f.game.state()).ownedItems?.filter(id => id === "warm-thermos"), ["warm-thermos"]);
  assert.equal((await f.game.state()).coins, 122);
 } finally { f.sqlite.close(); }
});
