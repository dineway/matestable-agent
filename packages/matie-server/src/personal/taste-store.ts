import { consolidationAvailable, readConsolidationData, type PersonalConsolidationData } from "./consolidation-data.ts";
import { currentConsolidations } from "../taste/consolidation.ts";
import { tasteTimestampSchema } from "@matestable/matie-contracts/timestamps";
import type { PersonalMemory } from "@matestable/matie-contracts/personal";
export type { PersonalMemory } from "@matestable/matie-contracts/personal";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { TasteFieldDefinition } from "@matestable/matie-contracts/taste-fields";
import { publicTasteEligible, publicTasteFields, publicTasteLabels, tasteCabinets, tasteCategories } from "@matestable/matie-contracts/taste-cabinets";
import { tasteFieldChangeSchema, type TasteDocument } from "@matestable/matie-contracts/taste-ui";
import { tasteEvidenceVersion } from "../taste/evidence.ts";
import { currentTasteEntries, validatedTasteEntries, tasteSections, tasteEditBase, type TasteEdits, type TasteEntry } from "../taste/projection.ts";
import { tasteFieldDefinitions, privateTasteDocument } from "../taste/documents.ts";
import type { PersonalDatabase, Statement } from "./database.ts";
import { mutationGuard, insertPersonalRow as insert } from "./mutations.ts";
import { planPrivateTasteFieldEdit, resolveTasteMemoryField } from "../taste/fields.ts";

const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const personalSourceSchema = z.object({
	reference: z.string().trim().min(1).max(160), kind: z.enum(["owner", "x-profile", "x-post", "persona", "import"]),
	title: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(20_000),
	url: z.url().max(2048).refine(value => new URL(value).protocol === "https:").nullable().default(null),
	direct: z.boolean().default(false), occurredAt: tasteTimestampSchema.optional(),
}).strict();
export const personalMemorySchema = z.object({
	text: z.string().trim().min(1).max(2000), category: z.enum(tasteCategories), basis: z.enum(["statement", "inference"]),
	cabinetId: z.string().min(1).max(100).nullable().default(null), fieldKey: z.string().min(1).max(140).optional(),
	tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
}).strict();
type Instance = { owner_id: string; revision: number; writable: number; created_at: string; updated_at: string };
export async function personalTasteOwner(db: PersonalDatabase, ownerId: string) {
	const [instance] = await db.all<Instance>({ sql: "SELECT * FROM matie_personal_instance WHERE id='personal'" });
	if (!instance || instance.owner_id !== ownerId) throw new ApiError(403, "TASTE_OWNER_REQUIRED", "Only this Matie's owner can access its private Taste.");
	return instance;
}
export type PersonalSource = { id: string; reference: string; kind: string; title: string; text: string; url: string | null; direct: number; occurred_at: string; created_at: string };
type Cabinet = { id: string; name: string; created_at: string };
type Field = { id: string; cabinet: string; label: string; created_at: string; deleted_at: string | null };
type PublicProfile = { entries_json: string; edits_json: string; updated_at: string };
type ProjectionLease = { token: string; now: number; key: string };
export type PersonalTasteSnapshot = { revision: number; writable: boolean; sources: PersonalSource[]; memories: PersonalMemory[];
	cabinets: Cabinet[]; fields: Field[]; profile: PublicProfile; consolidation?: PersonalConsolidationData };

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
	const value = schema.safeParse(input);
	if (!value.success) throw new ApiError(400, "TASTE_INPUT_INVALID", "Review the Taste fields and their limits.");
	return value.data;
}
const memoryColumns = ["id", "source_id", "category", "text", "basis", "cabinet_id", "field_key", "tags_json", "version", "corrected", "created_at", "updated_at", "deleted_at"];

export function personalTasteFields(snapshot: Pick<PersonalTasteSnapshot, "cabinets" | "fields">): TasteFieldDefinition[] {
	return tasteFieldDefinitions(snapshot.cabinets, snapshot.fields);
}

