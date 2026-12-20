import { firstMealQuestionSchema, firstMealReceiptSchema, type FirstMealDraft } from "@matestable/matie-contracts/onboarding";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalDatabase } from "./database.ts";

export async function personalFirstMeal(db: PersonalDatabase, ownerId: string, request: Request, input: unknown) {
 const client = request.headers.has("Matie-Client-Key");
 if (request.method === "GET") {
  if (client) throw new ApiError(403, "MATIE_BROWSER_REQUIRED", "Open the private chat to read this draft.");
  const [draft] = await db.all<FirstMealDraft>({ sql: `SELECT request_id AS id, question FROM matie_personal_first_meal
   WHERE owner_id=? AND question IS NOT NULL AND expires_at>?`, values: [ownerId, Date.now()] });
  return { draft: draft ?? null };
 }
 if (client) {
  const message = firstMealQuestionSchema.safeParse(input);
  if (!message.success) throw new ApiError(400, "MATIE_FIRST_MEAL_INVALID", "Choose a meal question of up to 1,000 characters.");
  const [saved] = await db.batch([{ sql: `INSERT INTO matie_personal_first_meal(owner_id,request_id,question,expires_at)
   SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND writable=1)
   ON CONFLICT(owner_id) DO UPDATE SET request_id=excluded.request_id,question=excluded.question,expires_at=excluded.expires_at
   WHERE request_id<>excluded.request_id`,
   values: [ownerId, request.headers.get("Matie-Owner-Request"), message.data.question, Date.now() + 86_400_000, ownerId] }]);
  if (!saved.changes) {
   const [prior] = await db.all({ sql: "SELECT 1 FROM matie_personal_first_meal WHERE owner_id=? AND request_id=?", values: [ownerId, request.headers.get("Matie-Owner-Request")] });
   if (!prior) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Open the active Matie to save a draft.");
  }
  return { drafted: true };
 }
 const receipt = firstMealReceiptSchema.safeParse(input);
 if (!receipt.success) throw new ApiError(400, "MATIE_FIRST_MEAL_INVALID", "Use the draft shown in this chat.");
 await db.batch([{ sql: "UPDATE matie_personal_first_meal SET question=NULL WHERE owner_id=? AND request_id=?", values: [ownerId, receipt.data.id] }]);
 return { received: true };
}
