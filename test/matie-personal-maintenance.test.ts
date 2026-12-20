import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { PersonalMaintenance } from "@matestable/matie-server-sdk/maintenance";
import { PersonalMaintenanceKeys, maintenanceOwner } from "@matestable/matie-server-sdk/maintenance/keys";
import { personalPublicTaste } from "@matestable/matie-server-sdk/taste";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import type { PersonalTextModel } from "@matestable/matie-server-sdk/model";

async function note(f: Awaited<ReturnType<typeof personalMatieFixture>>, text: string, category = "Food & flavour", basis = "statement") {
	return f.store.remember({ reference: `owner:${crypto.randomUUID()}`, title: "Deliberate note", kind: "owner", direct: true, text }, [{ text, category, basis }]);
}
const summary = (context: any, text?: string) => ({ entries: context.batch.length ? [{ field: "flavours", text: text ?? context.batch.at(-1).text, sources: [context.batch.at(-1).id] }] : context.previous });

test("maintenance resumes saved batches and does not re-run a completed input or send private source context", async () => {
	const f = await personalMatieFixture(), calls: any[] = [];
	const model: PersonalTextModel = async function* (request) { const context = JSON.parse(request.messages[0].content); calls.push(context); yield JSON.stringify(summary(context)); };
	try {
		for (let i = 0; i < 51; i++) await note(f, `Culinary observation ${i}: I appreciate balanced broth.`);
		await note(f, "PRIVATE_BUDGET_450", "Budget & occasions");
		await note(f, "PRIVATE_ALLERGY", "Dietary boundaries");
		await note(f, "PRIVATE_VOICE", "Editorial voice");
		await note(f, "PRIVATE_LOCATION", "Places & experience");
		await note(f, "TENTATIVE_PREFERENCE", "Food & flavour", "inference");
		const first = await new PersonalMaintenance(f.db, "site-owner", { model }).run();
		assert.equal(first.state, "pending"); assert.equal(first.processed, 24); assert.equal(first.total, 51);
		assert.equal(personalPublicTaste(await f.store.read()).flavours, "", "An intermediate draft is not a published projection.");
		const resumed = new PersonalMaintenance(f.db, "site-owner", { model });
		assert.equal((await resumed.run({ steps: 4 })).state, "current");
		assert.equal(calls.length, 3);
		assert.equal(new Set(calls.flatMap(context => context.batch.map((entry: any) => entry.id))).size, 51);
		assert.doesNotMatch(JSON.stringify(calls), /PRIVATE_|TENTATIVE_|owner:/);
		await resumed.run({ retry: true, steps: 4 }); assert.equal(calls.length, 3);
	} finally { f.sqlite.close(); }
});

test("overlapping calls share a lease and a forgotten judgment never publishes after generation", async () => {
	const f = await personalMatieFixture(); let start!: () => void, finish!: () => void, calls = 0;
	const started = new Promise<void>(resolve => { start = resolve; }), release = new Promise<void>(resolve => { finish = resolve; });
	const model: PersonalTextModel = async function* (request) { calls++; start(); await release; yield JSON.stringify(summary(JSON.parse(request.messages[0].content))); };
	try {
		const state = await note(f, "I enjoy bright acidity.");
		const active = new PersonalMaintenance(f.db, "site-owner", { model }).run(); await started;
		assert.equal((await new PersonalMaintenance(f.db, "site-owner", { model }).run()).state, "running"); assert.equal(calls, 1);
		await f.store.edit(state.memories[0].id, { version: 1, remove: true }); finish();
		assert.equal((await active).state, "pending");
		assert.equal(personalPublicTaste(await f.store.read()).flavours, "");
		assert.equal((await new PersonalMaintenance(f.db, "site-owner", { model }).run()).state, "current");
		assert.equal(calls, 1);
	} finally { finish?.(); f.sqlite.close(); }
});