type ProjectionSource = {
 memories: Array<Pick<PersonalMemory, "id" | "text" | "basis" | "category" | "deleted_at">>;
 profile: PublicProfile;
};
export function personalTasteVersions(snapshot: ProjectionSource) {
	const versions = Object.fromEntries(snapshot.memories.filter(publicTasteEligible).map(memory => [memory.id, tasteEvidenceVersion(memory)]));
	const edits: TasteEdits = JSON.parse(snapshot.profile.edits_json);
	for (const [field, edit] of Object.entries(edits)) {
		const basis = edit.base.flatMap(entry => entry.sources.filter(id => !id.startsWith("edit:")));
		if (basis.length && !basis.some(id => versions[id])) continue;
		versions[`edit:${field}`] = fingerprint({ edit, base: basis.map(id => [id, versions[id] ?? null]) });
	}
	return versions;
}

export function personalPublicTaste(snapshot: ProjectionSource) {
	return tasteSections(currentTasteEntries(snapshot.profile.entries_json, personalTasteVersions(snapshot), JSON.parse(snapshot.profile.edits_json)));
}

export function personalTasteDocument(snapshot: PersonalTasteSnapshot, cabinet: string): TasteDocument & { cabinet: string } {
	if (cabinet === "public") {
		const sections = personalPublicTaste(snapshot), edits: TasteEdits = JSON.parse(snapshot.profile.edits_json);
		return { id: cabinet, cabinet, name: "Public Taste", fields: publicTasteFields.map(id => ({
			id, cabinet, label: publicTasteLabels[id], kind: "text", category: "Public Taste",
			value: edits[id]?.text ?? sections[id], version: fingerprint([edits[id], sections[id]]),
			manual: edits[id] !== undefined, evidence: [], tentative: [],
		})) };
	}
	const notes = snapshot.memories.map(memory => {
		const source = snapshot.sources.find(source => source.id === memory.source_id);
		return { ...memory, sourceTitle: source?.title ?? "Source unavailable", sourceText: source?.text ?? "", sourceUrl: source?.url ?? null };
	});
	return { ...privateTasteDocument({ cabinet, cabinets: snapshot.cabinets, fields: snapshot.fields, notes }), cabinet };
}

export function preparePersonalSource(
 snapshot: Pick<PersonalTasteSnapshot, "cabinets" | "fields">,
 source: z.infer<typeof personalSourceSchema>,
 memories: z.infer<typeof personalMemorySchema>[],
 mutation: string,
) {
	const fields = personalTasteFields(snapshot);
	const at = new Date().toISOString(), sourceId = randomUUID();
	const direct = source.direct && source.kind !== "persona" && source.kind !== "import";
	const notes = memories.map(note => {
		const { field, category } = resolveTasteMemoryField(fields, snapshot.cabinets, note);
		if (note.basis === "statement" && (!direct || !source.text.includes(note.text)))
			throw new ApiError(422, "TASTE_EVIDENCE_INVALID", "A confirmed judgment must quote a direct source. Keep interpretations tentative.");
		return { id: randomUUID(), source_id: sourceId, category, text: note.text, basis: note.basis,
			cabinet_id: note.cabinetId, field_key: field.id, tags_json: JSON.stringify(note.tags), version: 1, corrected: 0,
			created_at: at, updated_at: source.occurredAt ?? at, deleted_at: null };
	});
	return [insert("matie_personal_sources", { id: sourceId, reference: source.reference, kind: source.kind,
		title: source.title, text: source.text, url: source.url, direct: Number(direct), occurred_at: source.occurredAt ?? at, created_at: at }, mutation),
		...notes.map(note => insert("matie_personal_memories", note, mutation))];
}

export class PersonalTasteStore {
	constructor(private db: PersonalDatabase, private ownerId: string) {
		if (!ownerId.trim() || ownerId.length > 256) throw new ApiError(401, "TASTE_OWNER_REQUIRED", "Sign in to your personal Matie.");
	}

