import { z } from "zod";
import { mealRequestSchema, mealDecisionSchema } from "./meal.js";
import { conversationTasteReceiptSchema } from "./conversation-taste.js";

export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
export const MAX_ATTACHMENTS = 3;
export const MAX_CHAT_VENUES = 6;
export const priceBands = ["Free", "$", "$$", "$$$", "$$$$"] as const;
export const nearbyRadius = z.number().min(0.5).max(50);
export const defaultNearbyRadius = 3;
export const nearbyDiningIntent = /\b(?:near\s+me|nearby|close\s+to\s+me|around\s+here)\b|附近|周边|离我近/i;
export function asksForNearbyDining(text:string) {
 return nearbyDiningIntent.test(text) && /\b(?:restaurants?|caf[eé]s?|meal|breakfast|brunch|lunch|dinner|eat|places|food)\b|吃|餐厅|餐館|餐馆|咖啡|飯|饭|美食/i.test(text);
}
export const ATTACHMENT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const chatAttachmentSchema = z.object({
 id:z.uuid(), name:z.string().min(1).max(200), mime:z.enum(ATTACHMENT_TYPES), size:z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
}).strict();
export type ChatAttachment = z.infer<typeof chatAttachmentSchema>;
export const chatRestaurantSchema = z.object({id:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),title:z.string().min(1).max(500),href:z.url().max(2048)}).strict();
export type ChatRestaurant = z.infer<typeof chatRestaurantSchema>;
export const MAX_SAVED_VENUES = 500;
export const savedVenueSchema = z.object({
 id: chatRestaurantSchema.shape.id, name: z.string().trim().min(1).max(500), city: z.string().trim().max(160),
}).strict();
export type SavedVenue = z.infer<typeof savedVenueSchema>;
export const saveVenueInput = z.discriminatedUnion("saved", [
 savedVenueSchema.extend({ saved: z.literal(true) }), savedVenueSchema.pick({id:true}).extend({ saved:z.literal(false) }),
]);
export const chatInput = z.object({ chatId: z.uuid(), requestId: z.uuid(), text: z.string().trim().min(1).max(8000), retry: z.boolean().default(false), editOf: z.object({ source: z.string().min(1).max(100), revision: z.string().max(100), regenerate: z.literal(true).optional() }).optional(), branchRevision: z.string().max(100).optional(), meal: mealRequestSchema.optional(), attachmentIds: z.array(z.uuid()).min(1).max(MAX_ATTACHMENTS).optional(), venueIds:z.array(chatRestaurantSchema.shape.id).min(1).max(MAX_CHAT_VENUES).optional() }).strict();
export type PersonalChatInput = z.infer<typeof chatInput>;
const chatReference = z.object({ chatId:z.uuid(), revision:z.number().int().nonnegative() });
export const chatPreferenceInput = z.union([
 chatReference.extend({ action:z.literal("rename"), title:z.string().trim().min(1).max(180) }).strict(),
 chatReference.extend({ action:z.enum(["pin","unpin","archive","restore"]) }).strict(),
]);
export const personalChatSchema = z.object({ id: z.string(), title: z.string(), created_at: z.string(), updated_at: z.string(),
	preferenceRevision:z.number().int().nonnegative().optional(), pinned_at:z.string().nullable().optional(), archived_at:z.string().nullable().optional(),
 status: z.enum(["Replying", "New reply", "Needs retry", "Waiting for model", "Paused"]).nullable().optional() });
export const chatTurnSchema = z.object({ venues:z.array(chatRestaurantSchema).max(MAX_CHAT_VENUES).optional(), attachments:z.array(chatAttachmentSchema).max(MAX_ATTACHMENTS).optional(), sequence: z.number().int(), id: z.string(), chat_id: z.string(), prompt: z.string(), reply: z.string(), status: z.enum(["running", "completed", "failed", "interrupted"]),
 error_code: z.string().nullable(), error_message: z.string().nullable(), model: z.string(), model_mode: z.string(), created_at: z.string(), updated_at: z.string(), importedFrom: z.string().optional(), meal: mealRequestSchema.optional(), decision: mealDecisionSchema.optional(), taste: conversationTasteReceiptSchema.optional(), replyKey: z.string().optional() });
export const chatEventSchema = z.union([z.object({ type: z.enum(["saved", "done"]), turn: chatTurnSchema }), z.object({ type: z.enum(["text", "progress"]), text: z.string() }), z.object({ type: z.literal("error"), message: z.string() })]);
export const conversationSchema = z.object({ chat: personalChatSchema, turns: z.array(chatTurnSchema), questionVersions: z.object({ revision: z.string(), groups: z.record(z.string(), z.array(z.string())) }).optional(), before: z.number().nullable() });
export type PersonalChat = z.infer<typeof personalChatSchema>;
export type ChatTurn = z.infer<typeof chatTurnSchema>;
export type ChatEvent = z.infer<typeof chatEventSchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export const chatReadingSchema = z.object({
	revision: z.number().int().nonnegative(),
	anchor: z.object({ messageId: z.string().min(1).max(100), paragraph: z.number().int().min(0).max(1000) }).nullable(),
}).strict();
export const chatSeenInput = z.object({ chatId: z.uuid(), id: z.string().min(1).max(100) }).strict();
export const personalChatJobSchema = z.object({
	id: z.uuid(), state: z.enum(["queued", "running", "waiting", "completed", "failed", "stopped", "skipped", "withdrawn"]),
	prompt: z.string(), pendingFiles:z.array(chatAttachmentSchema.shape.name).max(MAX_ATTACHMENTS).optional(), createdAt: z.string(), partials: z.array(z.string()), turn: chatTurnSchema.nullable(),
});
export const personalChatAction = z.enum(["stop", "resume", "withdraw", "retry", "skip"]);
export type ChatReadingPosition = z.infer<typeof chatReadingSchema>;
export type PersonalChatJob = z.infer<typeof personalChatJobSchema>;

export const questionBranchSchema = z.discriminatedUnion("action", [
 z.object({ action: z.literal("edit"), source: z.string().min(1).max(100), target: z.uuid(), text: z.string().trim().min(1).max(8000), revision: z.string().max(100) }).strict(),
 z.object({ action: z.literal("regenerate"), source: z.string().min(1).max(100), target: z.uuid(), text: z.string().trim().max(8000), revision: z.string().max(100) }).strict(),
 z.object({ action: z.literal("select"), source: z.string().min(1).max(100), target: z.string().min(1).max(100), revision: z.string().max(100) }).strict(),
]);
export type QuestionBranch = z.infer<typeof questionBranchSchema>;
export type QuestionVersions = { revision: string; groups: Record<string, string[]> };
