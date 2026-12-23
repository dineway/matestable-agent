import { archiveDefaultAvatarSource, isDefaultAvatarSource } from "@matestable/matie-contracts/avatar";
import { savedVenuesAvailable } from "./saved-venues.js";
import { chatPreferencesAvailable } from "./chat-preferences.js";
import { chatFilesAvailable } from "./chat-files.js";
import { PersonalTranscriptFiles } from "./transcript-files.ts";
import { transcriptsAvailable, readOriginalTranscripts, transcriptRows, transcriptMessageRows } from "./transcripts.ts";
import { PersonalAvatarArchive, type AvatarArchiveOptions } from "../avatar/archive.ts";
import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { personalTasteOwner, PersonalTasteStore } from "./taste-store.ts";
import { buildTasteArchive, storedMemory, tasteArchiveDigest, validateTasteArchive, supportedTasteArchiveVersion, defaultTasteArchiveVersion, type TasteArchiveVersion } from "./taste-archive.ts";
import type { PersonalDatabase, SqlValue, Statement } from "./database.ts";
import { PersonalSettingsStore, defaultPersonalModel } from "./settings.ts";
import { personalAvatarsAvailable } from "../avatar/personal.ts";
import { personalBranchesAvailable } from "../chat/branches.js";
import { readPortableChats, restoredChatRows } from "./chat-archive.ts";
import { consolidationAvailable } from "./consolidation-data.ts";

import { TasteTransferSource, tasteReleaseSchema, verifyTasteRelease, type TasteRelease, type TasteTransferRecord as Transfer } from "../taste/transfer-source.ts";
export { tasteReleaseSchema, type TasteRelease } from "../taste/transfer-source.ts";
const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND last_mutation=?)";

function insertRows(table: string, rows: Record<string, SqlValue>[], mutation: string): Statement[] {
	if (!rows.length) return [];
	const columns = Object.keys(rows[0]);
 const batches: string[] = []; let batch: Record<string, SqlValue>[] = [], size = 2;
 for (const row of rows) {
  const bytes = Buffer.byteLength(JSON.stringify(row)) + 1;
  if (bytes > 1_500_000) throw new ApiError(413, "TASTE_RECORD_TOO_LARGE", "A record is too large for portable storage. No data was restored.");
  if (size + bytes > 1_500_000) { batches.push(JSON.stringify(batch)); batch = []; size = 2; }
  batch.push(row); size += bytes;
 }
 if (batch.length) batches.push(JSON.stringify(batch));
 return batches.map(rows => ({ sql: `INSERT INTO ${table}(${columns.join(",")}) SELECT ${columns.map(column => `json_extract(value,'$.${column}')`).join(",")} FROM json_each(?) WHERE ${guard}`, values: [rows, mutation] }));
}

export class PersonalTasteTransfer {
	private store: PersonalTasteStore;
	private assets: PersonalAvatarArchive;
 private originalFiles: PersonalTranscriptFiles;
	private source: TasteTransferSource<Awaited<ReturnType<PersonalTasteStore["read"]>>>;
	constructor(private db: PersonalDatabase, private ownerId: string, private origin: string, assets: AvatarArchiveOptions = {}) {
		this.store = new PersonalTasteStore(db, ownerId);
		this.assets = new PersonalAvatarArchive(db, assets);
  this.originalFiles = new PersonalTranscriptFiles(db, assets.storage, keys => this.assets.cleanup(keys));
		this.source = new TasteTransferSource({
			read: () => this.store.read(), export: (version, options) => this.export(version, options?.includeHistory), load: id => this.transfer(id, "outbound"),
			freeze: (record, revision) => this.freezeSource(record, revision),
			release: (record, release) => this.releaseSource(record, release), cancel: record => this.cancelSource(record),
		}, origin);
	}

