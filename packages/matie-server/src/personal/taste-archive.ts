import { transcriptArchiveSchema, type TranscriptArchive } from "@matestable/matie-contracts/transcripts";
import { emptyTranscripts, validateTranscripts } from "../chat/transcripts.ts";
import { portableAvatarLibrarySchema, MAX_TASTE_ASSET_ARCHIVE_BYTES, type PortableAvatar } from "@matestable/matie-contracts/avatar-archive";
import { validateAvatarManifest } from "../avatar/archive.ts";
import { tasteTimestampSchema } from "@matestable/matie-contracts/timestamps";
import { createHash } from "node:crypto";
import canonicalize from "canonicalize";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { categoryCabinet, tasteCategories, publicTasteFields, tasteCabinets } from "@matestable/matie-contracts/taste-cabinets";
import { builtInTasteFields } from "@matestable/matie-contracts/taste-fields";
import { chatTurnSchema, MAX_SAVED_VENUES, savedVenueSchema } from "@matestable/matie-contracts/chat";
import { MAX_TASTE_HISTORY_ARCHIVE_BYTES } from "@matestable/matie-contracts/personal";
import { consolidationDismissalSchema } from "@matestable/matie-contracts/taste-consolidation";
import { consolidationIdentity } from "../taste/consolidation.ts";
import type { PersonalTasteSnapshot } from "./taste-store.ts";
import { personalCharacterSchema, type PersonalCharacter } from "./settings.ts";
import { MAX_TASTE_ARCHIVE_BYTES } from "./contracts.ts";
export { MAX_TASTE_ARCHIVE_BYTES } from "./contracts.ts";
export { MAX_TASTE_HISTORY_ARCHIVE_BYTES } from "@matestable/matie-contracts/personal";

const id = z.string().regex(/^[A-Za-z0-9:_-]{1,160}$/);
const at = tasteTimestampSchema;
const origin = z.string().max(2048).refine(value => {
	try { const url = new URL(value); return url.origin === value && (url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)); }
	catch { return false; }
});
export const archiveMemory = z.object({
	id, source_id: id, category: z.enum(tasteCategories), text: z.string().min(1).max(2000), basis: z.enum(["statement", "inference"]),
	cabinet_id: id.nullable(), field_key: id, tags: z.array(z.string().min(1).max(40)).max(12), version: z.number().int().min(1),
	corrected: z.boolean(), created_at: at, updated_at: at, deleted_at: at.nullable(),
}).strict();
const entry = z.object({ field: z.enum(publicTasteFields), text: z.string().min(1).max(1500), sources: z.array(id).min(1).max(30), versions: z.record(id, z.string().regex(/^[a-f0-9]{64}$/)) }).strict();
const key = z.object({ kty: z.literal("EC"), crv: z.literal("P-256"), x: z.string().regex(/^[A-Za-z0-9_-]{43}$/), y: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
	ext: z.boolean().optional(), key_ops: z.array(z.literal("verify")).optional() }).strict();

