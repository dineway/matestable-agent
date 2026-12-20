import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import Database from "better-sqlite3";
import { PersonalTasteStore, personalPublicTaste, personalTasteFields, personalTasteDocument } from "@matestable/matie-server-sdk/taste";
import type { PersonalDatabase, Statement } from "@matestable/matie-server-sdk/storage";

async function fixture() {
	const sqlite = new Database(":memory:");
	sqlite.pragma("foreign_keys = ON");
	sqlite.exec(await readFile("packages/matie-server/migrations/0001_taste.sql", "utf8"));
	const db: PersonalDatabase = {
		all: async statement => sqlite.prepare(statement.sql).all(...(statement.values ?? [])) as any,
		batch: async statements => sqlite.transaction(() => statements.map(statement => ({ changes: sqlite.prepare(statement.sql).run(...(statement.values ?? [])).changes })))(),
	};
	const store = new PersonalTasteStore(db, "site-owner");
	await store.initialize();
	return { sqlite, db, store };
}
const source = (reference = "owner:one", text = "I enjoy bright acidity.") => ({ reference, kind: "owner", title: "Your note", direct: true, text });
const note = (text = "I enjoy bright acidity.") => ({ text, category: "Food & flavour", basis: "statement" });

test("personal Taste persists without platform accounts, shares cabinet fields and rejects other owners", async () => {
	const f = await fixture();
	try {
		const saved = await f.store.remember(source(), [note()]);
		assert.equal(saved.memories.length, 1);
		const reopened = await new PersonalTasteStore(f.db, "site-owner").read();
		assert.deepEqual(reopened, saved);
		assert.equal(personalTasteFields(saved).filter(field => field.cabinet === "constraints").length, 11);
		const stranger = new PersonalTasteStore(f.db, "visitor");
		await assert.rejects(stranger.initialize(), { code: "TASTE_OWNER_REQUIRED" });
		await assert.rejects(stranger.read(), { code: "TASTE_OWNER_REQUIRED" });
		await assert.rejects(stranger.edit(saved.memories[0].id, { version: 1, remove: true }), { code: "TASTE_OWNER_REQUIRED" });
		assert.equal((await f.store.read()).memories.length, 1);
	} finally { f.sqlite.close(); }
});

test("corrections and forgetting immediately withdraw dependent projections and source replay cannot restore them", async () => {
	const f = await fixture();
	try {
		let state = await f.store.remember(source(), [note()]);
		const id = state.memories[0].id;
		state = await f.store.project({ entries: [{ field: "flavours", text: "Enjoys bright acidity", sources: [id] }] }, state.revision);
		assert.equal(personalPublicTaste(state).flavours, "Enjoys bright acidity");
		const staleRevision = state.revision;
		state = await f.store.edit(id, { version: 1, text: "I prefer gentle acidity." });
		assert.equal(personalPublicTaste(state).flavours, "");
		await assert.rejects(f.store.project({ entries: [{ field: "flavours", text: "Enjoys bright acidity", sources: [id] }] }, staleRevision), { code: "TASTE_CHANGED" });
		await f.store.remember(source(), [note()]);
		assert.equal((await f.store.read()).memories[0].text, "I prefer gentle acidity.");
		await assert.rejects(f.store.edit(id, { version: 1, text: "A stale edit" }), { code: "TASTE_CHANGED" });
		state = await f.store.edit(id, { version: 2, remove: true });
		await f.store.remember(source(), [note()]);
		assert.equal((await f.store.read()).memories.filter(memory => !memory.deleted_at).length, 0);
		await assert.rejects(f.store.project({ entries: [{ field: "flavours", text: "Enjoys bright acidity", sources: [id] }] }, state.revision), { code: "TASTE_EVIDENCE_INVALID" });
		assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_memory_revisions").get().n, 2);
	} finally { f.sqlite.close(); }
});

