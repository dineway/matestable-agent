import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { PersonalClientKeys } from "@matestable/matie-server-sdk/onboarding/client-keys";
import { personalRequest } from "@matestable/matie-server-sdk/http";

test("private client keys are scoped, hashed, expiring and revocable without changing model access", async () => {
 const f = await personalMatieFixture();
 try {
  const keys = new PersonalClientKeys(f.db, "site-owner"), created = await keys.create({ label: "Official connection", scope: "taste", days: 2 });
  const stored = f.sqlite.prepare("SELECT * FROM matie_personal_client_keys").get() as any;
  assert.ok(!JSON.stringify(stored).includes(created.token));
  assert.ok(!JSON.stringify(await keys.list()).includes(created.token));
  const context = { db: f.db, userId: null, setupAllowed: false, modelKeyAvailable: false };
  const call = (path: string, input?: unknown, token = created.token) => personalRequest(new Request(`https://personal.example/api/personal/${path}`, { method: input ? "POST" : "GET", headers: { "Matie-Client-Key": token, ...(input ? { "Content-Type": "application/json" } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}) }), context);
  assert.equal((await call("state")).status, 200);
  assert.equal((await call("taste")).status, 200);
  assert.equal((await call("taste?scope=playground")).status, 403, "a Taste-only key cannot read X and maintenance details");
  assert.equal((await call("onboarding/status")).status, 200);
  const registrar=await call("onboarding/registration"); assert.equal(registrar.status,200);
  assert.deepEqual(Object.keys((await registrar.json()).character).sort(),["avatar","name"]);
  assert.equal((await call("chat")).status, 403);
  assert.equal((await call("connections/keys", { label: "Escalate", scope: "owner" })).status, 403);
  assert.equal((await call("travel/start", {})).status, 403);
  const request = { source: { reference: "owner:test", kind: "owner", title: "My preference", text: "I like bright acidity.", direct: true }, memories: [{ text: "I like bright acidity.", category: "Food & flavour", basis: "statement" }] };
  assert.equal((await call("taste/remember", request)).status, 200);
  assert.equal((await f.store.read()).memories.length, 1);
  const ownerKey = await keys.create({ label: "My agent", scope: "owner" });
  assert.equal((await call("settings", {}, ownerKey.token)).status, 400, "owner mutations require their explicit request UUID");
  await keys.revoke(created.id); assert.equal((await call("state")).status, 401);
  f.sqlite.prepare("UPDATE matie_personal_client_keys SET expires_at=? WHERE id=?").run("2020-01-01T00:00:00.000Z", ownerKey.id);
  assert.equal((await call("state", undefined, ownerKey.token)).status, 401);
  await assert.rejects(keys.create({ label: "Invalid", scope: "admin" }), { code: "MATIE_CLIENT_KEY_INPUT_INVALID" });
 } finally { f.sqlite.close(); }
});

test("older persisted runtimes keep existing APIs and do not advertise unapplied client-key storage", async () => {
 const f = await personalMatieFixture("site-owner", "https://personal.example", true, "0018_original_transcripts.sql");
 try {
  const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false };
  const capabilities = await personalRequest(new Request("https://personal.example/api/personal/capabilities"), context);
  const result = await capabilities.json() as { capabilities: string[] };
  assert.ok(!result.capabilities.includes("agent-client-keys"));
  assert.equal((await personalRequest(new Request("https://personal.example/api/personal/state"), context)).status, 200);
  await assert.rejects(new PersonalClientKeys(f.db, "site-owner").create({ label: "Needs migration", scope: "taste" }), { code: "MATIE_CLIENT_MIGRATION_REQUIRED" });
 } finally { f.sqlite.close(); }
});

test("only an owner key can stage a meal, only its signed-in owner can receive it, and replay does not recreate it", async () => {
 const f = await personalMatieFixture();
 try {
  const keys = new PersonalClientKeys(f.db, "site-owner");
  const owner = await keys.create({label:"Agent",scope:"owner"});
  const taste = await keys.create({label:"Preferences",scope:"taste"});
  const id = crypto.randomUUID(), question = "Should we share a small lunch before the train?";
  const call = (userId: string | null, token?: string, body?: unknown, request = id) => personalRequest(
   new Request("https://personal.example/api/personal/onboarding/first-meal", {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { "Matie-Client-Key": token, "Matie-Owner-Request": request }) },
    body: body ? JSON.stringify(body) : undefined,
   }), { db: f.db, userId, setupAllowed: false, modelKeyAvailable:false });
  assert.equal((await call(null, taste.token, {question})).status, 403);
  assert.equal((await call(null, owner.token, {question})).status, 200);
  assert.equal((await call(null, owner.token)).status, 403);
  assert.equal((await call(null)).status, 401);
  assert.equal((await call("another-owner")).ok, false);
  const draft = await call("site-owner");
  assert.match(draft.headers.get("Cache-Control")!, /no-store/);
  assert.deepEqual(await draft.json(), { draft: {id,question} });
  await call("site-owner", undefined, { id: crypto.randomUUID() });
  assert.ok((await (await call("site-owner")).json()).draft);
  await call("site-owner", undefined, {id});
  await call(null, owner.token, {question});
  assert.deepEqual(await (await call("site-owner")).json(), { draft: null });
  assert.equal(f.sqlite.prepare("SELECT question FROM matie_personal_first_meal").get().question, null);
  assert.equal((await f.store.read()).memories.length, 0);
 } finally { f.sqlite.close(); }
});