	async initialize() {
		const at = new Date().toISOString();
		await this.db.batch([
			{ sql: "INSERT OR IGNORE INTO matie_personal_instance(id,owner_id,created_at,updated_at) VALUES ('personal',?,?,?)", values: [this.ownerId, at, at] },
			{ sql: "INSERT OR IGNORE INTO matie_personal_public_taste(id,updated_at) SELECT 'personal',? FROM matie_personal_instance WHERE owner_id=?", values: [at, this.ownerId] },
		]);
		return this.read();
	}

	private async owner() {
		return personalTasteOwner(this.db, this.ownerId);
	}

	async publicSections() {
		for (let attempt = 0; attempt < 3; attempt++) {
			const instance = await this.owner();
			if (!instance.writable) return [];
			const [[profile], memories] = await Promise.all([
				this.db.all<PublicProfile>({ sql: "SELECT entries_json,edits_json,updated_at FROM matie_personal_public_taste WHERE id='personal'" }),
				this.db.all<ProjectionSource["memories"][number]>({ sql: "SELECT id,text,basis,category,deleted_at FROM matie_personal_memories WHERE deleted_at IS NULL AND basis='statement'" }),
			]);
			if ((await this.owner()).revision === instance.revision) return Object.values(personalPublicTaste({ profile, memories }));
		}
		throw new ApiError(409, "TASTE_CHANGED", "Taste changed while loading. Try again.");
	}

	async read(): Promise<PersonalTasteSnapshot> {
		for (let attempt = 0; attempt < 3; attempt++) {
			const [instance, hasConsolidation] = await Promise.all([this.owner(), consolidationAvailable(this.db)]);
			const [sources, memories, cabinets, fields, profiles, consolidation] = await Promise.all([
				this.db.all<PersonalSource>({ sql: "SELECT * FROM matie_personal_sources ORDER BY created_at,id" }),
				this.db.all<PersonalMemory>({ sql: "SELECT * FROM matie_personal_memories ORDER BY created_at,id" }),
				this.db.all<Cabinet>({ sql: "SELECT * FROM matie_personal_cabinets ORDER BY created_at,id" }),
				this.db.all<Field>({ sql: "SELECT * FROM matie_personal_fields ORDER BY created_at,id" }),
				this.db.all<PublicProfile>({ sql: "SELECT entries_json,edits_json,updated_at FROM matie_personal_public_taste WHERE id='personal'" }),
				hasConsolidation ? readConsolidationData(this.db) : undefined,
			]);
			if (consolidation) consolidation.connections = currentConsolidations(memories, consolidation.connections, consolidation.dismissals);
			if ((await this.owner()).revision === instance.revision) return { revision: instance.revision, writable: Boolean(instance.writable), sources, memories, cabinets, fields, profile: profiles[0], ...(consolidation ? { consolidation } : {}) };
		}
		throw new ApiError(409, "TASTE_CHANGED", "Taste changed while loading. Try again.");
	}