	async export(version: TasteArchiveVersion = defaultTasteArchiveVersion, includeHistory = false) {
		supportedTasteArchiveVersion(version);
		if (includeHistory && version < 3) throw new ApiError(400, "TASTE_HISTORY_VERSION_REQUIRED", "Choose an archive format supporting private conversations.");
		if (includeHistory && version >= 4 && !await consolidationAvailable(this.db)) throw new ApiError(426, "TASTE_CONSOLIDATION_UNAVAILABLE", "Update the source storage before using version 4 conversation transfers.");
		const snapshot = await this.store.read();
		if (version === 6 && !await transcriptsAvailable(this.db)) throw new ApiError(426, "TASTE_TRANSCRIPTS_UNAVAILABLE", "Update this instance before exporting original conversations.");
		if (version >= 5 && !await this.assets.available()) throw new ApiError(426, "TASTE_AVATAR_MIGRATION_REQUIRED", "Update this instance before creating portable avatar backups.");
		await this.assets.cleanup();
		const settings = await new PersonalSettingsStore(this.db, this.ownerId).read();
		if (version < 5 && await personalAvatarsAvailable(this.db) && (await this.db.all({ sql: "SELECT id FROM matie_personal_avatars WHERE json_extract(image_json,'$.src')=? LIMIT 1", values: [settings.character.avatar.src] })).length)
			throw new ApiError(409, "TASTE_AVATAR_ASSET_REQUIRED", "This character uses a file stored in your Site. Its portable asset export must be included before moving Taste; no incomplete backup was created.");
		const revisions = await this.db.all<{ memory_id: string; version: number; data_json: string; created_at: string }>({ sql: "SELECT * FROM matie_personal_memory_revisions ORDER BY memory_id,version" });
		const history = version === 3 || version >= 4 && includeHistory ? await readPortableChats(this.db, this.origin) : undefined;
		const { character } = settings;
		const archiveCharacter = isDefaultAvatarSource(character.avatar.src)
			? { ...character, avatar: { ...character.avatar, src: archiveDefaultAvatarSource } } : character;
		const portable = version >= 5 ? await this.assets.export(archiveCharacter) : { character: archiveCharacter, avatars: [] };
		const transcripts = includeHistory ? await readOriginalTranscripts(this.db, this.originalFiles) : undefined;
		if ((await personalTasteOwner(this.db, this.ownerId)).revision !== snapshot.revision) throw new ApiError(409, "TASTE_CHANGED", "Taste changed during export. Try again.");
		return buildTasteArchive(snapshot, this.origin, revisions, null, portable.character, version, history, portable.avatars, transcripts);
	}

	private async transfer(id: string, direction: Transfer["direction"]) {
		await this.store.read();
		const [transfer] = await this.db.all<Transfer>({ sql: "SELECT * FROM matie_personal_transfers WHERE id=? AND direction=?", values: [id, direction] });
		if (!transfer) throw new ApiError(404, "TASTE_TRANSFER_NOT_FOUND", "This transfer is unavailable.");
		return transfer;
	}

	async status() {
		const snapshot = await personalTasteOwner(this.db, this.ownerId);
		await this.assets.cleanup();
		const transfers = await this.db.all<Pick<Transfer, "id" | "direction" | "state" | "digest" | "origin" | "destination" | "retention" | "updated_at">>({
			sql: "SELECT id,direction,state,digest,origin,destination,retention,updated_at FROM matie_personal_transfers ORDER BY created_at DESC LIMIT 20",
		});
		const writable = Boolean(snapshot.writable);
  const canReceive = writable && !transfers.length && await this.isEmpty();
  return { writable, revision: snapshot.revision, transfers, canReceive };
	}

	prepare(destination: string, retention: "retain" | "delete", version: TasteArchiveVersion = defaultTasteArchiveVersion, includeHistory = false) {
		return this.source.prepare(destination, retention, version, { includeHistory });
	}
	resume(id: string) { return this.source.resume(id); }
	async release(receipt: { transferId: string; digest: string; destination: string }) { const release = await this.source.release(receipt); await this.assets.cleanup(); return release; }
	cancel(id: string) { return this.source.cancel(id); }

