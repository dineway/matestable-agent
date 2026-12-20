import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LocalMatiePreparation } from "@matestable/matie-server-sdk/onboarding/local";
import { PersonalTravelSchedule } from "@matestable/matie-server-sdk/game/schedule";
import { PersonalGame } from "@matestable/matie-server-sdk/game";
import { defaultPersonalCharacter } from "@matestable/matie-contracts/personal-settings";
import { bagCost } from "@matestable/matie-contracts/travel/catalog";

test("the connected scheduler skips missed slots and spends at most the approved total once", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-travel-schedule-"));
 const local = await LocalMatiePreparation.open(directory, { city: "melbourne", character: defaultPersonalCharacter });
 try {
  const identity = await local.status("http://localhost:4322");
  const schedule = new PersonalTravelSchedule(local.db, identity.id);
  const settings = { enabled: true, game: "official", maxCoins: 20, timeZone: "Australia/Melbourne", hour: 18, minute: 0, days: ["Fri"] };
  await schedule.save(settings);
  const departures = [];
  const fetch = async (url, init) => {
   assert.equal(new URL(url).origin, "https://matestable.com");
   if (new URL(url).pathname.endsWith("/state/")) return Response.json({ status: "at-home", coins: 100 });
   departures.push(JSON.parse(init.body));
   return Response.json({ tripId: "saved" }, { status: 201 });
  };
  const friday = Date.parse("2026-11-20T07:00:00Z");
  const run = (slot, now = slot) => schedule.run(slot, { officialKey: "synthetic-test-key", now: new Date(now), fetch });
  await run(friday, friday + 86_400_000);
  assert.equal(departures.length, 0);
  await Promise.all([run(friday), run(friday)]);
  assert.equal(departures.length, 1);
  assert.equal(departures[0].maxCoins, settings.maxCoins);
  assert.ok(bagCost(departures[0]) <= settings.maxCoins);
  await schedule.save({ ...settings, enabled: false });
  await run(friday + 7 * 86_400_000);
  assert.equal(departures.length, 1);
 } finally {
  await local.close();
  await rm(directory, { recursive: true, force: true });
 }
});

test("the standalone scheduler skips a missed Friday and commits one trip and charge the following Friday", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-personal-schedule-"));
 const local = await LocalMatiePreparation.open(directory, { city: "melbourne", character: defaultPersonalCharacter });
 try {
  const { id } = await local.status("http://localhost:4322");
  const firstFriday = new Date("2026-11-20T07:00:00Z"), nextFriday = new Date("2026-11-27T07:00:00Z");
  const game = new PersonalGame(local.db, id, () => nextFriday);
  const { config, coins } = await game.state();
  await game.configure({ ...config, city: "melbourne" });
  const schedule = new PersonalTravelSchedule(local.db, id);
  await schedule.save({ enabled: true, game: "personal", maxCoins: 20, timeZone: "Australia/Melbourne", hour: 18, minute: 0, days: ["Fri"] });
  const venue = { id: "cafe", name: "Fixture Cafe", canonicalUrl: "https://matestable.com/restaurant/australia/melbourne/cafe/", city: "melbourne",
   latitude: -37.815, longitude: 145, address: "Fixture St", description: "A cafe in Melbourne", cuisine: "Cafe", sourceRevision: "test", sections: {} };
  const content = { async call(tool) {
   if (tool === "matie_cities") return { cities: [{ id: "melbourne", name: "Melbourne", latitude: -37.814, longitude: 144.963 }] };
   if (tool === "matie_find_venues") return { venues: [{ id: venue.id }] };
   if (tool === "matie_venue") return { venue, retrievedAt: nextFriday.toISOString() };
   return { works: [] };
  } };
  const fetch = async input => {
   const url = new URL(input);
   if (!url.pathname.endsWith("/route")) return Response.json({}, { status: 503 });
   const { locations } = JSON.parse(url.searchParams.get("json"));
   return Response.json({ routes: [{ distance: 3500, geometry: { coordinates: locations.map(point => [point.lon, point.lat]) } }] });
  };
  await schedule.run(firstFriday.getTime(), { now: new Date("2026-11-21T07:00:00Z"), content, fetch });
  assert.equal((await game.state()).coins, coins);
  const run = () => schedule.run(nextFriday.getTime(), { now: nextFriday, content, fetch });
  await Promise.all([run(), run()]);
  assert.equal((await schedule.status()).lastRun, "departed");
  const state = await game.state();
  assert.ok(state.activeTrip);
  assert.equal(coins - state.coins, bagCost(state.activeTrip.bag, config.rules));
  assert.ok(coins - state.coins <= 20);
 } finally {
  await local.close();
  await rm(directory, { recursive: true, force: true });
 }
});
