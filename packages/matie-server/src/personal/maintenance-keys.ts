import type { MaintenanceConnection } from "@matestable/matie-contracts/maintenance";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { personalTasteOwner } from "./taste-store.ts";
import type { PersonalDatabase } from "./database.ts";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export class PersonalMaintenanceKeys {
	constructor(private db: PersonalDatabase, private ownerId: string) {}
	async list() {
		await personalTasteOwner(this.db, this.ownerId);
		return this.db.all<MaintenanceConnection>({ sql: "SELECT id,label,created_at,revoked_at,last_used_at FROM matie_personal_maintenance_keys ORDER BY (revoked_at IS NULL) DESC,created_at DESC LIMIT 30" });
	}
	async create(label: unknown) {
		if (typeof label !== "string" || !label.trim() || label.trim().length > 80) throw new ApiError(400, "MATIE_KEY_LABEL_INVALID", "Name the client that will maintain your Taste.");
		const owner = await personalTasteOwner(this.db, this.ownerId);
		if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Create connections in the current Taste instance.");
		const token = `matie-maint-${randomBytes(32).toString("base64url")}`, id = randomUUID(), at = new Date().toISOString();
		const result = await this.db.batch([{ sql: `INSERT INTO matie_personal_maintenance_keys(id,label,token_hash,created_at) SELECT ?,?,?,?
			WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND writable=1) AND (SELECT count(*) FROM matie_personal_maintenance_keys WHERE revoked_at IS NULL)<5`,
			values: [id, label.trim(), hash(token), at, this.ownerId] }]);
		if (!result[0].changes) {
			if (!(await personalTasteOwner(this.db, this.ownerId)).writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Create connections in the current Taste instance.");
			throw new ApiError(409, "MATIE_KEY_LIMIT", "Keep at most five active maintenance connections. Revoke an unused one first.");
		}
		return { id, token, label: label.trim(), createdAt: at };
	}
	async revoke(id: string) {
		await personalTasteOwner(this.db, this.ownerId);
		await this.db.batch([{ sql: "UPDATE matie_personal_maintenance_keys SET revoked_at=COALESCE(revoked_at,?) WHERE id=?", values: [new Date().toISOString(), id] }]);
	}
}

export async function maintenanceOwner(db: PersonalDatabase, request: Request, userId: string | null) {
	const [instance] = await db.all<{ owner_id: string; writable: number }>({ sql: "SELECT owner_id,writable FROM matie_personal_instance WHERE id='personal'" });
	if (!instance) throw new ApiError(403, "TASTE_OWNER_REQUIRED", "Create this personal Matie before configuring maintenance.");
	if (userId === instance.owner_id) return instance.owner_id;
	const token = request.headers.get("Matie-Maintenance-Key") ?? "";
	if (!/^matie-maint-[A-Za-z0-9_-]{43}$/.test(token)) throw new ApiError(401, "MATIE_MAINTENANCE_AUTH_REQUIRED", "Use the owner's connection or a maintenance key for this Site.");
	const result = await db.batch([{ sql: "UPDATE matie_personal_maintenance_keys SET last_used_at=? WHERE token_hash=? AND revoked_at IS NULL", values: [new Date().toISOString(), hash(token)] }]);
	if (result[0].changes !== 1) throw new ApiError(401, "MATIE_MAINTENANCE_AUTH_REQUIRED", "This maintenance connection is unavailable or revoked.");
	return instance.owner_id;
}