	private async freezeSource(record: Transfer, expectedRevision: number) {
		const mutation = randomUUID();
		const results = await this.db.batch([
			{ sql: "UPDATE matie_personal_instance SET revision=revision+1,writable=0,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?",
				values: [mutation, record.created_at, this.ownerId, expectedRevision] },
			...insertRows("matie_personal_transfers", [record], mutation),
		]);
		if (results[0].changes !== 1) throw new ApiError(409, "TASTE_CHANGED", "Taste changed before the transfer started. Try again.");
	}

	async restore(input: unknown) {
		const archive = validateTasteArchive(input), digest = tasteArchiveDigest(archive), id = archive.handoff?.id ?? digest;
		if (archive.handoff && archive.handoff.destination !== this.origin) throw new ApiError(400, "TASTE_DESTINATION_MISMATCH", "This transfer belongs to another personal instance.");
		const snapshot = await this.store.read();
		if (archive.version === 6 && !await transcriptsAvailable(this.db)) throw new ApiError(426, "TASTE_TRANSCRIPTS_UNAVAILABLE", "Update this instance before restoring original conversations.");
  const savedVenues = "history" in archive ? archive.history?.savedVenues : undefined;
  if (savedVenues?.length && !await savedVenuesAvailable(this.db))
   throw new ApiError(426, "MATIE_RESTAURANTS_UPDATE_REQUIRED", "Update the destination before restoring saved restaurants.");
  const preferences = "history" in archive ? archive.history?.preferences : undefined;
  if (preferences?.length && !await chatPreferencesAvailable(this.db)) throw new ApiError(426, "MATIE_CHAT_UPDATE_REQUIRED", "Update the destination before restoring pinned or archived conversations.");
  const branches = "history" in archive ? archive.history?.branches : undefined;
  if (branches?.length && !await personalBranchesAvailable(this.db)) throw new ApiError(426,"MATIE_BRANCH_UNAVAILABLE","Update this instance before restoring message versions.");
		await this.assets.cleanup();
		if ((archive.version === 5 || archive.version === 6) && !await this.assets.available()) throw new ApiError(426, "TASTE_AVATAR_MIGRATION_REQUIRED", "Update the destination before restoring portable avatar backups.");
		if ("consolidation" in archive && archive.consolidation.dismissals.length && !snapshot.consolidation)
			throw new ApiError(426, "TASTE_CONSOLIDATION_UNAVAILABLE", "Update the destination to preserve ignored Taste interpretations before restoring.");
		const [existing] = await this.db.all<Transfer>({ sql: "SELECT * FROM matie_personal_transfers WHERE id=? AND direction='inbound'", values: [id] });
		if (existing) {
			if (existing.digest !== digest) throw new ApiError(409, "TASTE_TRANSFER_CHANGED", "This transfer already contains a different archive.");
			return { transferId: id, digest, destination: this.origin, state: existing.state };
		}
		await this.requireEmpty();
		const staged = await this.assets.stage((archive.version === 5 || archive.version === 6) ? archive.avatars : [], archive.character, this.ownerId, snapshot.revision);
		const mutation = randomUUID(), at = new Date().toISOString();
  let originalRows: Awaited<ReturnType<PersonalTranscriptFiles["stage"]>>["rows"] = [];
		try {
   const originals = await this.originalFiles.stage(archive.version === 6 ? archive.transcripts.files : [], this.ownerId, snapshot.revision);
   originalRows = originals.rows; staged.keys.push(...originals.keys);
			const results = await this.db.batch([
				{ sql: `UPDATE matie_personal_instance SET revision=revision+1,writable=0,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND revision=?${staged.keys.length ? " AND (SELECT count(*) FROM matie_personal_avatar_objects WHERE object_key IN (SELECT value FROM json_each(?)) AND lease_until>?)=?" : ""}`,
					values: [mutation, at, this.ownerId, snapshot.revision, ...(staged.keys.length ? [JSON.stringify(staged.keys), Date.now(), staged.keys.length] : [])] },
				...insertRows("matie_personal_sources", archive.sources.map(source => ({ ...source, direct: Number(source.direct) })), mutation),
				...insertRows("matie_personal_cabinets", archive.cabinets, mutation), ...insertRows("matie_personal_fields", archive.fields, mutation),
				...insertRows("matie_personal_memories", archive.memories.map(storedMemory), mutation),
				...insertRows("matie_personal_memory_revisions", archive.revisions.map(({ data, ...revision }) => ({ ...revision, data_json: JSON.stringify(storedMemory(data)) })), mutation),
				...(archive.version === 6 ? [...insertRows("matie_personal_transcripts", transcriptRows(archive.transcripts), mutation), ...insertRows("matie_personal_transcript_messages", transcriptMessageRows(archive.transcripts), mutation), ...insertRows("matie_personal_transcript_files", originalRows, mutation)] : []),
				...("history" in archive && archive.history ? [...insertRows("matie_personal_chats", archive.history.chats, mutation), ...insertRows("matie_personal_turns", restoredChatRows(archive.history), mutation),
     ...(savedVenues?.length ? insertRows("matie_personal_saved_venues", savedVenues, mutation) : []),
     ...(preferences?.length ? insertRows("matie_personal_chat_preferences", preferences, mutation) : []),
     ...(branches?.length ? insertRows("matie_personal_branches", branches.map(b=>({chat_id:b.chat,table_name:b.kind,record_key:b.id,
      payload_json:JSON.stringify({value:b.target,position:b.position})})),mutation) : [])] : []),
				...("consolidation" in archive ? insertRows("matie_personal_taste_dismissals", archive.consolidation.dismissals.map(item => ({ id: item.id, kind: item.kind, evidence_json: JSON.stringify(item.evidence), dismissed_at: item.dismissedAt })), mutation) : []),
				...insertRows("matie_personal_avatars", staged.rows, mutation),
				...insertRows("matie_personal_settings", staged.character ? [{ id: "personal", version: 1, character_json: JSON.stringify(staged.character), model_json: JSON.stringify(defaultPersonalModel), showcase: 0, updated_at: at }] : [], mutation),
				{ sql: `UPDATE matie_personal_public_taste SET entries_json=?,edits_json=?,updated_at=? WHERE id='personal' AND ${guard}`,
					values: [JSON.stringify(archive.publicTaste.entries), JSON.stringify(archive.publicTaste.edits), archive.publicTaste.updated_at, mutation] },
				...insertRows("matie_personal_transfers", [{ id, direction: "inbound", state: "restored", digest, origin: archive.source.origin, destination: this.origin,
					retention: "retain", revision: snapshot.revision + 1, archive_version: archive.version, public_key_json: archive.handoff ? JSON.stringify(archive.handoff.publicKey) : null,
					private_key_json: null, release_json: null, created_at: at, updated_at: at }], mutation),
			]);
			if (results[0].changes !== 1) throw new ApiError(409, "TASTE_CHANGED", "The destination changed before restoration. Existing data is unchanged.");
		} catch (error) {
			// A lost acknowledgement is reconciled before deciding whether staged objects are disposable.
			const [saved] = await this.db.all<Transfer>({ sql: "SELECT * FROM matie_personal_transfers WHERE id=? AND direction='inbound'", values: [id] });
			await this.assets.cleanup(staged.keys);
			if (saved?.digest === digest) return { transferId: id, digest, destination: this.origin, state: saved.state };
			throw error;
		}
		await this.assets.cleanup(staged.keys);
		return { transferId: id, digest, destination: this.origin, state: "restored" };
	}

