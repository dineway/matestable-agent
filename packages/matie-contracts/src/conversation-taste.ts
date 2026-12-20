import { z } from "zod";
import { tasteCategories } from "./taste-cabinets.js";

export const conversationMemorySchema = z.object({
 category: z.enum(tasteCategories), text: z.string().min(1).max(2000), basis: z.enum(["statement", "inference"]),
 quote: z.string().min(1).max(2000), sourceId: z.string().nullable(),
 cabinetId: z.string().max(100).nullable().optional(), fieldKey: z.string().max(140).nullable().optional(),
 tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(), replaces: z.array(z.string()).max(5).default([]),
});
export const conversationForgetSchema = z.object({ id: z.string().min(1).max(160), version: z.number().int().min(1), quote: z.string().min(1).max(2000) }).strict();
export const conversationTasteReceiptSchema = z.object({ saved: z.number().int().min(0), tentative: z.number().int().min(0), replaced: z.number().int().min(0), forgotten: z.number().int().min(0) });
export const personalConversationResponse = z.object({ reply: z.string().min(1).max(60_000), memories: z.array(conversationMemorySchema).max(5), forget: z.array(conversationForgetSchema).max(5).default([]) }).strict();
export type ConversationMemory = z.infer<typeof conversationMemorySchema>;
export type ConversationForget = z.infer<typeof conversationForgetSchema>;
export type ConversationTasteReceipt = z.infer<typeof conversationTasteReceiptSchema>;
