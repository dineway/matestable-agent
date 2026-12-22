import assert from "node:assert/strict";
import test from "node:test";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { personalGameStateSchema, personalGameShowcaseSchema, travelDiarySchema } from "@matestable/matie-contracts/travel/schemas";
import { bag, planner, fixture, start } from "./helpers/personal-game.ts";

const request = (path: string, input?: unknown, origin = "https://source.example") => new Request(`https://source.example/api/personal/${path}`, {
 method: input === undefined ? "GET" : "POST", headers: { Origin: origin, ...(input === undefined ? {} : { "Content-Type": "application/json" }) }, body: input === undefined ? undefined : JSON.stringify(input),
});
const rpc = (name: string, args: unknown = {}) => new Request("https://source.example/mcp", { method: "POST", headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2026-07-28" },
 body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });

test("HTTP and MCP use one independent world while visitors and foreign origins cannot issue commands", async () => {
 const f = await fixture(), context = { db: f.db, userId: "site-owner" as string | null, setupAllowed: false, modelKeyAvailable: false, game: { planner, now: f.now } };
 const tool = async (name: string, args: unknown = {}) => (await (await personalMcp(rpc(name, args), context)).json()).result;
 try {
  const state = (await tool("matie_game_state")).structuredContent;
  assert.ok(personalGameStateSchema.safeParse(state).success); assert.equal(state.authority, "personal"); assert.equal(state.coins, 120);
  const rules = { ...state.config, rules: { ...state.rules, ordinaryMinutesPerFood: 0.05, ordinaryReward: 23 } };
  assert.equal((await tool("matie_configure_game", rules)).isError, false);
  const started = await personalRequest(request("travel/start", bag()), context); assert.equal(started.status, 200);
  const departure = await started.json(); assert.ok(departure.tripId); assert.equal(departure.state.coins, 106);
  assert.equal((await tool("matie_game_state")).structuredContent.activeTrip.id, departure.tripId);
  f.setNow(new Date(start.getTime() + 3_000));
  const returned = (await tool("matie_game_state")).structuredContent; assert.equal(returned.coins, 129); assert.equal(returned.activeTrip, null);
  const diary = await personalRequest(request(`travel/trips/${departure.tripId}/diary`), context);
  const savedDiary = await diary.json(); assert.ok(travelDiarySchema.safeParse(savedDiary).success); assert.equal(savedDiary.trip.stage, "completed");
  for (const userId of [null, "visitor"]) {
   for (const path of ["travel/state", "travel/takeaway", "travel/takeaway-game"])
    assert.equal((await personalRequest(request(path), { ...context, userId })).status, userId ? 403 : 401, path);
   assert.equal((await personalRequest(request("travel/start", bag()), { ...context, userId })).status, userId ? 403 : 401);
   assert.equal((await personalMcp(rpc("matie_game_depart", bag()), { ...context, userId })).status, userId ? 403 : 401);
  }
  assert.equal((await personalRequest(request("travel/config", returned.config, "https://other.example"), context)).status, 403);
  assert.equal((await personalRequest(request("travel/showcase"), { ...context, userId: null })).status, 404);
  assert.equal((await tool("matie_configure_game", { ...returned.config, showcase: true })).isError, false);
  const publicReply = await personalRequest(request("travel/showcase"), { ...context, userId: null }); assert.equal(publicReply.status, 200);
  const publicState = await publicReply.json(); assert.ok(personalGameShowcaseSchema.safeParse(publicState).success); assert.equal(publicState.owner, false); assert.ok(publicState.avatar);
  assert.doesNotMatch(JSON.stringify(publicState), /PRIVATE_WISH|coordinates|site-owner|model|instructions|config|coins|activeTrip/);
  assert.equal((await f.store.read()).memories.length, 0);
 } finally { f.sqlite.close(); }
});

test("an unknown saved rule engine is rejected before changing game progress", async () => {
 const f = await fixture();
 try {
  await f.game.start(bag(), planner); f.setNow(new Date(start.getTime() + 300_000));
  f.sqlite.prepare("UPDATE matie_game_trips SET engine_version='unavailable-engine/99'").run();
  await assert.rejects(f.game.settle(), { code: "TRAVEL_ENGINE_UNSUPPORTED" });
  assert.equal(f.sqlite.prepare("SELECT coins FROM matie_game_account").get()!.coins, 106);
  assert.equal(f.sqlite.prepare("SELECT processed_stops FROM matie_game_trips").get()!.processed_stops, 0);
 } finally { f.sqlite.close(); }
});

test("a partially upgraded store does not advertise travel or damage existing Taste", async () => {
 const f = await fixture(), context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false };
 try {
  f.sqlite.exec("DROP TABLE matie_game_source_cache");
  const capabilities = await (await personalRequest(request("capabilities"), context)).json();
  assert.equal(capabilities.capabilities.includes("local-travel"), false);
  const unavailable = await personalRequest(request("travel/state"), context);
  assert.equal(unavailable.status, 503); assert.equal((await unavailable.json()).error, "TRAVEL_STORAGE_REQUIRED");
  assert.equal((await personalRequest(request("travel/showcase"), { ...context, userId: null })).status, 404);
  assert.equal((await personalRequest(request("state"), context)).status, 200);
  assert.equal(f.sqlite.prepare("SELECT coins FROM matie_game_account").get()!.coins, 120);
 } finally { f.sqlite.close(); }
});