 private async isEmpty() {
  // Check for existing data without loading private conversations or the owner's full Taste.
  const optional = ["matie_personal_transcripts", "matie_personal_avatars", "matie_personal_taste_dismissals", "matie_personal_saved_venues"];
  const tables = await this.db.all<{ name: string }>({
   sql: "SELECT name FROM sqlite_master WHERE type='table' AND name IN (?, ?, ?, ?)", values: optional,
  });
  const conditions = optional.filter(name => tables.some(row => row.name === name))
   .map(name => " AND NOT EXISTS (SELECT 1 FROM " + name + ")").join("");
  const [row] = await this.db.all<{ available: number }>({
   sql: `SELECT NOT EXISTS (SELECT 1 FROM matie_personal_transfers)
    AND NOT EXISTS (SELECT 1 FROM matie_personal_chats)
    AND NOT EXISTS (SELECT 1 FROM matie_personal_settings WHERE version > 0)
    AND NOT EXISTS (SELECT 1 FROM matie_personal_memories)
    AND NOT EXISTS (SELECT 1 FROM matie_personal_sources)
    AND NOT EXISTS (SELECT 1 FROM matie_personal_cabinets)
    AND NOT EXISTS (SELECT 1 FROM matie_personal_fields)
    AND EXISTS (SELECT 1 FROM matie_personal_public_taste WHERE id='personal' AND entries_json='[]' AND edits_json='{}')
    ${conditions} AS available`,
  });
  return Boolean(row?.available);
 }
 private async requireEmpty() {
  if (!await this.isEmpty())
   throw new ApiError(409, "TASTE_RESTORE_REQUIRES_EMPTY_INSTANCE", "Restore into a new personal instance so existing Taste cannot be overwritten.");
 }
 async destination() {
  const snapshot = await personalTasteOwner(this.db, this.ownerId);
  if (!snapshot.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Use a new empty instance to receive this move.");
  await this.requireEmpty();
  return { format: "matie-destination", origin: this.origin, archiveVersions: await transcriptsAvailable(this.db) ? [6] : [5], createdAt: new Date().toISOString() };
 }

	private async releaseSource(transfer: Transfer, release: TasteRelease) {
		const mutation = randomUUID();
		const statements: Statement[] = [{ sql: "UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=0 AND revision=?",
			values: [mutation, release.issuedAt, this.ownerId, transfer.revision] }];
		if (transfer.retention === "delete") {
   if (await savedVenuesAvailable(this.db)) statements.push({sql:"DELETE FROM matie_personal_saved_venues WHERE "+guard,values:[mutation]});
   if (await chatFilesAvailable(this.db)) statements.push(
    {sql:"INSERT OR IGNORE INTO matie_personal_avatar_objects(object_key,lease_until) SELECT object_key,0 FROM matie_personal_chat_uploads WHERE "+guard,values:[mutation]},
    {sql:"DELETE FROM matie_personal_chat_uploads WHERE "+guard,values:[mutation]},
   );
   if (await transcriptsAvailable(this.db)) { statements.push(...this.originalFiles.retirement(mutation)); statements.push({ sql: `DELETE FROM matie_personal_transcripts WHERE ${guard}`, values: [mutation] }); }
			if (transfer.archive_version >= 5) statements.push(...this.assets.retirement(mutation));
			if (await consolidationAvailable(this.db)) for (const table of ["matie_personal_taste_connections", "matie_personal_taste_dismissals", "matie_personal_consolidation_receipts"])
				statements.push({ sql: `DELETE FROM ${table} WHERE ${guard}`, values: [mutation] });
			for (const table of ["matie_personal_maintenance_keys", "matie_personal_turns", "matie_personal_chats", "matie_personal_memory_revisions", "matie_personal_memories", "matie_personal_sources", "matie_personal_fields", "matie_personal_cabinets"])
				statements.push({ sql: `DELETE FROM ${table} WHERE ${guard}`, values: [mutation] });
			statements.push({ sql: `UPDATE matie_personal_public_taste SET entries_json='[]',edits_json='{}',updated_at=? WHERE ${guard}`, values: [release.issuedAt, mutation] });
		} else statements.push({ sql: `UPDATE matie_personal_maintenance_keys SET revoked_at=COALESCE(revoked_at,?) WHERE ${guard}`, values: [release.issuedAt, mutation] });
		if (await consolidationAvailable(this.db)) statements.push({ sql: `UPDATE matie_personal_consolidation SET input_key='',state='idle',lease_token=NULL,lease_until=0,error_code=NULL,error_message=NULL,updated_at=? WHERE ${guard}`, values: [release.issuedAt, mutation] });
		statements.push({ sql: `UPDATE matie_personal_maintenance SET input_key='',completed_key='',cursor=0,draft_json='[]',state='idle',lease_token=NULL,lease_until=0,error_code=NULL,error_message=NULL,updated_at=? WHERE ${guard}`, values: [release.issuedAt, mutation] });
		statements.push({ sql: `UPDATE matie_personal_transfers SET state='released',private_key_json=NULL,release_json=?,updated_at=? WHERE id=? AND ${guard}`,
			values: [JSON.stringify(release), release.issuedAt, transfer.id, mutation] });
		const results = await this.db.batch(statements);
		if (results[0].changes !== 1) throw new ApiError(409, "TASTE_TRANSFER_CHANGED", "The source changed. No destination activation was issued.");
	}

	async activate(input: unknown) {
		const parsed = tasteReleaseSchema.safeParse(input);
		if (!parsed.success) throw new ApiError(400, "TASTE_RELEASE_INVALID", "Use the release issued by the old instance after restoration.");
		const release = parsed.data, transfer = await this.transfer(release.transferId, "inbound");
		if (!transfer.public_key_json || release.digest !== transfer.digest || release.destination !== this.origin || transfer.destination !== this.origin)
			throw new ApiError(403, "TASTE_RELEASE_INVALID", "This release does not belong to this restored Taste.");
		await verifyTasteRelease(release, JSON.parse(transfer.public_key_json));
		if (transfer.state === "activated") return this.store.read();
		return this.makeCurrent(transfer, JSON.stringify(release));
	}

	async recoverBackup(id: string, confirmation: "replace-unavailable-source") {
		if (confirmation !== "replace-unavailable-source") throw new ApiError(400, "TASTE_RECOVERY_CONFIRMATION_REQUIRED", "Confirm that the previous current instance is unavailable before replacing it.");
		const transfer = await this.transfer(id, "inbound");
		if (transfer.public_key_json) throw new ApiError(409, "TASTE_HANDOFF_REQUIRED", "Complete the prepared handoff on the source instance.");
		if (transfer.state === "activated") return this.store.read();
		return this.makeCurrent(transfer, null);
	}

	private async makeCurrent(transfer: Transfer, release: string | null) {
		const mutation = randomUUID(), at = new Date().toISOString();
		const results = await this.db.batch([
			{ sql: "UPDATE matie_personal_instance SET writable=1,revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND revision=? AND writable=0",
				values: [mutation, at, this.ownerId, transfer.revision] },
			{ sql: `UPDATE matie_personal_transfers SET state='activated',release_json=?,updated_at=? WHERE id=? AND state='restored' AND ${guard}`,
				values: [release, at, transfer.id, mutation] },
		]);
		if (results[0].changes !== 1) throw new ApiError(409, "TASTE_TRANSFER_CHANGED", "This restored copy changed before activation. Review its custody status.");
		return this.store.read();
	}

	private async cancelSource(transfer: Transfer) {
		const mutation = randomUUID(), at = new Date().toISOString();
		const results = await this.db.batch([
			{ sql: "UPDATE matie_personal_instance SET writable=1,revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND revision=? AND writable=0",
				values: [mutation, at, this.ownerId, transfer.revision] },
			{ sql: `UPDATE matie_personal_transfers SET state='cancelled',private_key_json=NULL,updated_at=? WHERE id=? AND ${guard}`, values: [at, transfer.id, mutation] },
		]);
		if (results[0].changes !== 1) throw new ApiError(409, "TASTE_TRANSFER_CHANGED", "The transfer changed before cancellation. Review its status.");
		return this.store.read();
	}
}
