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
