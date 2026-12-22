import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalDatabase } from "./database.ts";
import { personalTasteOwner } from "./taste-store.ts";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const personalClientKeySchema = z.object({ label: z.string().trim().min(1).max(80), scope: z.enum(["taste", "owner"]), days: z.number().int().min(1).max(90).default(30) }).strict();
export async function personalClientKeysAvailable(db: PersonalDatabase) {
 const rows = await db.all({ sql: "SELECT name FROM sqlite_master WHERE type='table' AND name='matie_personal_client_keys'" });
 return rows.length === 1;
}
async function requireClientKeys(db: PersonalDatabase) {
 if (!await personalClientKeysAvailable(db)) throw new ApiError(426, "MATIE_CLIENT_MIGRATION_REQUIRED", "Apply the appended client-connection migration before enabling this capability. Existing Taste and game data are unchanged.");
}
export class PersonalClientKeys {
 constructor(private db: PersonalDatabase, private ownerId: string) {}
 async list() {
  await requireClientKeys(this.db);
  await personalTasteOwner(this.db, this.ownerId);
  return this.db.all({ sql: "SELECT id,label,scope,created_at,expires_at,revoked_at,last_used_at FROM matie_personal_client_keys WHERE owner_id=? ORDER BY created_at DESC LIMIT 30", values: [this.ownerId] });
 }
 async create(input: unknown) {
  await requireClientKeys(this.db);
  const parsed = personalClientKeySchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "MATIE_CLIENT_KEY_INPUT_INVALID", "Choose a connection label, taste or owner scope, and a lifetime of 1 to 90 days.");
  const data = parsed.data, owner = await personalTasteOwner(this.db, this.ownerId);
  if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Create connections in the active Taste instance.");
  const token = `matie-client-${randomBytes(32).toString("base64url")}`, id = randomUUID(), createdAt = new Date().toISOString(), expiresAt = new Date(Date.now() + data.days * 86400_000).toISOString();
  const result = await this.db.batch([{ sql: `INSERT INTO matie_personal_client_keys(id,label,owner_id,token_hash,scope,created_at,expires_at)
   SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND writable=1)
   AND (SELECT count(*) FROM matie_personal_client_keys WHERE owner_id=? AND revoked_at IS NULL AND expires_at>?)<10`,
   values: [id, data.label, this.ownerId, digest(token), data.scope, createdAt, expiresAt, this.ownerId, this.ownerId, createdAt] }]);
  if (!result[0].changes) throw new ApiError(409, "MATIE_CLIENT_KEY_LIMIT", "Revoke an unused connection before adding another.");
  return { id, token, label: data.label, scope: data.scope, createdAt, expiresAt };
 }
 async revoke(id: string) {
  await requireClientKeys(this.db);
  await personalTasteOwner(this.db, this.ownerId);
  await this.db.batch([{ sql: "UPDATE matie_personal_client_keys SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND owner_id=?", values: [new Date().toISOString(), id, this.ownerId] }]);
  return { revoked: true };
 }
}
export async function personalClientOwner(db: PersonalDatabase, request: Request, userId: string | null, path: string) {
 const token = request.headers.get("Matie-Client-Key");
 if (token === null) return userId;
 if (!/^matie-client-[A-Za-z0-9_-]{43}$/.test(token)) throw new ApiError(401, "MATIE_CLIENT_KEY_INVALID", "Use an active private connection for this Matie.");
 await requireClientKeys(db);
 const now = new Date().toISOString();
 const [key] = await db.all<{ id: string; owner_id: string; scope: string }>({ sql: `SELECT k.id,k.owner_id,k.scope FROM matie_personal_client_keys k
  JOIN matie_personal_instance i ON i.owner_id=k.owner_id WHERE i.id='personal' AND k.token_hash=? AND k.revoked_at IS NULL AND k.expires_at>?`, values: [digest(token), now] });
 if (!key || userId && userId !== key.owner_id) throw new ApiError(401, "MATIE_CLIENT_KEY_INVALID", "This connection expired, was revoked, or belongs to another owner.");
 const read = request.method === "GET";
 const ownerPanel = path === "taste" && new URL(request.url).searchParams.get("scope") === "playground";
 const taste = read ? !ownerPanel && /^(status|onboarding\/(?:status|registration)|state|settings|taste(?:\/document|\/connections)?|pet)$/.test(path)
  : /^(taste\/(remember|edit|field|field\/reset|fields|cabinets)|memories)$/.test(path);
 if (key.scope === "taste" && !taste || /^(setup|connections\/keys)/.test(path)) throw new ApiError(403, "MATIE_CLIENT_SCOPE_REQUIRED", "This connection does not authorize that operation. Use the signed-in owner.");
 if (!read && !taste && !z.uuid().safeParse(request.headers.get("Matie-Owner-Request")).success)
  throw new ApiError(400, "MATIE_OWNER_REQUEST_REQUIRED", "Use an explicit owner request UUID for this operation and its retries.");
 await db.batch([{ sql: "UPDATE matie_personal_client_keys SET last_used_at=? WHERE id=? AND revoked_at IS NULL AND expires_at>?", values: [now, key.id, now] }]);
 return key.owner_id;
}
