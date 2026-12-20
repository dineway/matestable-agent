import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { conversationForgetSchema, conversationMemorySchema } from "@matestable/matie-contracts/conversation-taste";
import type { PersonalDatabase } from "./database.ts";
import { PersonalTasteStore, personalTasteFields, personalTasteOwner } from "./taste-store.ts";
import { culinaryContext, personalTasteHash } from "./model-context.ts";
import { prepareChatTaste } from "./chat-memory.ts";
import { recallEvidence } from "../taste/recall.ts";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const querySchema = z.object({ query: z.string().max(16000), recent: z.array(z.string().max(2000)).max(6).default([]) }).strict();
const applySchema = querySchema.extend({
 turnId: z.string().regex(/^[a-z0-9-]{1,100}$/i), askedAt: z.iso.datetime(),
 baseline: z.string().regex(/^[a-f0-9]{64}$/), memories: z.array(conversationMemorySchema).max(5),
 forget: z.array(conversationForgetSchema).max(5).default([]),
}).strict();

export async function hostedChatGrantsAvailable(db: PersonalDatabase) {
 return (await db.all({ sql: "SELECT 1 FROM sqlite_master WHERE type='table' AND name='matie_personal_hosted_chat_grants'" })).length === 1;
}

export class PersonalHostedChatGrants {
 constructor(private db: PersonalDatabase, private ownerId: string) {}

 async list() {
  return this.db.all({ sql: "SELECT id,created_at,expires_at,revoked_at FROM matie_personal_hosted_chat_grants WHERE owner_id=? ORDER BY created_at DESC LIMIT 20", values: [this.ownerId] });
 }

 async create() {
  const id = randomUUID(), token = `matie-hosted-${randomBytes(32).toString("base64url")}`;
  const createdAt = new Date().toISOString(), expiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();
  const [result] = await this.db.batch([{ sql: `INSERT INTO matie_personal_hosted_chat_grants(id,owner_id,token_hash,created_at,expires_at)
   SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=? AND writable=1)
    AND (SELECT count(*) FROM matie_personal_hosted_chat_grants WHERE owner_id=? AND revoked_at IS NULL AND expires_at>?)<5`,
   values: [id, this.ownerId, digest(token), createdAt, expiresAt, this.ownerId, this.ownerId, createdAt] }]);
  if (!result.changes) throw new ApiError(409, "MATIE_HOSTED_GRANT_UNAVAILABLE", "Use the active Taste instance and revoke an unused hosted chat grant before creating another.");
  return { id, token, expiresAt };
 }

 async revoke(id: string) {
  await this.db.batch([{ sql: "UPDATE matie_personal_hosted_chat_grants SET revoked_at=coalesce(revoked_at,?) WHERE id=? AND owner_id=?", values: [new Date().toISOString(), id, this.ownerId] }]);
  return { revoked: true };
 }
}

export async function personalHostedChat(db: PersonalDatabase, origin: string, token: string, operation: "status" | "context" | "apply", input: unknown, signedInOwner: string | null) {
 const [grant] = /^matie-hosted-[A-Za-z0-9_-]{43}$/.test(token) ? await db.all<{ id: string; owner_id: string; expires_at: string }>({
  sql: `SELECT g.id,g.owner_id,g.expires_at FROM matie_personal_hosted_chat_grants g
   JOIN matie_personal_instance i ON i.owner_id=g.owner_id AND i.id='personal' AND i.writable=1
   WHERE g.token_hash=? AND g.revoked_at IS NULL AND g.expires_at>?`, values: [digest(token), new Date().toISOString()],
 }) : [];
 if (!grant || signedInOwner && signedInOwner !== grant.owner_id) throw new ApiError(403, "MATIE_HOSTED_GRANT_INACTIVE", "The hosted chat authorization is unavailable for this account.");
 const instanceId = digest(`${origin}:${grant.owner_id}`);
 if (operation === "status") {
  const [transfer] = await db.all<{ digest: string }>({ sql: "SELECT digest FROM matie_personal_transfers WHERE direction='inbound' AND state='activated' ORDER BY created_at DESC LIMIT 1" });
  return { instanceId, importDigest: transfer?.digest ?? null, expiresAt: grant.expires_at };
 }
 const store = new PersonalTasteStore(db, grant.owner_id);
 const snapshot = await store.read();
 if (!snapshot.writable) throw new ApiError(403, "MATIE_HOSTED_GRANT_INACTIVE", "The hosted chat authorization is no longer active.");
 if (operation === "context") {
  const args = querySchema.safeParse(input);
  if (!args.success) throw new ApiError(400, "MATIE_HOSTED_QUESTION_INVALID", "Provide the current hosted chat question.");
  const culinary = culinaryContext(snapshot, args.data.query, { recent: args.data.recent });
  const fields = personalTasteFields(snapshot).map(({ id, cabinet, label, category }) => ({ id, cabinet, label, category }));
  return { instanceId, baseline: personalTasteHash(snapshot), culinary, fields };
 }
 const args = applySchema.safeParse(input);
 if (!args.success) throw new ApiError(400, "MATIE_HOSTED_MEMORY_INVALID", "Provide a grounded Taste change from the current owner message.");
 const data = args.data;
 const turn = { id: `hosted-${data.turnId}`, prompt: data.query, created_at: data.askedAt };
 if (snapshot.sources.some(source => source.reference === `chat:${turn.id}`)) return { instanceId, applied: true };
 if (data.baseline !== personalTasteHash(snapshot)) throw new ApiError(409, "MATIE_TASTE_CHANGED", "Taste changed after the reply started. Ask again to use its current evidence.");
 const current = culinaryContext(snapshot, data.query, { recent: data.recent });
 const change = prepareChatTaste(snapshot, turn, data, recallEvidence([...current.boundaries, ...current.judgments]));
 if (!change) return { instanceId, applied: false };
 const at = new Date().toISOString(), mutation = randomUUID();
 const [updated] = await db.batch([{ sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=?
  WHERE id='personal' AND owner_id=? AND revision=? AND writable=1 AND EXISTS(
   SELECT 1 FROM matie_personal_hosted_chat_grants WHERE id=? AND owner_id=? AND revoked_at IS NULL AND expires_at>?)`,
  values: [mutation, at, grant.owner_id, snapshot.revision, grant.id, grant.owner_id, at] }, ...change.statements(mutation)]);
 if (!updated.changes) {
  const latest = await store.read();
  if (latest.sources.some(source => source.reference === `chat:${turn.id}`)) return { instanceId, applied: true };
  throw new ApiError(409, "MATIE_TASTE_CHANGED", "Taste or its hosted chat authorization changed. Ask again after reconnecting.");
 }
 return { instanceId, applied: true };
}
