import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { avatarPreset } from "@matestable/matie-contracts/avatar-catalog";
import { DEFAULT_MATIE_AVATAR } from "@matestable/matie-contracts/avatar";
import { PersonalGameMedia } from "@matestable/matie-server-sdk/game/media";
import { gameImageReference, normalizeGameImage, personalGamePhoto, publicGameImageUrl, type GamePhotoRequest } from "@matestable/matie-server-sdk/game/media/images";
import type { GameMediaObject, GameMediaStorage } from "@matestable/matie-server-sdk/game/media/storage";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalTextModel } from "@matestable/matie-server-sdk/model";
import { fixture, planner, bag } from "./helpers/personal-game.ts";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { PersonalMaintenanceKeys } from "@matestable/matie-server-sdk/maintenance/keys";
import { createMatieClient } from "@matestable/matie-client-sdk";
import { gameMediaStatusSchema } from "@matestable/matie-contracts/travel/media";

const story = { title: "A virtual coffee stop", text: "On my imagined journey I stopped at Fixture Cafe. This is Matie's game story, not the owner's visit or review." };
const model: PersonalTextModel = async function* (request) {
 assert.match(request.instructions, /fictional travelling companion/);
 assert.doesNotMatch(request.messages[0].content, /apiKey|owner_id|memories|source_id/);
 yield JSON.stringify(story);
};
async function photoTrip(f: Awaited<ReturnType<typeof fixture>>) {
 const trip = await f.game.start(bag(), async input => {
  const plan = await planner(input); plan.character = DEFAULT_MATIE_AVATAR;
  plan.stops[0].venue.sceneImage = { src: "https://images.example.com/room.png", alt: "Cafe interior" };
  plan.stops[0].venue.image = { src: "https://images.example.com/cafe.png", alt: "Fixture Cafe" }; return plan;
 });
 // A deterministic roll earns a photo through the real settlement path.
 f.sqlite.prepare("UPDATE matie_game_trips SET seed='photo-23' WHERE id=?").run(trip.tripId);
 f.setNow(new Date(f.now().getTime() + 300_000)); await f.game.settle();
 return trip;
}
async function mediaFixture() {
 const f = await fixture(), trip = await photoTrip(f);
 const diary = f.sqlite.prepare("SELECT * FROM matie_game_rewards WHERE kind='diary'").get()!;
 f.sqlite.prepare("INSERT OR IGNORE INTO matie_game_rewards(id,trip_id,kind,title,text,context_json,status,created_at) VALUES(?,?,'postcard','Postcard',?,?,'pending',?)")
  .run(`${trip.tripId}:0:postcard`, trip.tripId, "Saved factual travel note.", diary.context_json, diary.created_at);
 const objects = new Map<string, GameMediaObject>();
 const storage: GameMediaStorage = { async put(key, value) { objects.set(key, value); }, async get(key) { return objects.get(key) ?? null; }, async delete(key) { objects.delete(key); } };
 const photo = () => gameImageReference(DEFAULT_MATIE_AVATAR, "character", new AbortController().signal);
 const options = { model, photo, storage, now: () => f.now().getTime() };
 const media = new PersonalGameMedia(f.db, "site-owner", options);
 return { ...f, media, options, objects, storage, id: (kind: string) => `${trip.tripId}:0:${kind}` };
}

