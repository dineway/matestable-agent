import { z } from "zod";

export const historyCursorSchema = z.object({ sequence: z.number().int().nonnegative(), role: z.enum(["user", "assistant"]), offset: z.number().int().nonnegative(), complete: z.boolean() }).strict();
export const handoffReferenceSchema = z.object({ sourceId: z.string().min(1).max(220), quote: z.string().min(1).max(1000) }).strict();
export const handoffEntrySchema = z.object({ text: z.string().trim().min(1).max(800), sources: z.array(handoffReferenceSchema).min(1).max(4) }).strict();
export const handoffResponseSchema = z.object({ entries: z.array(handoffEntrySchema).max(16) }).strict();
export const chatContextSchema = z.object({
 state: z.enum(["recent", "ready", "partial", "failed", "outdated"]),
 entries: z.array(handoffEntrySchema), cursor: historyCursorSchema,
 remainingTurns: z.number().int().nonnegative(), retiredTurns: z.number().int().nonnegative(),
 error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export const chatSearchInputSchema = z.object({ query: z.string().trim().min(1).max(200), chatId: z.string().min(1).max(160).optional(),
 before: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(), limit: z.number().int().min(1).max(30).default(20) }).strict();
export const chatSearchResultSchema = z.object({ query: z.string(), before: z.number().nullable(), scanned: z.number().int().nonnegative(),
 hits: z.array(z.object({ chatId: z.string(), turnId: z.string(), sequence: z.number().int(), title: z.string(), createdAt: z.string(),
  status: z.enum(["running", "completed", "failed", "interrupted"]),
  matches: z.array(z.object({ role: z.enum(["user", "assistant"]), before: z.string(), match: z.string(), after: z.string() })) })) });
export type HistoryCursor = z.infer<typeof historyCursorSchema>;
export type HandoffEntry = z.infer<typeof handoffEntrySchema>;
export type ChatContext = z.infer<typeof chatContextSchema>;
export type ChatSearchInput = z.infer<typeof chatSearchInputSchema>;
export type ChatSearchResult = z.infer<typeof chatSearchResultSchema>;