export const tasteArchiveVersionSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]);
export type TasteArchiveVersion = z.infer<typeof tasteArchiveVersionSchema>;
export const tasteArchiveVersions = [1, 2, 3, 4, 5, 6] as const;
export const defaultTasteArchiveVersion = 2;
export function supportedTasteArchiveVersion(value: unknown = defaultTasteArchiveVersion): TasteArchiveVersion {
	const result = tasteArchiveVersionSchema.safeParse(value);
	if (!result.success) throw new ApiError(400, "TASTE_ARCHIVE_VERSION_UNSUPPORTED", "Choose a supported Taste archive version before starting this move.");
	return result.data;
}
const archiveBase = z.object({
	format: z.literal("matie-taste"), exportedAt: at,
	source: z.object({ origin, revision: z.number().int().min(1) }).strict(),
	handoff: z.object({ id, destination: origin, publicKey: key }).strict().nullable(),
	character: personalCharacterSchema.omit({ description: true, creationTheme: true }).nullable().default(null),
	sources: z.array(z.object({ id, reference: z.string().min(1).max(160), kind: z.enum(["owner", "x-profile", "x-post", "persona", "import"]),
		title: z.string().min(1).max(200), text: z.string().min(1).max(20_000), url: z.url().max(2048).refine(value => new URL(value).protocol === "https:").nullable(),
		direct: z.boolean(), occurred_at: at, created_at: at }).strict()).max(10_000),
	memories: z.array(archiveMemory).max(20_000),
	revisions: z.array(z.object({ memory_id: id, version: z.number().int().min(1), data: archiveMemory, created_at: at }).strict()).max(50_000),
	cabinets: z.array(z.object({ id, name: z.string().min(1).max(60), created_at: at }).strict()).max(100),
	fields: z.array(z.object({ id, cabinet: id, label: z.string().min(1).max(80), created_at: at, deleted_at: at.nullable() }).strict()).max(500),
	publicTaste: z.object({ entries: z.array(entry).max(24), edits: z.partialRecord(z.enum(publicTasteFields), z.object({ text: z.string().max(1500), base: z.array(entry).max(24) }).strict()), updated_at: at }).strict(),
}).strict();
export const portableChatHistorySchema = z.object({
 savedVenues: z.array(savedVenueSchema.extend({saved_at:at})).max(MAX_SAVED_VENUES).optional(),
 preferences: z.array(z.object({ chat_id: z.uuid(), pinned_at: at.nullable(), archived_at: at.nullable() }).strict()).max(500).optional(),
	branches: z.array(z.object({ chat: z.uuid(), id: z.uuid(), kind: z.enum(["branch_member","branch_hidden"]), target: z.uuid(), position: z.number().int().nonnegative().optional() }).strict()).max(10000).optional(),
	chats: z.array(z.object({ id: z.uuid(), title: z.string().min(1).max(180), created_at: at, updated_at: at }).strict()).max(500),
	turns: z.array(chatTurnSchema.omit({ importedFrom: true, replyKey: true, attachments:true, venues:true }).extend({
		sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), id: z.uuid(), chat_id: z.uuid(),
		prompt: z.string().min(1).max(8000), reply: z.string().max(60_000),
		status: z.enum(["completed", "failed", "interrupted"]),
		error_code: z.string().max(100).nullable(), error_message: z.string().max(2000).nullable(),
		model: z.string().max(256), model_mode: z.enum(["openai-compatible", "codex"]),
		created_at: at, updated_at: at, sourceOrigin: origin, contextHash: z.string().regex(/^[a-f0-9]{64}$/),
	}).strict()).max(5000),
}).strict();
export type PortableChatHistory = z.infer<typeof portableChatHistorySchema>;
export const tasteArchiveSchema = z.discriminatedUnion("version", [
	archiveBase.extend({ version: z.literal(1) }),
	archiveBase.extend({ version: z.literal(2) }),
	archiveBase.extend({ version: z.literal(3), history: portableChatHistorySchema }),
	archiveBase.extend({ version: z.literal(4), history: portableChatHistorySchema.optional(), consolidation: z.object({ dismissals: z.array(consolidationDismissalSchema).max(20_000) }).strict() }),
	archiveBase.extend({ version: z.literal(5), avatars: portableAvatarLibrarySchema, history: portableChatHistorySchema.optional(), consolidation: z.object({ dismissals: z.array(consolidationDismissalSchema).max(20_000) }).strict() }),
	archiveBase.extend({ version: z.literal(6), character: personalCharacterSchema.nullable(), avatars: portableAvatarLibrarySchema, history: portableChatHistorySchema.optional(), transcripts: transcriptArchiveSchema, consolidation: z.object({ dismissals: z.array(consolidationDismissalSchema).max(20_000) }).strict() }),
]);
export type TasteArchive = z.infer<typeof tasteArchiveSchema>;

