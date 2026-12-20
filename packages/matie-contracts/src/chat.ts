import { z } from "zod";
import { mealRequestSchema, mealDecisionSchema } from "./meal.js";
import { conversationTasteReceiptSchema } from "./conversation-taste.js";

export const chatInput = z.object({ chatId: z.uuid(), requestId: z.uuid(), text: z.string().trim().min(1).max(8000), retry: z.boolean().default(false), editOf: z.object({ source: z.string().min(1).max(100), revision: z.string().max(100), regenerate: z.literal(true).optional() }).optional(), branchRevision: z.string().max(100).optional(), meal: mealRequestSchema.optional() }).strict();
export type PersonalChatInput = z.infer<typeof chatInput>;
export const personalChatSchema = z.object({ id: z.string(), title: z.string(), created_at: z.string(), updated_at: z.string(),
	status: z.enum(["Replying", "New reply", "Needs retry", "Waiting for model", "Paused"]).nullable().optional() });
export const chatTurnSchema = z.object({ sequence: z.number().int(), id: z.string(), chat_id: z.string(), prompt: z.string(), reply: z.string(), status: z.enum(["running", "completed", "failed", "interrupted"]),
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
	prompt: z.string(), createdAt: z.string(), partials: z.array(z.string()), turn: chatTurnSchema.nullable(),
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