test("base personas and inferences cannot become confirmed evidence; private boundaries stay out of Public Taste", async () => {
	const f = await fixture();
	try {
		await assert.rejects(f.store.remember({ ...source(), kind: "persona" }, [note()]), { code: "TASTE_EVIDENCE_INVALID" });
		await assert.rejects(f.store.remember(source(), [note("An unsupported interpretation")]), { code: "TASTE_EVIDENCE_INVALID" });
		let state = await f.store.remember({ ...source("persona:one"), kind: "persona" }, [{ ...note(), basis: "inference" }]);
		state = await f.store.remember(source("owner:allergy", "I avoid peanuts."), [{ text: "I avoid peanuts.", category: "Dietary boundaries", basis: "statement" }]);
		for (const memory of state.memories) await assert.rejects(f.store.project({ entries: [{ field: "preferences", text: memory.text, sources: [memory.id] }] }, state.revision), { code: "TASTE_EVIDENCE_INVALID" });
		assert.ok(Object.values(personalPublicTaste(state)).every(value => !value));
	} finally { f.sqlite.close(); }
});

test("custom fields remain editable and manual Public Taste wording is versioned against its evidence", async () => {
	const f = await fixture();
	try {
		let state = await f.store.addCabinet("Bread knowledge"), cabinet = state.cabinets[0];
		state = await f.store.addField(cabinet.id, "Crumb");
		const field = state.fields[0];
		state = await f.store.remember(source("owner:bread", "I like a resilient crumb."), [{ ...note("I like a resilient crumb."), cabinetId: cabinet.id, fieldKey: field.id }]);
		const id = state.memories[0].id;
		state = await f.store.project({ entries: [{ field: "knowledge", text: "Bread crumb", sources: [id] }] }, state.revision);
		state = await f.store.editPublic("knowledge", "A resilient crumb matters to me.", state.revision);
		assert.equal(personalPublicTaste(state).knowledge, "A resilient crumb matters to me.");
		state = await f.store.editPublic("knowledge", "Resilience is part of a good crumb.", state.revision);
		await assert.rejects(f.store.addCabinet("bread KNOWLEDGE"), { code: "TASTE_CABINET_EXISTS" });
		await assert.rejects(f.store.addField(cabinet.id, "crumb"), { code: "TASTE_FIELD_EXISTS" });
		state = await f.store.edit(id, { version: 1, remove: true });
		assert.equal(personalPublicTaste(state).knowledge, "", "Withdrawing the basis withdraws its manual public projection.");
		assert.equal(JSON.parse(state.profile.edits_json).knowledge.text, "Resilience is part of a good crumb.", "Repeated edits retain the original evidence basis and wording for review.");
	} finally { f.sqlite.close(); }
});

test("owners can restore automatic Public Taste without restoring withdrawn evidence", async () => {
	const f = await fixture();
	try {
		let state = await f.store.remember(source(), [note()]), id = state.memories[0].id;
		state = await f.store.project({ entries: [{ field: "flavours", text: "Bright acidity", sources: [id] }] }, state.revision);
		state = await f.store.editPublic("flavours", "A clean finish", state.revision);
		state = await f.store.resetPublic("flavours", state.revision);
		assert.equal(personalPublicTaste(state).flavours, "Bright acidity");
		state = await f.store.editPublic("flavours", "Fresh and bright", state.revision);
		state = await f.store.edit(id, { version: 1, remove: true });
		state = await f.store.resetPublic("flavours", state.revision);
		assert.equal(personalPublicTaste(state).flavours, "");
	} finally { f.sqlite.close(); }
});

test("a racing mutation cannot partly write, and a retained backup cannot accept new memories", async () => {
	const f = await fixture();
	try {
		let intercept = true;
		const racing: PersonalDatabase = { all: f.db.all, batch: async (statements: Statement[]) => {
			if (intercept && statements[0].sql.startsWith("UPDATE matie_personal_instance")) {
				intercept = false;
				await f.store.remember(source("owner:concurrent", "I enjoy broth."), [note("I enjoy broth.")]);
			}
			return f.db.batch(statements);
		} };
		await assert.rejects(new PersonalTasteStore(racing, "site-owner").remember(source(), [note()]), { code: "TASTE_CHANGED" });
		const state = await f.store.read();
		assert.equal(state.memories.length, 1); assert.equal(state.sources.length, 1);
		assert.equal(state.sources[0].reference, "owner:concurrent");
		f.sqlite.prepare("UPDATE matie_personal_instance SET writable=0,revision=revision+1").run();
		await assert.rejects(f.store.remember(source(), [note()]), { code: "TASTE_BACKUP_READ_ONLY" });
		assert.equal((await f.store.read()).sources.length, 1);
	} finally { f.sqlite.close(); }
});