	private async commit(revision: number, statements: (mutation: string) => Statement[], lease?: ProjectionLease) {
		if (!Number.isSafeInteger(revision) || revision < 1) throw new ApiError(400, "TASTE_VERSION_REQUIRED", "Reload Taste before saving.");
		const mutation = randomUUID();
		const results = await this.db.batch([
			{ sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND revision=? AND writable=1
				${lease ? "AND EXISTS(SELECT 1 FROM matie_personal_maintenance WHERE id='public-taste' AND lease_token=? AND lease_until>? AND input_key=?)" : ""}`,
				values: [mutation, new Date().toISOString(), this.ownerId, revision, ...(lease ? [lease.token, lease.now, lease.key] : [])] }, ...statements(mutation),
		]);
		if (results[0].changes !== 1) {
			const owner = await this.owner();
			if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This retained copy is a backup. Use the current Taste instance to make changes.");
			throw new ApiError(409, "TASTE_CHANGED", "Taste changed elsewhere. Reload before applying your saved edit.");
		}
		return this.read();
	}

	async remember(sourceInput: unknown, memoriesInput: unknown, expectedRevision?: number) {
		const source = parse(personalSourceSchema, sourceInput), memories = parse(z.array(personalMemorySchema).max(24), memoriesInput);
		const snapshot = await this.read();
		if (expectedRevision !== undefined && snapshot.revision !== expectedRevision)
			throw new ApiError(409, "TASTE_CHANGED", "Taste changed before this source could be saved. Read the current state before retrying.");
		if (snapshot.sources.some(item => item.reference === source.reference)) return snapshot;
		return this.commit(snapshot.revision, mutation => preparePersonalSource(snapshot, source, memories, mutation));
	}

	async edit(id: string, input: unknown) {
		const change = parse(z.object({ version: z.number().int().min(1), text: z.string().trim().min(1).max(2000).optional(), remove: z.boolean().default(false) }).strict(), input);
		const snapshot = await this.read(), previous = snapshot.memories.find(memory => memory.id === id && !memory.deleted_at);
		if (!previous) throw new ApiError(404, "TASTE_MEMORY_NOT_FOUND", "This memory is no longer available.");
		if (previous.version !== change.version) throw new ApiError(409, "TASTE_CHANGED", "This memory changed elsewhere. Your edit has not been applied.");
		if (!change.remove && !change.text) throw new ApiError(400, "TASTE_TEXT_REQUIRED", "Enter the corrected judgment.");
		const at = new Date().toISOString();
		return this.commit(snapshot.revision, mutation => [
			insert("matie_personal_memory_revisions", { memory_id: id, version: previous.version, data_json: JSON.stringify(previous), created_at: at }, mutation),
			{ sql: `UPDATE matie_personal_memories SET text=?,basis=?,version=version+1,corrected=1,updated_at=?,deleted_at=? WHERE id=? AND ${mutationGuard}`,
				values: [change.text ?? previous.text, change.remove ? previous.basis : "statement", at, change.remove ? at : null, id, mutation] },
		]);
	}

	async addCabinet(nameInput: unknown) {
		const name = parse(z.string().trim().min(1).max(60), nameInput), snapshot = await this.read();
		if ([...tasteCabinets.map(cabinet => cabinet.name), "Writing", "Public Taste", ...snapshot.cabinets.map(cabinet => cabinet.name)].some(label => label.toLowerCase() === name.toLowerCase()))
			throw new ApiError(409, "TASTE_CABINET_EXISTS", "A cabinet with this name already exists.");
		return this.commit(snapshot.revision, mutation => [insert("matie_personal_cabinets", { id: randomUUID(), name, created_at: new Date().toISOString() }, mutation)]);
	}

	async addField(cabinet: string, labelInput: unknown) {
		const label = parse(z.string().trim().min(1).max(80), labelInput), snapshot = await this.read(), fields = personalTasteFields(snapshot);
		if (!fields.some(field => field.cabinet === cabinet)) throw new ApiError(404, "TASTE_CABINET_NOT_FOUND", "Choose an existing Taste cabinet.");
		if (fields.some(field => field.cabinet === cabinet && field.label.toLowerCase() === label.toLowerCase())) throw new ApiError(409, "TASTE_FIELD_EXISTS", "A field with this name already exists.");
		return this.commit(snapshot.revision, mutation => [insert("matie_personal_fields", { id: `custom:${randomUUID()}`, cabinet, label, created_at: new Date().toISOString() }, mutation)]);
	}

	async saveField(input: unknown) {
		const change = parse(tasteFieldChangeSchema, input);
		if (change.cabinet === "public") return this.changePublicField(change.field, change.version, change.value);
		for (let attempt = 0; ; attempt++) {
			try { return await this.savePrivateField(change); }
			catch (error) {
				if (!(error instanceof ApiError) || error.code !== "TASTE_CHANGED" || attempt >= 2) throw error;
				const current = personalTasteDocument(await this.read(), change.cabinet).fields.find(field => field.id === change.field);
				if (current?.version !== change.version) throw error;
			}
		}
	}

	private async savePrivateField(change: { cabinet: string; field: string; version: string; value: string }) {
		const snapshot = await this.read(), field = personalTasteDocument(snapshot, change.cabinet).fields.find(field => field.id === change.field);
		let edit: ReturnType<typeof planPrivateTasteFieldEdit>;
		try { edit = planPrivateTasteFieldEdit(field, change); }
		catch (error) {
			if (error instanceof ApiError && error.code === "TASTE_FIELD_CHANGED") throw new ApiError(error.status, "TASTE_CHANGED", error.message);
			throw error;
		}
		if (!edit.changed) return snapshot;
		const at = new Date().toISOString(), sourceId = randomUUID(), id = randomUUID();
		const { category } = edit;
		return this.commit(snapshot.revision, mutation => [
			{ sql: `INSERT INTO matie_personal_memory_revisions(memory_id,version,data_json,created_at)
				SELECT id,version,json_object(${memoryColumns.map(column => `'${column}',${column}`).join(",")}),? FROM matie_personal_memories
				WHERE field_key=? AND deleted_at IS NULL AND ${mutationGuard}`, values: [at, edit.field, mutation] },
			{ sql: `UPDATE matie_personal_memories SET deleted_at=?,updated_at=?,version=version+1,corrected=1 WHERE field_key=? AND deleted_at IS NULL AND ${mutationGuard}`,
				values: [at, at, edit.field, mutation] },
			...(change.value ? [
				insert("matie_personal_sources", { id: sourceId, reference: `field-edit:${sourceId}`, kind: "owner", title: "Your field edit", text: change.value, url: null, direct: 1, occurred_at: at, created_at: at }, mutation),
				insert("matie_personal_memories", { id, source_id: sourceId, category, text: change.value, basis: "statement", cabinet_id: snapshot.cabinets.some(cabinet => cabinet.id === edit.cabinet) ? edit.cabinet : null,
					field_key: edit.field, tags_json: "[]", corrected: 1, created_at: at, updated_at: at }, mutation),
			] : []),
		]);
	}

	async removeField(input: unknown) {
		const change = parse(z.object({ cabinet: z.string(), field: z.string(), version: z.string() }).strict(), input);
		const snapshot = await this.read(), field = personalTasteDocument(snapshot, change.cabinet).fields.find(field => field.id === change.field);
		if (!field?.custom) throw new ApiError(400, "TASTE_FIELD_REQUIRED", "Only custom fields can be removed.");
		if (field.version !== change.version) throw new ApiError(409, "TASTE_CHANGED", "This field changed elsewhere. Reload before removing it.");
		const at = new Date().toISOString();
		return this.commit(snapshot.revision, mutation => [
			{ sql: `INSERT INTO matie_personal_memory_revisions(memory_id,version,data_json,created_at)
				SELECT id,version,json_object(${memoryColumns.map(column => `'${column}',${column}`).join(",")}),? FROM matie_personal_memories
				WHERE field_key=? AND deleted_at IS NULL AND ${mutationGuard}`, values: [at, field.id, mutation] },
			{ sql: `UPDATE matie_personal_memories SET deleted_at=?,updated_at=?,version=version+1,corrected=1 WHERE field_key=? AND deleted_at IS NULL AND ${mutationGuard}`, values: [at, at, field.id, mutation] },
			{ sql: `UPDATE matie_personal_fields SET deleted_at=? WHERE id=? AND ${mutationGuard}`, values: [at, field.id, mutation] },
		]);
	}

	async changePublicField(field: string, version: string, value?: string) {
		for (let attempt = 0; ; attempt++) {
			const snapshot = await this.read(), current = personalTasteDocument(snapshot, "public").fields.find(item => item.id === field);
			if (!current) throw new ApiError(404, "TASTE_FIELD_NOT_FOUND", "Choose an existing Public Taste field.");
			if (current.version !== version) throw new ApiError(409, "TASTE_CHANGED", "This field changed elsewhere. Your edit has not been applied.");
			try { return value === undefined ? await this.resetPublic(field, snapshot.revision) : await this.editPublic(field, value, snapshot.revision); }
			catch (error) { if (!(error instanceof ApiError) || error.code !== "TASTE_CHANGED" || attempt >= 2) throw error; }
		}
	}

	async project(input: unknown, revision: number, lease?: ProjectionLease) {
		const snapshot = await this.read(), versions = personalTasteVersions(snapshot);
		const edits: TasteEdits = JSON.parse(snapshot.profile.edits_json);
		if (snapshot.revision !== revision) throw new ApiError(409, "TASTE_CHANGED", "Newer Taste needs a fresh projection.");
		const entries = validatedTasteEntries(input, { versions, edits });
		return this.commit(revision, mutation => [{ sql: `UPDATE matie_personal_public_taste SET entries_json=?,updated_at=? WHERE id='personal' AND ${mutationGuard}`,
			values: [JSON.stringify(entries), new Date().toISOString(), mutation] }, ...(lease ? [{ sql: `UPDATE matie_personal_maintenance SET completed_key=?,state='complete',draft_json='[]',lease_token=NULL,lease_until=0,error_code=NULL,error_message=NULL,updated_at=? WHERE id='public-taste' AND ${mutationGuard}`,
				values: [lease.key, new Date().toISOString(), mutation] }] : [])], lease);
	}

	async editPublic(fieldInput: unknown, textInput: unknown, revision: number) {
		const field = parse(z.enum(publicTasteFields), fieldInput), text = parse(z.string().trim().max(1500), textInput);
		const snapshot = await this.read();
		if (snapshot.revision !== revision) throw new ApiError(409, "TASTE_CHANGED", "Public Taste changed elsewhere. Your edit has not been applied.");
		const edits: TasteEdits = JSON.parse(snapshot.profile.edits_json);
		const entries = currentTasteEntries(snapshot.profile.entries_json, personalTasteVersions(snapshot), edits);
		const versionsBeforeEdit = personalTasteVersions(snapshot);
		const base = tasteEditBase(field, entries, edits[field]).filter(entry => entry.sources.some(id => versionsBeforeEdit[id]));
		if (base.length > 24) throw new ApiError(422, "TASTE_EDIT_BASE_TOO_LARGE", "Update the automatic summary before editing this field again.");
		edits[field] = { text, base };
		const editedSnapshot = { ...snapshot, profile: { ...snapshot.profile, edits_json: JSON.stringify(edits) } };
		const source = `edit:${field}`, versions = personalTasteVersions(editedSnapshot);
		const next = [...entries.filter(entry => entry.field !== field), ...(text ? [{ field, text, sources: [source], versions: { [source]: versions[source] } }] : [])];
		return this.commit(revision, mutation => [{ sql: `UPDATE matie_personal_public_taste SET entries_json=?,edits_json=?,updated_at=? WHERE id='personal' AND ${mutationGuard}`,
			values: [JSON.stringify(next), JSON.stringify(edits), new Date().toISOString(), mutation] }]);
	}

	async resetPublic(fieldInput: unknown, revision: number) {
		const field = parse(z.enum(publicTasteFields), fieldInput), snapshot = await this.read();
		if (snapshot.revision !== revision) throw new ApiError(409, "TASTE_CHANGED", "Public Taste changed elsewhere. Reload before restoring the automatic version.");
		const edits: TasteEdits = JSON.parse(snapshot.profile.edits_json), previous = edits[field];
		delete edits[field];
		const candidates = [...(JSON.parse(snapshot.profile.entries_json) as TasteEntry[]).filter(entry => entry.field !== field), ...(previous?.base ?? [])];
		const changed = { ...snapshot, profile: { ...snapshot.profile, edits_json: JSON.stringify(edits) } };
		const entries = currentTasteEntries(JSON.stringify(candidates), personalTasteVersions(changed), edits);
		return this.commit(revision, mutation => [{ sql: `UPDATE matie_personal_public_taste SET entries_json=?,edits_json=?,updated_at=? WHERE id='personal' AND ${mutationGuard}`,
			values: [JSON.stringify(entries), JSON.stringify(edits), new Date().toISOString(), mutation] }]);
	}
}