test("an expired worker cannot overwrite a newer completed maintenance result", async () => {
	const f = await personalMatieFixture(); let now = Date.now(), start!: () => void, finish!: () => void;
	const started = new Promise<void>(resolve => { start = resolve; }), release = new Promise<void>(resolve => { finish = resolve; });
	const old: PersonalTextModel = async function* (request) { start(); await release; yield JSON.stringify(summary(JSON.parse(request.messages[0].content), "Old attempt")); };
	const fresh: PersonalTextModel = async function* (request) { yield JSON.stringify(summary(JSON.parse(request.messages[0].content), "New attempt")); };
	try {
		await note(f, "I value balanced broth.");
		const active = new PersonalMaintenance(f.db, "site-owner", { model: old, now: () => now }).run(); await started;
		now += 50_000;
		assert.equal((await new PersonalMaintenance(f.db, "site-owner", { model: fresh, now: () => now }).run()).state, "current");
		finish(); await active;
		assert.equal(personalPublicTaste(await f.store.read()).flavours, "New attempt");
	} finally { finish?.(); f.sqlite.close(); }
});

test("manual wording survives unrelated updates and a removed basis cannot be revived through an edit", async () => {
	const f = await personalMatieFixture(); const contexts: any[] = [];
	const model: PersonalTextModel = async function* (request) {
		const context = JSON.parse(request.messages[0].content); contexts.push(context);
		const entries = context.batch.filter((note: any) => note.category === "Ingredients & techniques").map((note: any) => ({ field: "knowledge", text: note.text, sources: [note.id] }));
		if (context.edits.flavours) entries.push({ field: "flavours", text: context.edits.flavours.text, sources: ["edit:flavours", ...context.edits.flavours.dependsOn] });
		else if (!entries.length && context.batch.length) entries.push(...summary(context).entries);
		yield JSON.stringify({ entries });
	};
	try {
		const state = await note(f, "I appreciate balanced acidity."); const id = state.memories[0].id;
		const maintenance = new PersonalMaintenance(f.db, "site-owner", { model }); await maintenance.run();
		await f.store.editPublic("flavours", "Balance makes this cup worth returning for.", (await f.store.read()).revision);
		await note(f, "Gentle simmering helps keep a broth clear.", "Ingredients & techniques");
		await maintenance.run(); assert.equal(personalPublicTaste(await f.store.read()).flavours, "Balance makes this cup worth returning for.");
		await f.store.edit(id, { version: 1, remove: true });
		assert.equal(personalPublicTaste(await f.store.read()).flavours, "");
		await maintenance.run(); assert.equal(contexts.at(-1).edits.flavours, undefined);
		assert.equal(personalPublicTaste(await f.store.read()).flavours, "");
		await f.store.editPublic("flavours", "I now prefer mellow cups.", (await f.store.read()).revision);
		assert.equal(personalPublicTaste(await f.store.read()).flavours, "I now prefer mellow cups.", "An explicit new owner edit can establish a new basis.");
	} finally { f.sqlite.close(); }
});

test("failed generation pauses without automatic billing retries and an explicit retry uses saved work", async () => {
	const f = await personalMatieFixture(); let valid = false, calls = 0;
	const model: PersonalTextModel = async function* (request) { calls++; yield valid ? JSON.stringify(summary(JSON.parse(request.messages[0].content))) : "invalid model output"; };
	try {
		await note(f, "I enjoy a crisp crust.");
		const maintenance = new PersonalMaintenance(f.db, "site-owner", { model });
		const failed = await maintenance.run(); assert.equal(failed.state, "needs-attention"); assert.equal(failed.error?.code, "MATIE_PUBLIC_RESULT_INVALID");
		await maintenance.run(); assert.equal(calls, 1);
		valid = true; assert.equal((await maintenance.run({ retry: true })).state, "current"); assert.equal(calls, 2);
		assert.equal((await f.store.read()).memories.length, 1);
	} finally { f.sqlite.close(); }
});