test("field edits atomically replace judgments while preserving source history and rejecting stale edits", async () => {
	const f = await fixture();
	try {
		let state = await f.store.remember(source(), [note()]);
		let field = personalTasteDocument(state, "flavour").fields.find(field => field.id === "flavour:judgments")!;
		state = await f.store.saveField({ cabinet: "flavour", field: field.id, version: field.version, value: "I prefer balanced acidity." });
		assert.equal(state.memories.filter(memory => !memory.deleted_at).length, 1);
		assert.equal(personalTasteDocument(state, "flavour").fields.find(field => field.id === "flavour:judgments")!.value, "I prefer balanced acidity.");
		await assert.rejects(f.store.saveField({ cabinet: "flavour", field: field.id, version: field.version, value: "Stale" }), { code: "TASTE_CHANGED" });
		field = personalTasteDocument(state, "flavour").fields.find(field => field.id === "flavour:judgments")!;
		state = await f.store.saveField({ cabinet: "flavour", field: field.id, version: field.version, value: "" });
		assert.equal(state.memories.filter(memory => !memory.deleted_at).length, 0);
		await f.store.remember(source(), [note()]);
		assert.equal((await f.store.read()).memories.filter(memory => !memory.deleted_at).length, 0);
		const budget = personalTasteDocument(state, "constraints").fields.find(field => field.id === "constraints:everyday")!;
		await assert.rejects(f.store.saveField({ cabinet: "constraints", field: budget.id, version: budget.version, value: "wealthy" }), { code: "TASTE_NUMBER_INVALID" });
		state = await f.store.saveField({ cabinet: "constraints", field: budget.id, version: budget.version, value: "25" });
		assert.equal(personalTasteDocument(state, "constraints").fields.find(field => field.id === budget.id)!.value, "25");
		assert.ok(Object.values(personalPublicTaste(state)).every(value => !value));
	} finally { f.sqlite.close(); }
});

test("private custom-cabinet judgments retain their privacy after a whole-field edit", async () => {
	const f = await fixture();
	try {
		let state = await f.store.addCabinet("Lunch rules"), cabinet = state.cabinets[0];
		state = await f.store.remember(source("private:one", "I avoid peanuts."), [{ text: "I avoid peanuts.", category: "Dietary boundaries", basis: "statement", cabinetId: cabinet.id }]);
		const field = personalTasteDocument(state, cabinet.id).fields[0];
		state = await f.store.saveField({ cabinet: cabinet.id, field: field.id, version: field.version, value: "I avoid peanuts and cashews." });
		const current = state.memories.find(memory => !memory.deleted_at)!;
		assert.equal(current.category, "Dietary boundaries");
		await assert.rejects(f.store.project({ entries: [{ field: "preferences", text: current.text, sources: [current.id] }] }, state.revision), { code: "TASTE_EVIDENCE_INVALID" });
		await assert.rejects(f.store.remember(source("misplaced", "I avoid peanuts."), [{ text: "I avoid peanuts.", category: "Dietary boundaries", basis: "statement", fieldKey: "flavour:judgments" }]), { code: "TASTE_FIELD_INVALID" });
	} finally { f.sqlite.close(); }
});

test("personal place history stays private after capture and whole-field editing", async () => {
	const f = await fixture();
	try {
		let state = await f.store.remember(source("private:place", "My home is beside the night market."), [{ text: "My home is beside the night market.", category: "Places & experience", basis: "statement" }]);
		assert.equal(state.memories[0].category, "Places & experience");
		const field = personalTasteDocument(state, "occasions").fields.find(field => field.id === "occasions:atmosphere")!;
		state = await f.store.saveField({ cabinet: "occasions", field: field.id, version: field.version, value: "My home is beside a different market." });
		const current = state.memories.find(memory => !memory.deleted_at)!;
		assert.equal(current.category, "Places & experience");
		await assert.rejects(f.store.project({ entries: [{ field: "occasions", text: current.text, sources: [current.id] }] }, state.revision), { code: "TASTE_EVIDENCE_INVALID" });
	} finally { f.sqlite.close(); }
});
