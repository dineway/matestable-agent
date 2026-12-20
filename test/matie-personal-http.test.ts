import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { personalRequest } from "@matestable/matie-server-sdk/http";

const origin = "https://source.example";
const request = (path: string, input?: unknown, extra: Record<string, string> = {}) => new Request(`${origin}/api/personal/${path}`, { method: input === undefined ? "GET" : "POST",
	headers: { ...(input === undefined ? {} : { "Content-Type": "application/json", Origin: origin }), ...extra }, body: input === undefined ? undefined : JSON.stringify(input) });

test("a fresh Site binds only an authorized setup owner, then all private requests enforce that owner", async () => {
	const f = await personalMatieFixture("owner", origin, false);
	const context = { db: f.db, userId: null as string | null, setupAllowed: false, modelKeyAvailable: false };
	try {
		assert.deepEqual(await (await personalRequest(request("status"), context)).json(), { initialized: false, owner: false, signedIn: false, setupAvailable: false });
		assert.equal((await personalRequest(request("setup", {}), context)).status, 401);
		context.userId = "owner";
		assert.equal((await personalRequest(request("setup", {}), context)).status, 403);
		context.setupAllowed = true;
		assert.equal((await personalRequest(request("setup", {}), context)).status, 200);
		const response = await personalRequest(request("state"), context), state = await response.json();
		assert.equal(state.cabinets.length, 6);
		assert.equal(state.settings.model.model, "deepseek/deepseek-v4.1-flash-1214");
		assert.equal(state.settings.version, 0);
		assert.match(response.headers.get("cache-control")!, /no-store/);
		assert.equal((await personalRequest(request("state"), { ...context, userId: "visitor" })).status, 403);
		assert.equal((await personalRequest(request("setup", {}), { ...context, userId: "visitor" })).status, 403);
		assert.equal((await personalRequest(request("export"), { ...context, userId: null })).status, 401);
		assert.equal((await personalRequest(request("taste/cabinet", { name: "Bad origin" }, { Origin: "https://other.example" }), context)).status, 403);
		assert.equal((await f.store.read()).cabinets.length, 0);
	} finally { f.sqlite.close(); }
});

test("the actual private API saves fields, rejects stale changes, exposes owner evidence and exports a portable backup", async () => {
	const f = await personalMatieFixture("owner", origin), context = { db: f.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false };
	try {
		const doc = await (await personalRequest(request("document?cabinet=flavour"), context)).json();
		const field = doc.fields.find((field: any) => field.id === "flavour:judgments");
		const change = { cabinet: "flavour", field: field.id, value: "I prefer clean broths.", version: field.version };
		assert.equal((await personalRequest(request("taste/field", change), context)).status, 200);
		assert.equal((await personalRequest(request("taste/field", { ...change, value: "Stale" }), context)).status, 409);
		const saved = await (await personalRequest(request("document?cabinet=flavour"), context)).json();
		const judgment = saved.fields.find((field: any) => field.id === change.field);
		assert.equal(judgment.value, change.value);
		assert.equal(judgment.evidence[0].sourceText, change.value);
		const backup = await personalRequest(request("export"), context), archive = await backup.json();
		assert.equal(archive.memories[0].text, change.value);
		assert.equal(archive.character.name, "Matie");
		assert.match(backup.headers.get("content-disposition")!, /attachment/);
		assert.doesNotMatch(JSON.stringify(archive), /owner_id|draftScope|modelKeyAvailable|private_key/);
	} finally { f.sqlite.close(); }
});

test("settings retain explicit provider selection but never accept a model key through stored settings", async () => {
	const f = await personalMatieFixture("owner", origin), context = { db: f.db, userId: "owner", setupAllowed: false, modelKeyAvailable: true };
	try {
		const settings = await (await personalRequest(request("settings"), context)).json();
		const changed = { ...settings, character: { ...settings.character, name: "Scout" } };
		assert.equal((await personalRequest(request("settings", { ...changed, apiKey: "not-a-real-key" }), context)).status, 400);
		assert.equal((await personalRequest(request("settings", changed), context)).status, 200);
		assert.equal((await personalRequest(request("settings", changed), context)).status, 409);
		const state = await (await personalRequest(request("state"), context)).json();
		assert.equal(state.settings.character.name, "Scout");
		assert.equal(state.modelKeyAvailable, true);
		assert.equal(state.settings.model.baseUrl, "https://openrouter.ai/api/v1");
		assert.doesNotMatch(JSON.stringify(state), /not-a-real-key/);
	} finally { f.sqlite.close(); }
});

test("HTTP JSON media types accept case and parameters without accepting JSONP", async () => {
 const f = await personalMatieFixture("owner", origin), context = { db: f.db, userId: "owner", setupAllowed: false, modelKeyAvailable: false };
 try {
  for (const type of ["application/jsonp", "application/json-invalid", "text/plain"]) {
   assert.equal((await personalRequest(request("taste/cabinet", { name: "Media type fixture" }, { "Content-Type": type }), context)).status, 415);
  }
  assert.equal((await f.store.read()).cabinets.length, 0);
  const invalidUtf8 = new Request(`${origin}/api/personal/taste/cabinet`, { method: "POST", headers: { "Content-Type": "application/json" },
   body: new Uint8Array([...new TextEncoder().encode('{"name":"'), 0xff, ...new TextEncoder().encode('"}')]) });
  assert.equal((await personalRequest(invalidUtf8, context)).status, 400);
  assert.equal((await f.store.read()).cabinets.length, 0);
  assert.equal((await personalRequest(request("taste/cabinet", { name: "Media type fixture" }, { "Content-Type": "Application/JSON; charset=UTF-8" }), context)).status, 200);
 } finally { f.sqlite.close(); }
});