test("custom renderers receive the saved avatar, optional fallback and visit date across concurrent runners", async () => {
 const f = await mediaFixture();
 try {
  const first = f.id("photo"), second = `${(await photoTrip(f)).tripId}:0:photo`, third = `${(await photoTrip(f)).tripId}:0:photo`;
  const shots: GamePhotoRequest[] = [];
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  const media = new PersonalGameMedia(f.db, "site-owner", { ...f.options, photo: async request => {
   shots.push(request); enter(); await gate; return f.options.photo();
  } });
  const running = media.run({ id: first }); await entered;
  await media.run({ id: second }); assert.equal(shots.length, 1);
  release(); await running;
  await media.run({ id: second }); await media.run({ id: third });
  assert.deepEqual(shots.map(shot => shot.photoIndex), [0, 1, 2]);
  assert.equal(shots[0].portrait, undefined);
  assert.equal(shots[0].sceneImage?.src, "https://images.example.com/room.png");
  assert.deepEqual(shots[0].conditions, { layers: "cool", wet: false });
  assert.equal(shots[0].city, "sydney");
  assert.equal(shots[0].month, 11);
  assert.equal(shots[0].season, "spring");
  assert.deepEqual(shots.map(shot => shot.character), Array(3).fill(DEFAULT_MATIE_AVATAR));
  assert.equal(shots[0].presetId, "bird/shadebird");
  const original = await f.media.image(first);
  assert.equal(shots[1].portrait, original); assert.equal(shots[2].portrait, original);
  assert.notEqual(shots[2].portrait, await f.media.image(second));
  const row = f.sqlite.prepare("SELECT context_json,plan_json FROM matie_game_rewards r JOIN matie_game_trips t ON t.id=r.trip_id WHERE r.id=?").get(first)!;
  assert.equal(JSON.parse(row.context_json).photoAt, JSON.parse(row.plan_json).stops[0].arrivalAt);
  const fourth = `${(await photoTrip(f)).tripId}:0:photo`;
  f.sqlite.prepare("UPDATE matie_game_rewards SET context_json=json_set(context_json,'$.character.uploadId','changed') WHERE id=?").run(fourth);
  await media.run({ id: fourth }); assert.equal(shots[3].portrait, undefined);
  f.objects.clear();
  const fifth = `${(await photoTrip(f)).tripId}:0:photo`;
  await media.run({ id: fifth }); assert.equal(shots[4].portrait, undefined);
 } finally { f.sqlite.close(); }
});

test("older photos recover their sequence, identify imported sprites and skip encounter references", async () => {
 const f = await mediaFixture();
 try {
  const first = f.id("photo"), second = `${(await photoTrip(f)).tripId}:0:photo`;
  const id = "5d2b2b1c-b7ef-4260-8406-aacc120f0373";
  const character = { ...DEFAULT_MATIE_AVATAR, src: `/api/personal/avatar-file/${id}` };
  const preset = avatarPreset("animal/chompers")!;
  f.sqlite.prepare("INSERT INTO matie_personal_avatars(id,name,kind,object_key,image_json,created_at) VALUES(?,?,'upload',?,?,?)")
   .run(id, preset.name, `matie-avatars/${preset.normalizedSha256}`, JSON.stringify(character), f.now().toISOString());
  f.sqlite.prepare(`UPDATE matie_game_rewards SET context_json=json_set(json_remove(context_json,'$.photoIndex','$.photoAt'),'$.character',json(?))
   WHERE kind='photo'`).run(JSON.stringify(character));
  f.sqlite.prepare("UPDATE matie_game_rewards SET context_json=json_set(context_json,'$.events',json(?)) WHERE id=?").run(JSON.stringify([{ kind: "encounter" }]), first);
  const shots: GamePhotoRequest[] = [];
  const media = new PersonalGameMedia(f.db, "site-owner", { ...f.options, photo: async request => { shots.push(request); return f.options.photo(); } });
  await media.run({ id: first }); await media.run({ id: second });
  assert.deepEqual(shots.map(shot => shot.photoIndex), [0, 1]);
  assert.deepEqual(shots[1].character, { ...character, libraryId: preset.id });
  assert.equal(shots[1].presetId, preset.id);
  assert.equal(shots[1].portrait, undefined);
 } finally { f.sqlite.close(); }
});

test("game media survives reload and generates each saved reward once without changing Taste or coins", async () => {
 const f = await mediaFixture();
 try {
  const before = await f.game.state();
  const result = await f.media.run({ steps: 3 }); assert.equal(result.ready, 3); assert.equal(result.pending, 0); assert.equal(f.objects.size, 1);
  const image = await new PersonalGameMedia(f.db, "site-owner", f.options).image(f.id("photo")); assert.equal(image.mime, "image/png");
  await f.media.run({ steps: 3, retry: true }); assert.equal(f.objects.size, 1);
  assert.equal((await f.game.state()).coins, before.coins); assert.equal((await f.game.state()).growth?.trips, 1);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_memories").get()!.n, 0);
  assert.equal(f.sqlite.prepare("SELECT max(attempts) AS n FROM matie_game_rewards").get()!.n, 1);
  await assert.rejects(new PersonalGameMedia(f.db, "another-owner", f.options).image(f.id("photo")), { code: "TASTE_OWNER_REQUIRED" });
 } finally { f.sqlite.close(); }
});

