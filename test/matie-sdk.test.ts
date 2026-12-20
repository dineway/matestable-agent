import assert from "node:assert/strict";
import test from "node:test";
import { createMatieClient, MatieClientError } from "@matestable/matie-client-sdk";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalTasteDocument, personalPublicTaste } from "@matestable/matie-server-sdk/taste";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

const origin = "https://personal.example";

test("headless JSON and streaming failures explain recovery without retrying or hiding cancellation", async () => {
 let calls = 0;
 const aborted = new DOMException("Owner cancelled", "AbortError"), controller = new AbortController();
 const client = createMatieClient({ baseUrl: origin, fetch: async (_url, options) => { calls++; if (options?.signal?.aborted) throw aborted; throw new TypeError("Failed to fetch"); } });
 for (const call of [() => client.getTaste(), () => client.response("chat", {}, undefined, "text/event-stream")])
  await assert.rejects(call, error => error instanceof MatieClientError && error.status === 0 && error.code === "MATIE_NETWORK_ERROR" && /Check your connection/.test(error.message));
 assert.equal(calls, 2);
 controller.abort(); await assert.rejects(client.request("taste", undefined, controller.signal), error => error === aborted);
 assert.equal(calls, 3);
});

test("the headless SDK edits private and public Taste through a custom API mount", async () => {
 const f = await personalMatieFixture("owner", origin);
 const context = { db: f.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false, basePath: "/private/v1/matie" };
 const client = createMatieClient({ baseUrl: `${origin}${context.basePath}`, fetch: async (url, init) => personalRequest(new Request(url, init), context) });
 try {
  const overview = await client.getTaste(); assert.equal(overview.cabinets.length, 0);
  const document = await client.getDocument("flavour"), field = document.fields.find(item => item.id === "flavour:judgments")!;
  const saved = await client.saveField({ cabinet: field.cabinet, field: field.id, version: field.version, value: "I prefer gentle acidity." });
  assert.equal(saved.fields.find(item => item.id === field.id)!.value, "I prefer gentle acidity.");
  await assert.rejects(client.saveField({ cabinet: field.cabinet, field: field.id, version: field.version, value: "Stale wording" }), error => error instanceof MatieClientError && error.status === 409);
  const publicField = (await client.getDocument("public")).fields.find(item => item.id === "flavours")!;
  const publicSaved = await client.saveField({ cabinet: "public", field: publicField.id, version: publicField.version, value: "Bright, balanced flavours." });
  const edited = publicSaved.fields.find(item => item.id === "flavours")!;
  assert.equal(edited.manual, true); assert.equal((await client.getTaste()).publicTaste.flavours, "Bright, balanced flavours.");
  const reset = await client.request<typeof publicSaved>("taste/field/reset", { cabinet: "public", field: edited.id, version: edited.version });
  assert.equal(reset.fields.find(item => item.id === edited.id)!.manual, false);
  assert.deepEqual((await client.request<{ apiVersion: string }>("capabilities")).apiVersion, "1");
 } finally { f.sqlite.close(); }
});

test("unsupported API versions and unauthorized callers fail before mutations", async () => {
 const f = await personalMatieFixture("owner", origin), context = { db: f.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false };
 try {
  const before = await f.store.read();
  const request = new Request(`${origin}/api/personal/taste/cabinets`, { method: "POST", headers: { "Content-Type": "application/json", "Matie-API-Version": "900" }, body: JSON.stringify({ name: "Unexpected" }) });
  const response = await personalRequest(request, context); assert.equal(response.status, 426); assert.equal(response.headers.get("Matie-API-Version"), "1");
  assert.equal((await f.store.read()).revision, before.revision);
  for (const userId of [null, "visitor"]) {
   const read = await personalRequest(new Request(`${origin}/api/personal/taste/document?cabinet=public`), { ...context, userId });
   assert.equal(read.status, userId ? 403 : 401);
  }
  const capabilities = await personalRequest(new Request(`${origin}/api/personal/capabilities`), { ...context, userId: null });
  assert.doesNotMatch(await capabilities.text(), /owner|deepseek|apiKey|draftScope/);
 } finally { f.sqlite.close(); }
});

test("unrelated inline field saves coexist while stale same-field edits remain conflicts", async () => {
 const f = await personalMatieFixture("owner", origin);
 try {
  const fields = personalTasteDocument(await f.store.read(), "flavour").fields;
  const selected = [fields.find(item => item.id === "flavour:judgments")!, fields.find(item => item.id === "flavour:aromas")!];
  await Promise.all(selected.map((field, index) => f.store.saveField({ cabinet: field.cabinet, field: field.id, version: field.version, value: `Culinary judgment ${index}` })));
  const saved = personalTasteDocument(await f.store.read(), "flavour");
  for (const [index, field] of selected.entries()) assert.equal(saved.fields.find(item => item.id === field.id)!.value, `Culinary judgment ${index}`);
  const publicFields = personalTasteDocument(await f.store.read(), "public").fields;
  await Promise.all(publicFields.slice(0, 2).map((field, index) => f.store.saveField({ cabinet: "public", field: field.id, version: field.version, value: `Public wording ${index}` })));
  await assert.rejects(f.store.saveField({ cabinet: "public", field: publicFields[0].id, version: publicFields[0].version, value: "A stale public edit" }), { code: "TASTE_CHANGED" });
 } finally { f.sqlite.close(); }
});

test("removing a custom field preserves revisions and withdraws its published evidence", async () => {
 const f = await personalMatieFixture("owner", origin);
 try {
  const added = await f.store.addField("flavour", "Acidity standards");
  const field = personalTasteDocument(added, "flavour").fields.find(item => item.custom)!;
  let state = await f.store.saveField({ cabinet: field.cabinet, field: field.id, version: field.version, value: "Acidity should balance richness." });
  const note = state.memories.find(item => !item.deleted_at)!;
  state = await f.store.project({ entries: [{ field: "flavours", text: "Balanced acidity", sources: [note.id] }] }, state.revision);
  const current = personalTasteDocument(state, "flavour").fields.find(item => item.id === field.id)!;
  await assert.rejects(f.store.removeField({ cabinet: "flavour", field: field.id, version: field.version }), { code: "TASTE_CHANGED" });
  state = await f.store.removeField({ cabinet: "flavour", field: field.id, version: current.version });
  assert.equal(personalTasteDocument(state, "flavour").fields.some(item => item.id === field.id), false);
  assert.equal(personalPublicTaste(state).flavours, "");
  assert.equal(state.memories.find(item => item.id === note.id)!.version, 2);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_memory_revisions WHERE memory_id=?").get(note.id).n, 1);
  const builtIn = personalTasteDocument(state, "flavour").fields[0];
  await assert.rejects(f.store.removeField({ cabinet: "flavour", field: builtIn.id, version: builtIn.version }), { code: "TASTE_FIELD_REQUIRED" });
 } finally { f.sqlite.close(); }
});
