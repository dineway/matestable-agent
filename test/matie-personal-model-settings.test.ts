import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";
import { PersonalGame } from "@matestable/matie-server-sdk/game";

const origin = "https://source.example";
const request = (body: unknown) => new Request(`${origin}/api/personal/settings/model`, {
 method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body),
});

for (const retention of ["retain", "delete"] as const) test(`model repair preserves a ${retention} custody handoff and the independent game`, async () => {
 const source = await personalMatieFixture("owner", origin), destination = await personalMatieFixture("next-owner", "https://destination.example");
 const settings = new PersonalSettingsStore(source.db, "owner"), context = { db: source.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false };
 try {
  await source.store.remember({ kind: "owner", direct: true, reference: "model-repair", title: "My words", text: "I enjoy clean broths." }, [{ text: "I enjoy clean broths.", category: "Food & flavour", basis: "statement" }]);
  const game = new PersonalGame(source.db, "owner"), world = await game.state();
  const initial = await settings.read(), prepared = await source.transfer.prepare("https://destination.example", retention);
  const frozen = await source.store.read();
  const model = { ...initial.model, model: "owner-selected-model", maxOutputTokens: 2048 };
  const repair = await personalRequest(request({ version: initial.version, model }), context);
  assert.equal(repair.status, 200); const saved = await repair.json();
  assert.equal(saved.model.model, model.model); assert.deepEqual(saved.character, initial.character);
  assert.equal(saved.showcase, initial.showcase); assert.equal(saved.version, initial.version + 1);
  assert.equal((await source.store.read()).revision, frozen.revision);
  assert.equal((await source.store.read()).writable, false);
  assert.deepEqual(await source.transfer.resume(prepared.transferId), prepared);
  const receipt = await destination.transfer.restore(prepared.archive), release = await source.transfer.release(receipt);
  await destination.transfer.activate(release);
  assert.equal((await source.store.read()).writable, false); assert.equal((await destination.store.read()).writable, true);
  assert.equal((await settings.read()).model.model, model.model);
  assert.equal((await new PersonalSettingsStore(destination.db, "next-owner").read()).model.model, initial.model.model);
  assert.equal((await game.state()).coins, world.coins);
  assert.equal((await personalRequest(request({ version: initial.version, model }), context)).status, 409);
  assert.equal((await personalRequest(request({ version: saved.version, model, character: { ...saved.character, name: "Changed" } }), context)).status, 400);
  assert.equal((await personalRequest(request({ version: saved.version, model, apiKey: "not-a-real-key" }), context)).status, 400);
  assert.equal((await personalRequest(request({ version: saved.version, model }), { ...context, userId: "visitor" })).status, 403);
  await assert.rejects(settings.save({ ...saved, character: { ...saved.character, name: "Changed" } }), { code: "TASTE_BACKUP_READ_ONLY" });
 } finally { source.sqlite.close(); destination.sqlite.close(); }
});

test("a stale model-only edit cannot overwrite a Character change", async () => {
 const f = await personalMatieFixture("owner", origin), settings = new PersonalSettingsStore(f.db, "owner");
 try {
  const initial = await settings.read(); await settings.save({ ...initial, character: { ...initial.character, name: "Scout" } });
  const response = await personalRequest(request({ version: initial.version, model: initial.model }), { db: f.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false });
  assert.equal(response.status, 409); assert.equal((await settings.read()).character.name, "Scout");
 } finally { f.sqlite.close(); }
});

test("a custody change racing model repair cannot partially initialize settings", async () => {
 const source = await personalMatieFixture("owner", origin), destination = await personalMatieFixture("next-owner", "https://destination.example");
 try {
  const settings = new PersonalSettingsStore(source.db, "owner"), initial = await settings.read();
  const prepared = await source.transfer.prepare("https://destination.example", "retain");
  const receipt = await destination.transfer.restore(prepared.archive), batch = source.db.batch;
  let racing = true;
  source.db.batch = async statements => {
   if (racing) { racing = false; await source.transfer.release(receipt); }
   return batch(statements);
  };
  const result = await personalRequest(request({ version: initial.version, model: initial.model }), { db: source.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false });
  assert.equal(result.status, 409);
  assert.equal(source.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_settings").get()!.n, 0);
  assert.equal((await source.store.read()).writable, false);
 } finally { source.sqlite.close(); destination.sqlite.close(); }
});
