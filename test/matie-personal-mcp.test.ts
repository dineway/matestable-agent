import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { personalRequest } from "@matestable/matie-server-sdk/http";

const rpc = (method: string, params: unknown = {}, headers: Record<string, string> = {}) => new Request("https://source.example/mcp", { method: "POST",
	headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2026-07-28", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 8, method, params }) });
const shared = { source: { reference: "test:shared-note", kind: "owner", title: "Lunch preference", direct: true, text: "I enjoy clean broths." },
	memories: [{ category: "Food & flavour", text: "I enjoy clean broths.", basis: "statement" }] };

test("private MCP enforces the bound owner even when a Site visitor can discover the endpoint", async () => {
	const f = await personalMatieFixture();
	const context = { db: f.db, userId: "site-owner" as string | null, modelKeyAvailable: false };
	try {
		for (const userId of [null, "visitor"]) {
			for (const method of ["server/discover", "tools/list", "tools/call"]) assert.equal((await personalMcp(rpc(method, { name: "matie_status" }), { ...context, userId })).status, userId ? 403 : 401);
		}
		const discovered = await (await personalMcp(rpc("server/discover"), context)).json();
		assert.ok(discovered.result.supportedVersions.includes("2026-07-28"));
		const tools = await (await personalMcp(rpc("tools/list"), context)).json();
		assert.ok(tools.result.tools.some((tool: any) => tool.name === "matie_remember" && !tool.annotations.readOnlyHint));
		assert.equal((await personalMcp(rpc("tools/call", { name: "matie_remember", arguments: shared }, { Origin: "https://unrelated.example" }), context)).status, 403);
		const wrong = await (await personalMcp(rpc("tools/call", { name: "matie_remember", arguments: { ...shared, biography: "unwanted" } }), context)).json();
		assert.equal(wrong.error.code, -32602);
		assert.equal((await f.store.read()).memories.length, 0);
	} finally { f.sqlite.close(); }
});

test("Codex and the web use one Taste, preserving correction conflicts and forgetting across source replay", async () => {
	const f = await personalMatieFixture(), context = { db: f.db, userId: "site-owner", modelKeyAvailable: false };
	const call = async (name: string, args: unknown = {}) => (await (await personalMcp(rpc("tools/call", { name, arguments: args }), context)).json()).result;
	try {
		assert.equal((await call("matie_remember", shared)).isError, false);
		const web = await (await personalRequest(new Request("https://source.example/api/personal/document?cabinet=flavour"), { ...context, setupAllowed: false })).json();
		assert.equal(web.fields.find((field: any) => field.id === "flavour:judgments").value, shared.source.text);
		const first = (await call("matie_recall", { query: "broths" })).structuredContent.memories[0];
		assert.equal(first.version, 1);
		assert.equal((await call("matie_correct", { id: first.id, version: 1, text: "I prefer a rich broth in winter." })).isError, false);
		const conflict = await call("matie_correct", { id: first.id, version: 1, text: "Stale edit" });
		assert.equal(JSON.parse(conflict.content[0].text).error, "TASTE_CHANGED");
		assert.equal((await call("matie_forget", { id: first.id, version: 2 })).isError, false);
		await call("matie_remember", shared);
		assert.equal((await call("matie_recall")).structuredContent.total, 0);
		await f.transfer.prepare("https://destination.example", "retain");
		const frozen = await call("matie_remember", { ...shared, source: { ...shared.source, reference: "new:while-frozen" } });
		assert.equal(frozen.isError, true);
		assert.equal((await call("matie_status")).structuredContent.writable, false);
	} finally { f.sqlite.close(); }
});

test("custom fields stay discoverable inside their cabinet and raw source context is returned only on explicit cabinet reads", async () => {
	const f = await personalMatieFixture(), context = { db: f.db, userId: "site-owner", modelKeyAvailable: true };
	const call = async (name: string, args: unknown = {}) => (await (await personalMcp(rpc("tools/call", { name, arguments: args }), context)).json()).result.structuredContent;
	try {
		await call("matie_add_field", { cabinet: "craft", label: "Broth techniques" });
		const doc = await call("matie_taste_cabinet", { cabinet: "craft" }), field = doc.fields.find((field: any) => field.label === "Broth techniques");
		await call("matie_replace_field", { cabinet: "craft", field: field.id, version: field.version, value: "I value clear stocks." });
		const recalled = await call("matie_recall", { cabinet: "craft" });
		assert.equal(recalled.total, 1); assert.equal(recalled.memories[0].text, "I value clear stocks.");
		assert.equal(recalled.memories[0].source.text, undefined);
		assert.doesNotMatch(JSON.stringify(await call("matie_status")), /owner_id|private_key|apiKey|site-owner/);
	} finally { f.sqlite.close(); }
});

const confirmed = {
 format: "matie-agent/1", runId: "7189afcb-66ec-41cb-a94c-380d0179aed9",
 name: "Juniper", city: "melbourne", avatar: "bird/shadebird",
 choice: { playground: "self-hosted", custody: "independent" },
 taste: { flavours: ["Sharp citrus in a clear broth."], limits: ["Leave out raw onion."] },
};

test("a private deployment connects the chat profile once, before the owner's first visit", async () => {
 const f = await personalMatieFixture("site-owner", undefined, false);
 const context = { db: f.db, userId: "site-owner", modelKeyAvailable: false, agentSetupAllowed: true };
 const setup = (profile: unknown, userId = context.userId) =>
  personalMcp(rpc("tools/call", { name: "matie_connect_playground", arguments: profile }), { ...context, userId });
 try {
  const closed = await personalMcp(rpc("tools/list"), { ...context, agentSetupAllowed: false });
  assert.equal(closed.status, 403);
  assert.equal((await personalMcp(rpc("tools/list"), { ...context, userId: null })).status, 401);
  const list = await (await personalMcp(rpc("tools/list"), context)).json();
  assert.deepEqual(list.result.tools.map((t: {name:string}) => t.name), ["matie_connect_playground"]);
  const denied = await (await personalMcp(rpc("tools/call", { name: "matie_status" }), context)).json();
  assert.equal(denied.error.code, -32602);
  for (const patch of [{ account: {} }, { owner: "someone-else" }, { avatar: "unknown/look" },
   { choice: { playground: "self-hosted", custody: "hosted" } }, { taste: { hidden: "not approved" } }]) {
   assert.equal((await (await setup({ ...confirmed, ...patch })).json()).error.code, -32602);
  }
  const mismatch = await (await personalMcp(rpc("tools/call", {name:"matie_connect_playground", arguments:confirmed}), { ...context, deploymentPreset:"cat/dimo" })).json();
  assert.equal(mismatch.result.isError, true);
  assert.match(mismatch.result.content[0].text, /MATIE_PRESET_MISMATCH/);
  const first = await (await setup(confirmed)).json();
  assert.deepEqual(first.result.structuredContent, {
   runId: confirmed.runId, name: confirmed.name, city: confirmed.city, avatar: confirmed.avatar,
   memoryCount: 2, playgroundReady: true, modelKeyAvailable: false,
  });
  assert.doesNotMatch(JSON.stringify(first), /onion|broth|site-owner/);
  assert.equal((await setup(confirmed, "other-user")).status, 403);
  const initial = await f.store.read();
  assert.equal(initial.memories.length, 2);
  assert.equal(initial.sources.length, 1);
  const note = initial.memories.find(memory => memory.text.includes("onion"))!;
  await f.store.edit(note.id, { version: 1, text: "Grilled onion is fine." });
  assert.equal((await (await setup(confirmed)).json()).result.isError, false);
  assert.equal((await (await setup({ ...confirmed, name: "Another" })).json()).result.isError, true);
  assert.equal((await (await setup({ ...confirmed, runId: crypto.randomUUID() })).json()).result.isError, true);
  const current = await f.store.read();
  assert.equal(current.memories.length, 2);
  assert.equal(current.memories.find(m => m.id === note.id)?.text, "Grilled onion is fine.");
  const tools = await (await personalMcp(rpc("tools/list"), { ...context, agentSetupAllowed: false })).json();
  assert.ok(tools.result.tools.some((t: any) => t.name === "matie_status"));
  assert.ok(!tools.result.tools.some((t: any) => t.name === "matie_connect_playground"));
  const status = await personalRequest(new Request("https://source.example/api/personal/status"), { ...context, setupAllowed: false });
  assert.deepEqual(await status.json(), { initialized: true, owner: true, signedIn: true, setupAvailable: false });
 } finally { f.sqlite.close(); }
});

test("a failed Playground import leaves no owner, identity or private notes behind", async () => {
 const f = await personalMatieFixture("site-owner", undefined, false);
 try {
  const context = { db: f.db, userId: "site-owner", modelKeyAvailable: false, agentSetupAllowed: true };
  f.sqlite.exec("CREATE TRIGGER abort_handoff BEFORE INSERT ON matie_personal_memories BEGIN SELECT RAISE(ABORT,'fixture'); END");
  const setup = () => personalMcp(rpc("tools/call", { name: "matie_connect_playground", arguments: confirmed }), context);
  const error = await (await setup()).json();
  assert.equal(error.result.isError, true);
  for (const table of ["matie_personal_instance", "matie_personal_settings", "matie_personal_sources", "matie_game_account"])
   assert.equal(f.sqlite.prepare("SELECT count(*) FROM " + table).pluck().get(), 0);
  f.sqlite.exec("DROP TRIGGER abort_handoff");
  assert.equal((await (await setup()).json()).result.structuredContent.memoryCount, 2);
 } finally { f.sqlite.close(); }
});