test("concurrent callers and expired leases cannot publish a stale generation", async () => {
 const f = await mediaFixture();
 try {
  let enter!: () => void, release!: () => void, calls = 0;
  const entered = new Promise<void>(resolve => { enter = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  const delayed: PersonalTextModel = async function* () { calls++; enter(); await gate; yield JSON.stringify({ ...story, title: "Old result" }); };
  const old = new PersonalGameMedia(f.db, "site-owner", { ...f.options, model: delayed });
  const running = old.run({ id: f.id("diary") }); await entered;
  assert.equal((await old.run({ id: f.id("diary") })).running, 1); assert.equal(calls, 1);
  f.setNow(new Date(f.now().getTime() + 160_000));
  assert.equal((await old.run({ id: f.id("diary") })).failed, 1); assert.equal(calls, 1);
  await f.media.run({ id: f.id("diary"), retry: true }); release(); await running;
  assert.equal(f.sqlite.prepare("SELECT title FROM matie_game_rewards WHERE id=?").get(f.id("diary"))!.title, story.title);
  assert.equal((await f.media.status()).ready, 1);
 } finally { f.sqlite.close(); }
});

test("failed providers retain factual notes and require explicit retry; custody does not disable the local world", async () => {
 const f = await mediaFixture();
 try {
  f.sqlite.exec("UPDATE matie_personal_instance SET writable=0");
  const broken: PersonalTextModel = async function* () { throw new ApiError(503, "MATIE_MODEL_AUTH_FAILED", "Check the selected model connection."); };
  const failed = new PersonalGameMedia(f.db, "site-owner", { ...f.options, model: broken });
  const state = await failed.run({ id: f.id("diary") }); assert.equal(state.failed, 1); assert.equal(state.attention[0].progress.error?.code, "MATIE_MODEL_AUTH_FAILED");
  await f.media.run({ id: f.id("diary") }); assert.equal((await f.media.status()).ready, 0);
  await f.media.run({ id: f.id("diary"), retry: true }); assert.equal((await f.media.status()).ready, 1);
  assert.equal((await f.game.state()).coins, 120);
 } finally { f.sqlite.close(); }
});

test("a bounded call finishes other keepsakes after a failure and never retries one twice", async () => {
 const f = await mediaFixture();
 try {
  const media = new PersonalGameMedia(f.db, "site-owner", { ...f.options, model: undefined });
  const result = await media.run({ steps: 3 });
  assert.equal(result.failed, 2); assert.equal(result.ready, 1); assert.equal(result.pending, 0);
  assert.ok(result.attention.every(item => item.progress.error?.message === "Connect your model key in Connections & models. Your journey is saved."));
  await media.run({ steps: 3, retry: true });
  assert.equal(f.sqlite.prepare("SELECT attempts FROM matie_game_rewards WHERE id=?").get(f.id("diary"))!.attempts, 2);
  assert.equal(f.sqlite.prepare("SELECT attempts FROM matie_game_rewards WHERE id=?").get(f.id("postcard"))!.attempts, 2);
  assert.equal(f.sqlite.prepare("SELECT attempts FROM matie_game_rewards WHERE id=?").get(f.id("photo"))!.attempts, 1);
 } finally { f.sqlite.close(); }
});

test("changed image settings reject old results and failed object cleanup is recoverable", async () => {
 const f = await mediaFixture();
 try {
  await assert.rejects(f.media.configure({ version: 2, image: null }), { code: "MATIE_IMAGE_SETTINGS_CHANGED" });
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_media_settings").get()!.n, 0);
  const configured = await f.media.configure({ version: 0, image: { baseUrl: "https://images.example.com/v1", model: "owner-image-model" } });
  await assert.rejects(f.media.configure({ version: 0, image: null }), { code: "MATIE_IMAGE_SETTINGS_CHANGED" });
  let deletesFail = true;
  const storage: GameMediaStorage = { ...f.storage, async delete(key) { if (deletesFail) throw new Error("Fixture cleanup outage"); await f.storage.delete(key); } };
  const changed = new PersonalGameMedia(f.db, "site-owner", { ...f.options, storage, photo: async () => {
   await f.media.configure({ ...configured, image: null }); return f.options.photo();
  } });
  const state = await changed.run({ id: f.id("photo") }); assert.equal(state.failed, 1); assert.equal(f.objects.size, 1);
  assert.equal(state.attention[0].progress.error?.code, "MATIE_MEDIA_CONNECTION_CHANGED");
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_media_objects").get()!.n, 1);
  deletesFail = false; f.setNow(new Date(f.now().getTime() + 300_001));
  await f.media.run({ id: f.id("photo") }); assert.equal(f.objects.size, 0);
  await f.media.run({ id: f.id("photo"), retry: true }); assert.equal(f.objects.size, 1);
 } finally { f.sqlite.close(); }
});

test("a lost database acknowledgement cannot delete an already published private photo", async () => {
 const f = await mediaFixture(); let interrupted = false;
 try {
  const db = { ...f.db, batch: async (statements: Parameters<typeof f.db.batch>[0]) => {
   const result = await f.db.batch(statements);
   if (!interrupted && statements.some(item => item.sql.includes("status='ready'"))) { interrupted = true; throw new Error("Fixture acknowledgement loss after commit"); }
   return result;
  } };
  const media = new PersonalGameMedia(db, "site-owner", f.options);
  assert.equal((await media.run({ id: f.id("photo") })).ready, 1);
  assert.equal(f.objects.size, 1); assert.ok((await media.image(f.id("photo"))).bytes.length > 0);
  await media.run({ id: f.id("photo"), retry: true });
  assert.equal(f.sqlite.prepare("SELECT attempts FROM matie_game_rewards WHERE id=?").get(f.id("photo"))!.attempts, 1);
 } finally { f.sqlite.close(); }
});

test("a missing avatar or broken previous photo still sends one valid character reference", async () => {
 const signal = new AbortController().signal;
 const fallback = await gameImageReference(DEFAULT_MATIE_AVATAR, "character", signal);
 const output = await sharp({ create: { width: 60, height: 40, channels: 3, background: "#175" } }).png().toBuffer();
 const baseUrl = "https://images.example.com/v1";
 const request = { name: "Matie", venueName: "Cafe", venueImage: { src: "https://images.example.com/cafe.png" },
  character: { src: "/api/personal/avatar-file/unavailable" }, previousPortrait: true };
 let calls = 0, reads = 0;
 const photo = personalGamePhoto({ baseUrl, model: "fixture" }, { apiKey: "test", keyBaseUrl: baseUrl, fetch: async (url, init) => {
  calls++;
  const form = await new Request(url, init).formData(), files = form.getAll("image[]") as File[];
  assert.equal(files.length, 2);
  assert.deepEqual(Buffer.from(await files[1].arrayBuffer()), Buffer.from(fallback.bytes));
  assert.doesNotMatch(String(form.get("prompt")), /Reference 3/);
  assert.match(String(form.get("prompt")), calls === 2 ? /original avatar/ : /earlier visit/);
  return Response.json({ data: [{ b64_json: output.toString("base64") }] });
 } }, { fetch: async () => new Response(fallback.bytes), fallbackPortrait: async () => { reads++; return fallback; } });
 const invalid = { bytes: new Uint8Array([0]), mime: "image/png" };
 await photo({ ...request, portrait: fallback }, signal);
 await photo({ ...request, character: DEFAULT_MATIE_AVATAR }, signal);
 assert.equal(reads, 0);
 await photo(request, signal);
 assert.equal(reads, 1);
 await assert.rejects(photo({ ...request, portrait: invalid }, signal), { code: "MATIE_IMAGE_REFERENCE_UNAVAILABLE" });
 assert.equal(calls, 3);
});

test("image references and compatible edits use a single character frame and never forward credentials", async () => {
 const signal = new AbortController().signal;
 const portrait = await gameImageReference(DEFAULT_MATIE_AVATAR, "character", signal);
 assert.equal(portrait.width, 192); assert.equal(portrait.height, 208);
 for (const value of ["http://example.com/x.png", "https://127.0.0.1/x.png", "https://user:password@example.com/x.png", "https://localhost/x.png"])
  assert.throws(() => publicGameImageUrl(value), { code: "MATIE_IMAGE_REFERENCE_UNAVAILABLE" });
 await assert.rejects(normalizeGameImage(new TextEncoder().encode("not an image")), { code: "MATIE_IMAGE_INVALID" });
 assert.throws(() => personalGamePhoto({ baseUrl: "https://image.example.com/v1", model: "owner-model" }, { apiKey: "fixture-key", keyBaseUrl: "https://other.example.com/v1" }), { code: "MATIE_IMAGE_KEY_ADDRESS_CHANGED" });
 const generated = await sharp({ create: { width: 96, height: 64, channels: 3, background: "#579" } }).png().toBuffer();
 const references: string[] = [];
 let calls = 0;
 const photo = personalGamePhoto({ baseUrl: "https://image.example.com/v1", model: "owner-model" }, { apiKey: "fixture-key", keyBaseUrl: "https://image.example.com/v1", fetch: async (url, init) => {
  calls++; assert.equal(String(url), "https://image.example.com/v1/images/edits"); assert.equal(init?.redirect, "manual");
  assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture-key");
  const form = await new Request(url, init).formData(); assert.equal(form.get("model"), "owner-model");
  assert.equal(form.get("size"), "1536x1024");
  assert.match(String(form.get("prompt")), /two thirds of the picture height/);
  assert.match(String(form.get("prompt")), /cold.*rain/);
  const files = form.getAll("image[]") as File[];
  assert.equal(files.length, 2);
  assert.equal(files[1].name, "matie.png");
  assert.deepEqual(Buffer.from(await files[1].arrayBuffer()), Buffer.from(portrait.bytes));
  assert.match(String(form.get("prompt")), /Reference 2 is the original avatar/);
  const bytes = calls === 1 ? generated : Buffer.from(portrait.bytes);
  return Response.json({ data: [{ b64_json: bytes.toString("base64") }] });
 } }, { fetch: async (url, init) => {
  references.push(String(url)); assert.equal(init?.redirect, "manual"); assert.equal(new Headers(init?.headers).get("authorization"), null);
  if (calls && String(url).endsWith("room.png")) return new Response(null, { status: 404 });
  return new Response(portrait.bytes);
 } });
 const request: GamePhotoRequest = { name: "Matie", venueName: "Fixture Cafe", venueImage: { src: "https://images.example.com/cafe.png" },
  sceneImage: { src: "https://images.example.com/room.png" }, character: DEFAULT_MATIE_AVATAR, conditions: { layers: "cold", wet: true } };
 const result = await photo(request, signal);
 assert.equal(result.mime, "image/png"); assert.equal(calls, 1);
 assert.deepEqual(references, [request.sceneImage!.src]);
 await assert.rejects(photo({ ...request, portrait: result }, signal), { code: "MATIE_TRAVEL_PHOTO_INVALID" });
 assert.deepEqual(references.slice(1), [request.sceneImage!.src, request.venueImage.src]);
});

test("HTTP, MCP and headless clients share private media without widening maintenance-key access", async () => {
 const f = await mediaFixture(), base = "https://source.example/custom/matie";
 const context = { db: f.db, userId: "site-owner" as string | null, setupAllowed: false, modelKeyAvailable: false, model, basePath: "/custom/matie", game: { now: f.now, media: f.options } };
 const request = (path: string, input?: unknown, origin = "https://source.example") => new Request(`${base}/${path}`, { method: input === undefined ? "GET" : "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: input === undefined ? undefined : JSON.stringify(input) });
 try {
  const client = createMatieClient({ baseUrl: base, fetch: (url, init) => personalRequest(new Request(url, init), context) });
  const before = await client.request("travel/media/status"); assert.ok(gameMediaStatusSchema.safeParse(before).success);
  const rpc = new Request("https://source.example/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "matie_finish_keepsakes", arguments: { steps: 3 } } }) });
  const result = await (await personalMcp(rpc, context)).json(); assert.equal(result.result.isError, false); assert.equal(result.result.structuredContent.ready, 3);
  const state: any = await client.request("travel/state"), photo = state.rewards.find((reward: any) => reward.kind === "photo");
  assert.equal(photo.image.src, `/custom/matie/travel/media/${encodeURIComponent(f.id("photo"))}`); assert.doesNotMatch(JSON.stringify(state), /storageKey|matie-game\//);
  const image = await client.response(`travel/media/${encodeURIComponent(f.id("photo"))}`, undefined, undefined, "image/png");
  assert.equal(image.headers.get("Content-Type"), "image/png"); assert.match(image.headers.get("Cache-Control")!, /private, no-store/); assert.ok((await image.arrayBuffer()).byteLength > 0);
  await client.request(`travel/rewards/${encodeURIComponent(f.id("photo"))}/retry`, {}); assert.equal(f.objects.size, 1);
  for (const userId of [null, "visitor"]) {
   for (const path of ["travel/media/status", `travel/media/${encodeURIComponent(f.id("photo"))}`]) assert.equal((await personalRequest(request(path), { ...context, userId })).status, userId ? 403 : 401);
   assert.equal((await personalRequest(request("travel/media/run", {}), { ...context, userId })).status, userId ? 403 : 401);
  }
  const key = await new PersonalMaintenanceKeys(f.db, "site-owner").create("Taste-only fixture");
  const remote = request("travel/media/run", {}); remote.headers.set("Matie-Maintenance-Key", key.token);
  assert.equal((await personalRequest(remote, { ...context, userId: null })).status, 401);
  assert.equal((await personalRequest(request("travel/media/run", {}, "https://other.example"), context)).status, 403);
  assert.equal((await personalRequest(request("travel/media/%ZZ"), context)).status, 400);
  assert.equal((await f.media.status()).ready, 3);
 } finally { f.sqlite.close(); }
});

test("encoded reward IDs work without permitting API path traversal", async () => {
 let calls = 0;
 const client = createMatieClient({ baseUrl: "https://site.example/api/personal", fetch: async () => { calls++; return Response.json({ ok: true }); } });
 await client.request("travel/rewards/01234567-0123-4567-8901-012345678901%3A0%3Aphoto/retry", {});
 for (const path of ["travel/%2e%2e/settings", "travel/%2Fsettings", "travel/%5Csettings", "travel/%ZZ", "https://other.example"])
  await assert.rejects(client.request(path), /relative Matie API/);
 assert.equal(calls, 1);
});

test("a personal postcard requests one small private illustration on award and reuses it on reload", async () => {
 const f = await mediaFixture();
 try {
  const baseUrl = "https://images.example.com/v1";
  await f.media.configure({ version:0, image: { baseUrl, model:"personal-art" } });
  const prompts: string[] = [];
  const picture = await sharp({ create:{ width:768, height:768, channels:4, background:"#8698e6" } }).png().toBuffer();
  const media = new PersonalGameMedia(f.db, "site-owner", { ...f.options,
   model: async function* () { yield JSON.stringify({ ...story, text:"I brought you some fixture coffee on this PRIVATE_TRIP." }); },
   imageConnection:{
   apiKey:"fixture", keyBaseUrl:baseUrl, fetch: async (url, init) => {
    assert.equal(String(url), baseUrl + "/images/generations");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model,"personal-art"); assert.equal(body.n,1);
    prompts.push(body.prompt);
    return Response.json({ data:[{ b64_json:picture.toString("base64") }] });
   },
  } });
  const id = f.id("postcard");
  const coins = (await f.game.state()).coins;
  await media.run({ id });
  const saved = (await f.game.state()).rewards.find(item => item.id === id)!;
  assert.equal(saved.status,"ready");
  assert.equal(saved.title, story.title);
  assert.equal(saved.image?.src, "/api/personal/travel/media/" + encodeURIComponent(id));
  const copy = await new PersonalGameMedia(f.db,"site-owner",f.options).image(id);
  assert.equal((await sharp(copy.bytes).metadata()).width,640);
  assert.match(prompts[0], /Fixture Cafe/);
  assert.match(prompts[0], /Make the supplied food detail the subject/);
  assert.doesNotMatch(prompts[0], /PRIVATE_WISH|PRIVATE_TRIP|credential|site-owner/);
  await media.run({ id, retry:true });
  assert.equal(prompts.length, 1);
  assert.equal(f.objects.size, 1);
  assert.equal((await f.game.state()).coins,coins);
  await assert.rejects(new PersonalGameMedia(f.db,"visitor",f.options).image(id), { code:"TASTE_OWNER_REQUIRED" });
 } finally { f.sqlite.close(); }
});

test("an illustration outage leaves a completed postcard without another text or image charge", async () => {
 const f = await mediaFixture();
 try {
  let attempts = 0;
  const media = new PersonalGameMedia(f.db, "site-owner", { ...f.options, postcard:async () => { attempts++; throw new Error("Image offline"); } });
  const id = f.id("postcard");
  await media.run({ id }); await media.run({ id, retry:true });
  const saved = (await f.game.rewards({ kind:"postcard" })).items[0];
  assert.equal(saved.text, story.text);
  assert.equal(saved.status, "ready");
  assert.equal(saved.image, null);
  assert.equal(attempts, 1);
  assert.equal(f.objects.size, 0);
 } finally { f.sqlite.close(); }
});