test("HTTP saves return before deferred maintenance and remote keys grant only maintenance access", async () => {
	const f = await personalMatieFixture(); let finish!: () => void;
	const release = new Promise<void>(resolve => { finish = resolve; }), work: Promise<unknown>[] = [];
	const model: PersonalTextModel = async function* (request) { await release; yield JSON.stringify(summary(JSON.parse(request.messages[0].content))); };
	const owner = { db: f.db, userId: "site-owner", modelKeyAvailable: true, setupAllowed: false, model, defer: (job: Promise<unknown>) => { work.push(job); } };
	const request = (path: string, body?: unknown, token?: string) => new Request(`https://source.example/api/personal/${path}`, { method: body ? "POST" : "GET",
		headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { "Matie-Maintenance-Key": token } : {}) }, body: body ? JSON.stringify(body) : undefined });
	try {
		const saved = await personalRequest(request("taste/remember", { source: { reference: "owner:first", kind: "owner", title: "A note", text: "I enjoy broth.", direct: true }, memories: [{ text: "I enjoy broth.", category: "Food & flavour", basis: "statement" }] }), owner);
		assert.equal(saved.status, 200); assert.equal((await f.store.read()).memories.length, 1); assert.equal(work.length, 1);
		finish(); await Promise.all(work);
		const keys = new PersonalMaintenanceKeys(f.db, "site-owner"), created = await keys.create("Agent schedule");
		assert.doesNotMatch(JSON.stringify(await keys.list()), /matie-maint-|token_hash/);
		assert.notEqual(f.sqlite.prepare("SELECT token_hash FROM matie_personal_maintenance_keys").get().token_hash, created.token);
		const remote = { ...owner, userId: null, defer: undefined };
		assert.equal((await personalRequest(request("maintenance/status"), remote)).status, 401);
		assert.equal((await personalRequest(request("maintenance/run", {}, created.token), remote)).status, 200);
		const status = await (await personalRequest(request("maintenance/status", undefined, created.token), remote)).json();
		assert.equal(status.state, "current"); assert.doesNotMatch(JSON.stringify(status), /broth|site-owner|matie-maint-/);
		for (const path of ["state", "export", "chat", "maintenance/keys"]) assert.equal((await personalRequest(request(path, undefined, created.token), remote)).status, 401);
		assert.equal((await personalRequest(request("taste/remember", {}, created.token), remote)).status, 401);
		assert.doesNotMatch(JSON.stringify(await f.transfer.export()), /matie-maint-|token_hash|Agent schedule/);
		await keys.revoke(created.id);
		assert.equal((await personalRequest(request("maintenance/run", {}, created.token), remote)).status, 401);
	} finally { finish?.(); await Promise.allSettled(work); f.sqlite.close(); }
});

for (const retention of ["retain", "delete"] as const) test(`a ${retention} handoff removes queued private drafts and revokes the old maintenance client`, async () => {
	const f = await personalMatieFixture(), destination = await personalMatieFixture("new-owner", "https://destination.example");
	try {
		await note(f, "I enjoy a crisp crust.");
		const key = await new PersonalMaintenanceKeys(f.db, "site-owner").create("Old scheduled client");
		f.sqlite.prepare("INSERT INTO matie_personal_maintenance(id) VALUES('public-taste')").run();
		f.sqlite.prepare("UPDATE matie_personal_maintenance SET state='running',draft_json='[\"private temporary wording\"]',lease_token='old-worker',lease_until=?").run(Date.now() + 40_000);
		const prepared = await f.transfer.prepare("https://destination.example", retention);
		const receipt = await destination.transfer.restore(prepared.archive);
		await f.transfer.release(receipt);
		const task = f.sqlite.prepare("SELECT * FROM matie_personal_maintenance").get();
		assert.equal(task.draft_json, "[]"); assert.equal(task.lease_token, null);
		await assert.rejects(maintenanceOwner(f.db, new Request("https://source.example/api/personal/maintenance/status", { headers: { "Matie-Maintenance-Key": key.token } }), null), { code: "MATIE_MAINTENANCE_AUTH_REQUIRED" });
		assert.equal(destination.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_maintenance_keys").get().n, 0);
	} finally { f.sqlite.close(); destination.sqlite.close(); }
});