export function validateTasteArchive(value: unknown): TasteArchive {
	const withHistory = !!value && typeof value === "object" && "history" in value;
	const withAssets = !!value && typeof value === "object" && "version" in value && Number(value.version) >= 5;
	const limit = withAssets ? MAX_TASTE_ASSET_ARCHIVE_BYTES : withHistory ? MAX_TASTE_HISTORY_ARCHIVE_BYTES : MAX_TASTE_ARCHIVE_BYTES;
	if (Buffer.byteLength(JSON.stringify(value) ?? "") > limit) throw new ApiError(413, "TASTE_ARCHIVE_TOO_LARGE", `This backup exceeds its ${limit / 1_000_000} MB limit. No data was truncated or changed.`);
	const parsed = tasteArchiveSchema.safeParse(value);
	if (!parsed.success) throw new ApiError(400, "TASTE_ARCHIVE_INVALID", "Use a supported Matie Taste archive. Credentials and account identifiers are not accepted.");
	const archive = parsed.data;
	if (archive.version === 6) validateTranscripts(archive.transcripts);
	if (archive.version !== 1) canonicalTasteArchive(archive);
	const unique = (values: string[]) => new Set(values).size === values.length;
	if ("history" in archive && archive.history) {
		const { chats, turns } = archive.history, chatIds = new Set(chats.map(chat => chat.id));
		if (!unique(chats.map(chat => chat.id)) || !unique(turns.map(turn => turn.id)) || !unique(turns.map(turn => String(turn.sequence))))
			throw new ApiError(400, "TASTE_ARCHIVE_DUPLICATES", "The archive contains duplicate conversations or messages.");
  if (!unique((archive.history.savedVenues ?? []).map(row => row.id)))
   throw new ApiError(400, "TASTE_ARCHIVE_DUPLICATES", "The archive contains a duplicate saved restaurant.");
  const preferences = archive.history.preferences ?? [];
  if (!unique(preferences.map(row => row.chat_id)) || preferences.some(row => !chatIds.has(row.chat_id)))
   throw new ApiError(400, "TASTE_ARCHIVE_LINKS_INVALID", "A saved chat setting has no unique conversation.");
  const byTurn = new Map(turns.map(turn => [turn.id, turn.chat_id]));
  for (const row of archive.history.branches ?? []) {
   if (byTurn.get(row.id) !== row.chat || byTurn.get(row.target) !== row.chat)
    throw new ApiError(400,"TASTE_ARCHIVE_INVALID","A message version belongs to an unavailable conversation.");
  }
		if (turns.some(turn => !chatIds.has(turn.chat_id))) throw new ApiError(400, "TASTE_ARCHIVE_LINKS_INVALID", "An archived message has no conversation.");
	}
	if (![archive.sources.map(source => source.id), archive.sources.map(source => source.reference), archive.memories.map(memory => memory.id),
		archive.cabinets.map(cabinet => cabinet.id), archive.cabinets.map(cabinet => cabinet.name.toLowerCase()), archive.fields.map(field => field.id),
		archive.fields.map(field => `${field.cabinet}:${field.label.toLowerCase()}`), archive.revisions.map(revision => `${revision.memory_id}:${revision.version}`)].every(unique))
		throw new ApiError(400, "TASTE_ARCHIVE_DUPLICATES", "The archive contains duplicate records.");
	const sources = new Set(archive.sources.map(source => source.id)), cabinets = new Set(archive.cabinets.map(cabinet => cabinet.id));
	if (archive.cabinets.some(cabinet => [...tasteCabinets.map(item => item.id), "public", "writing"].includes(cabinet.id)) ||
		archive.fields.some(field => builtInTasteFields.some(builtIn => builtIn.id === field.id) || archive.cabinets.some(cabinet => field.id === `${cabinet.id}:notes`)))
		throw new ApiError(400, "TASTE_ARCHIVE_FIELDS_INVALID", "Custom records cannot replace built-in Taste fields.");
	const fields = new Map([...builtInTasteFields.map(field => [field.id, field.cabinet] as const),
		...archive.cabinets.map(cabinet => [`${cabinet.id}:notes`, cabinet.id] as const), ...archive.fields.map(field => [field.id, field.cabinet] as const)]);
	const knownCabinets = new Set([...builtInTasteFields.map(field => field.cabinet), ...cabinets]);
	const invalidMemory = (memory: z.infer<typeof archiveMemory>) => !sources.has(memory.source_id) || !fields.has(memory.field_key) ||
		(memory.cabinet_id ? !cabinets.has(memory.cabinet_id) || fields.get(memory.field_key) !== memory.cabinet_id : fields.get(memory.field_key) !== categoryCabinet[memory.category]);
	const memories = new Map(archive.memories.map(memory => [memory.id, memory]));
	const knownVersions = new Set([...archive.memories.map(memory => `${memory.id}:${memory.version}`), ...archive.revisions.map(revision => `${revision.memory_id}:${revision.version}`)]);
	if ("consolidation" in archive && (!unique(archive.consolidation.dismissals.map(item => item.id)) || archive.consolidation.dismissals.some(item =>
		item.id !== consolidationIdentity(item) || !unique(item.evidence.map(source => source.id)) || item.evidence.some(source => !knownVersions.has(`${source.id}:${source.version}`)))))
		throw new ApiError(400, "TASTE_ARCHIVE_LINKS_INVALID", "An ignored interpretation has invalid judgment references or versions.");
	if (archive.fields.some(field => !knownCabinets.has(field.cabinet)) || archive.memories.some(invalidMemory) || archive.revisions.some(revision => {
		const current = memories.get(revision.memory_id);
		return !current || revision.data.id !== revision.memory_id || revision.data.version !== revision.version || revision.version >= current.version || invalidMemory(revision.data);
	})) throw new ApiError(400, "TASTE_ARCHIVE_LINKS_INVALID", "The archive has missing evidence, fields, or revision links.");
	if ("avatars" in archive) validateAvatarManifest(archive.avatars, archive.character);
	return archive;
}

