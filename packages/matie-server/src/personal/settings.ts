import { personalCharacterSchema, personalModelSchema, defaultPersonalCharacter, defaultPersonalModel } from "@matestable/matie-contracts/personal-settings";
export { personalCharacterSchema, personalModelSchema, defaultPersonalCharacter, defaultPersonalModel, type PersonalCharacter, type PersonalModel } from "@matestable/matie-contracts/personal-settings";
import { randomUUID } from "node:crypto";
import { personalSettingsSchema, personalModelChangeSchema } from "@matestable/matie-contracts/personal";
import { ApiError } from "@matestable/matie-contracts/errors";
import { personalTasteOwner } from "./taste-store.ts";
import type { PersonalDatabase } from "./database.ts";

type SettingsRow = { version: number; character_json: string; model_json: string; showcase: number; updated_at: string };

function settingsFromRow(row?: SettingsRow) {
	return row ? { version: row.version, character: personalCharacterSchema.parse(JSON.parse(row.character_json)), model: personalModelSchema.parse(JSON.parse(row.model_json)), showcase: Boolean(row.showcase) }
		: { version: 0, character: defaultPersonalCharacter, model: defaultPersonalModel, showcase: false };
}

export class PersonalSettingsStore {
	constructor(private db: PersonalDatabase, private ownerId: string) {}
	async read() {
		await personalTasteOwner(this.db, this.ownerId);
		const [row] = await this.db.all<SettingsRow>({ sql: "SELECT * FROM matie_personal_settings WHERE id='personal'" });
		return settingsFromRow(row);
	}
	async workspace() {
		const [row] = await this.db.all<SettingsRow & { writable: number; has_memory: number }>({
			sql: `SELECT i.writable, s.*, EXISTS (SELECT 1 FROM matie_personal_memories WHERE deleted_at IS NULL) AS has_memory
				FROM matie_personal_instance i LEFT JOIN matie_personal_settings s ON s.id=i.id
				WHERE i.id='personal' AND i.owner_id=?`,
			values: [this.ownerId],
		});
		if (!row) throw new ApiError(403, "TASTE_OWNER_REQUIRED", "Only this Matie's owner can access its private Taste.");
		return { writable: Boolean(row.writable), hasMemory: Boolean(row.has_memory), settings: settingsFromRow(row.version == null ? undefined : row) };
	}
	async save(input: unknown) {
		const parsed = personalSettingsSchema.safeParse(input);
		if (!parsed.success) throw new ApiError(400, "MATIE_SETTINGS_INVALID", "Review the character, model address and model name. Keys are configured separately.");
		const owner = await personalTasteOwner(this.db, this.ownerId), current = await this.read(), next = parsed.data;
		if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This retained copy is read-only. Use the current instance.");
		if (current.version !== next.version) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Settings changed elsewhere. Reload before saving your edit.");
		const mutation = randomUUID(), at = new Date().toISOString();
		const results = await this.db.batch([
			{ sql: "UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND revision=? AND writable=1", values: [mutation, at, this.ownerId, owner.revision] },
			{ sql: `INSERT INTO matie_personal_settings(id,version,character_json,model_json,showcase,updated_at)
				SELECT 'personal',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)
				ON CONFLICT(id) DO UPDATE SET version=excluded.version,character_json=excluded.character_json,model_json=excluded.model_json,showcase=excluded.showcase,updated_at=excluded.updated_at`,
				values: [next.version + 1, JSON.stringify(next.character), JSON.stringify(next.model), Number(next.showcase), at, mutation] },
		]);
		if (results[0].changes !== 1) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Matie changed while saving. Your edit has not been applied.");
		return this.read();
	}
	async saveModel(input: unknown) {
		const parsed = personalModelChangeSchema.safeParse(input);
		if (!parsed.success) throw new ApiError(400, "MATIE_SETTINGS_INVALID", "Review the model address, model name and settings version. Keys are configured separately.");
		const owner = await personalTasteOwner(this.db, this.ownerId), current = await this.read(), next = parsed.data;
		if (owner.writable) return this.save({ ...current, ...next });
		if (current.version !== next.version) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Settings changed elsewhere. Reload before saving your edit.");
		const at = new Date().toISOString();
		const ownerGuard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=? AND writable=0 AND revision=?)";
		// Model access belongs to this runtime and must not invalidate a frozen Taste release.
		const result = await this.db.batch([
			{ sql: `INSERT OR IGNORE INTO matie_personal_settings(id,version,character_json,model_json,showcase,updated_at)
				SELECT 'personal',0,?,?,?,? WHERE ?=0 AND ${ownerGuard}`,
				values: [JSON.stringify(current.character), JSON.stringify(current.model), Number(current.showcase), at, next.version, this.ownerId, owner.revision] },
			{ sql: `UPDATE matie_personal_settings SET version=version+1,model_json=?,updated_at=? WHERE id='personal' AND version=? AND ${ownerGuard}`,
				values: [JSON.stringify(next.model), at, next.version, this.ownerId, owner.revision] },
		]);
		if (result[1].changes !== 1) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Matie changed while saving. Your edit has not been applied.");
		return this.read();
	}
}
