import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { personalPublicTaste } from "@matestable/matie-server-sdk/taste";
import { PersonalTasteTransfer } from "@matestable/matie-server-sdk/transfer";
import { tasteArchiveDigest, validateTasteArchive, MAX_TASTE_ARCHIVE_BYTES } from "@matestable/matie-server-sdk/archive";

const source = { reference: "owner:one", kind: "owner", title: "Your note", text: "I prefer gentle acidity.", direct: true };
const memories = [{ text: source.text, category: "Food & flavour", basis: "statement" }];

test("archives round-trip evidence, corrections, tombstones, custom fields and public wording without owner credentials", async () => {
	const a = await personalMatieFixture(), b = await personalMatieFixture("different-site-owner", "https://destination.example");
	try {
		let state = await a.store.remember(source, memories), id = state.memories[0].id;
		state = await a.store.project({ entries: [{ field: "flavours", text: "Gentle acidity", sources: [id] }] }, state.revision);
		state = await a.store.editPublic("flavours", "I value balance.", state.revision);
		await a.store.edit(id, { version: 1, text: "I prefer clean broths." });
		await a.store.edit(id, { version: 2, remove: true });
		state = await a.store.addCabinet("Bread");
		await a.store.addField(state.cabinets[0].id, "Crumb");
		const archive = await a.transfer.export();
		assert.equal(archive.revisions.length, 2);
		assert.doesNotMatch(JSON.stringify(archive), /owner_id|site-owner|private_key|last_mutation/);
		const restored = await b.transfer.restore(JSON.parse(JSON.stringify(archive)));
		const before = await b.store.read();
		assert.equal(before.writable, false);
		assert.equal(before.cabinets[0].name, "Bread"); assert.equal(before.fields[0].label, "Crumb");
		assert.equal(personalPublicTaste(before).flavours, "");
		assert.equal(JSON.parse(before.profile.edits_json).flavours.text, "I value balance.");
		await assert.rejects(b.store.addCabinet("New"), { code: "TASTE_BACKUP_READ_ONLY" });
		await b.transfer.recoverBackup(restored.transferId, "replace-unavailable-source");
		await b.store.remember(source, memories);
		assert.equal((await b.store.read()).memories.filter(memory => !memory.deleted_at).length, 0);
		const exported = await b.transfer.export();
		assert.deepEqual(exported.memories, archive.memories); assert.deepEqual(exported.revisions, archive.revisions);
	} finally { a.sqlite.close(); b.sqlite.close(); }
});

for (const retention of ["retain", "delete"] as const) test(`a ${retention} handoff keeps one writer, resumes exactly, and requires the source's verified release`, async () => {
	const a = await personalMatieFixture(), b = await personalMatieFixture("new-owner", "https://destination.example");
	try {
		await a.store.remember(source, memories);
		const prepared = await a.transfer.prepare("https://destination.example", retention);
		assert.equal((await a.store.read()).writable, false);
		assert.deepEqual(await a.transfer.resume(prepared.transferId), prepared);
		const receipt = await b.transfer.restore(prepared.archive);
		assert.deepEqual(await b.transfer.restore(prepared.archive), receipt, "Network retries do not duplicate the import.");
		assert.equal((await b.store.read()).writable, false);
		await assert.rejects(a.store.edit((await a.store.read()).memories[0].id, { version: 1, text: "Racing note" }), { code: "TASTE_BACKUP_READ_ONLY" });
		await assert.rejects(b.transfer.recoverBackup(receipt.transferId, "replace-unavailable-source"), { code: "TASTE_HANDOFF_REQUIRED" });
		await assert.rejects(a.transfer.release({ ...receipt, digest: "0".repeat(64) }), { code: "TASTE_RECEIPT_INVALID" });
		const release = await a.transfer.release(receipt);
		assert.deepEqual(await a.transfer.release(receipt), release);
		await assert.rejects(b.transfer.activate({ ...release, signature: "A".repeat(86) }), { code: "TASTE_RELEASE_INVALID" });
		await b.transfer.activate(release); await b.transfer.activate(release);
		assert.equal((await b.store.read()).writable, true); assert.equal((await a.store.read()).writable, false);
		assert.equal((await a.store.read()).memories.length, retention === "retain" ? 1 : 0);
		assert.equal((await b.store.read()).memories.length, 1);
		await assert.rejects(a.transfer.cancel(prepared.transferId), { code: "TASTE_TRANSFER_CLOSED" });
		assert.equal(a.sqlite.prepare("SELECT private_key_json FROM matie_personal_transfers").get().private_key_json, null);
	} finally { a.sqlite.close(); b.sqlite.close(); }
});

test("failed restoration leaves the source frozen and destination empty, then cancellation safely resumes the source", async () => {
	const a = await personalMatieFixture(), b = await personalMatieFixture("new-owner", "https://destination.example");
	try {
		await a.store.remember(source, memories);
		const prepared = await a.transfer.prepare("https://destination.example", "delete");
		b.sqlite.exec("CREATE TRIGGER fail_import BEFORE INSERT ON matie_personal_memories BEGIN SELECT RAISE(ABORT,'storage failure'); END;");
		await assert.rejects(b.transfer.restore(prepared.archive), /storage failure/);
		assert.equal((await b.store.read()).sources.length, 0); assert.equal((await b.store.read()).writable, true);
		assert.equal((await a.store.read()).memories.length, 1); assert.equal((await a.store.read()).writable, false);
		await a.transfer.cancel(prepared.transferId);
		assert.equal((await a.store.read()).writable, true);
		await assert.rejects(a.transfer.release({ transferId: prepared.transferId, digest: prepared.digest, destination: "https://destination.example" }), { code: "TASTE_TRANSFER_CLOSED" });
	} finally { a.sqlite.close(); b.sqlite.close(); }
});

test("archives reject credential fields, missing sources, duplicate IDs and oversized inputs before changing a destination", async () => {
	const f = await personalMatieFixture();
	try {
		await f.store.remember(source, memories);
		const archive = await f.transfer.export();
		assert.throws(() => validateTasteArchive({ ...archive, apiKey: "not-a-real-key" }), { code: "TASTE_ARCHIVE_INVALID" });
		assert.throws(() => validateTasteArchive({ ...archive, sources: [] }), { code: "TASTE_ARCHIVE_LINKS_INVALID" });
		assert.throws(() => validateTasteArchive({ ...archive, memories: [...archive.memories, ...archive.memories] }), { code: "TASTE_ARCHIVE_DUPLICATES" });
		assert.throws(() => validateTasteArchive({ ...archive, padding: "x".repeat(MAX_TASTE_ARCHIVE_BYTES) }), { code: "TASTE_ARCHIVE_TOO_LARGE" });
		assert.equal(tasteArchiveDigest(archive), tasteArchiveDigest(JSON.parse(JSON.stringify(archive))));
		await assert.rejects(f.transfer.restore(archive), { code: "TASTE_RESTORE_REQUIRES_EMPTY_INSTANCE" });
		await assert.rejects(new PersonalTasteTransfer(f.db, "visitor", "https://source.example").export(), { code: "TASTE_OWNER_REQUIRED" });
	} finally { f.sqlite.close(); }
});