function ordered(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(ordered);
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, ordered(item)]));
	return value;
}
export function canonicalTasteArchive(archive: TasteArchive): string {
	supportedTasteArchiveVersion(archive.version);
	if (archive.version === 1) return JSON.stringify(ordered(archive));
	try { return canonicalize(archive)!; }
	catch { throw new ApiError(400, "TASTE_ARCHIVE_ENCODING_INVALID", "This archive contains text or numbers that cannot be exchanged safely. Existing data is unchanged."); }
}
export const tasteArchiveDigest = (archive: TasteArchive) => createHash("sha256").update(canonicalTasteArchive(archive)).digest("hex");
export const portableMemory = (memory: PersonalTasteSnapshot["memories"][number]) => {
	const { tags_json, corrected, ...fields } = memory;
	return { ...fields, tags: JSON.parse(tags_json), corrected: Boolean(corrected) };
};
export const storedMemory = (memory: z.infer<typeof archiveMemory>) => {
	const { tags, corrected, ...fields } = memory;
	return { ...fields, tags_json: JSON.stringify(tags), corrected: Number(corrected) };
};

export function buildTasteArchive(snapshot: PersonalTasteSnapshot, sourceOrigin: string, revisions: Array<{ memory_id: string; version: number; data_json: string; created_at: string }>, handoff: TasteArchive["handoff"] = null, character: PersonalCharacter | null = null, version: TasteArchiveVersion = defaultTasteArchiveVersion, history?: PortableChatHistory, avatars: PortableAvatar[] = [], transcripts: TranscriptArchive = emptyTranscripts()) {
	if (version < 6 && (character?.description || character?.creationTheme || transcripts.conversations.length || transcripts.files.length)) throw new ApiError(409, "TASTE_ORIGINAL_ARCHIVE_REQUIRED", "Choose archive version 6 to preserve the complete Character and original conversations. No incomplete backup was created.");
	if (version < 4 && snapshot.consolidation?.dismissals.length) throw new ApiError(409, "TASTE_ARCHIVE_CONSOLIDATION_REQUIRED", "Choose archive version 4 or later to preserve your ignored Taste interpretations. No incomplete backup was created.");
	return validateTasteArchive({ format: "matie-taste", version: supportedTasteArchiveVersion(version), exportedAt: new Date().toISOString(), source: { origin: sourceOrigin, revision: snapshot.revision }, handoff, character: character && version < 6 ? personalCharacterSchema.omit({ description: true, creationTheme: true }).parse(Object.fromEntries(Object.entries(character).filter(([key]) => !["description", "creationTheme"].includes(key)))) : character,
		sources: snapshot.sources.map(source => ({ ...source, direct: Boolean(source.direct) })), memories: snapshot.memories.map(portableMemory),
		cabinets: snapshot.cabinets, fields: snapshot.fields,
		revisions: revisions.map(({ data_json, ...revision }) => ({ ...revision, data: portableMemory(JSON.parse(data_json)) })),
		publicTaste: { entries: JSON.parse(snapshot.profile.entries_json), edits: JSON.parse(snapshot.profile.edits_json), updated_at: snapshot.profile.updated_at },
		...(version === 3 || version >= 4 && history ? { history } : {}),
		...(version >= 5 ? { avatars } : {}),
		...(version === 6 ? { transcripts } : {}),
		...(version >= 4 ? { consolidation: { dismissals: snapshot.consolidation?.dismissals ?? [] } } : {}),
	});
}
