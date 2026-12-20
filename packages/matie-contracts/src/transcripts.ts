import { z } from "zod";
import { tasteTimestampSchema } from "./timestamps.js";

const id = z.string().regex(/^[A-Za-z0-9:_-]{1,160}$/);
export const transcriptOriginSchema = z.string().max(2048).refine(value => {
 try { const url = new URL(value); return url.origin === value && (url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)); }
 catch { return false; }
});
const citationUrl = z.string().max(2048).refine(value => {
 try { const url = new URL(value); return !url.username && !url.password && (url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)); }
 catch { return false; }
});
export const transcriptAttachmentSchema = z.object({ id, name: z.string().min(1).max(200), mime: z.enum(["image/png", "image/jpeg", "image/webp", "application/pdf"]),
 size: z.number().int().min(1).max(10 * 1024 * 1024), sha256: z.string().regex(/^[a-f0-9]{64}$/), data: z.string().min(4).max(14_000_000) }).strict();
export const transcriptMessageSchema = z.object({ id, role: z.enum(["user", "assistant"]), text: z.string().max(120_000), createdAt: tasteTimestampSchema,
 state: z.enum(["complete", "partial"]), label: z.string().max(500).nullable(),
 citations: z.array(z.object({ id, title: z.string().max(500), href: citationUrl }).strict()).max(100),
 evidence: z.array(z.object({ id, version: z.number().int().positive(), sourceId: id.optional() }).strict()).max(200),
 attachments: z.array(id).max(30),
 questionVersion: z.object({group:id,position:z.number().int().nonnegative()}).optional(), hiddenBy: id.optional(),
}).strict();
export const originalTranscriptSchema = z.object({ id, title: z.string().min(1).max(500), sourceOrigin: transcriptOriginSchema,
 createdAt: tasteTimestampSchema, updatedAt: tasteTimestampSchema, archivedAt: tasteTimestampSchema.nullable(), pinned: z.boolean(),
 state: z.enum(["interview", "generating", "draft", "submitted", "cancelled", "failed"]),
 messages: z.array(transcriptMessageSchema).max(10_000),
}).strict();
export const transcriptArchiveSchema = z.object({ conversations: z.array(originalTranscriptSchema).max(500), files: z.array(transcriptAttachmentSchema).max(500) }).strict();
export const transcriptQuerySchema = z.object({ query: z.string().trim().max(200).default(""), offset: z.number().int().min(0).max(10_000).default(0) }).strict();
export type OriginalTranscript = z.infer<typeof originalTranscriptSchema>;
export type TranscriptArchive = z.infer<typeof transcriptArchiveSchema>;
export type TranscriptAttachment = z.infer<typeof transcriptAttachmentSchema>;
export const originalTranscriptListSchema = z.object({ conversations: z.array(z.object({ id, title: z.string(), source_origin: transcriptOriginSchema, updated_at: tasteTimestampSchema, archived_at: tasteTimestampSchema.nullable() })), nextOffset: z.number().nullable(), query: z.string() });
export const originalTranscriptViewSchema = z.object({ conversation: originalTranscriptSchema, files: z.array(transcriptAttachmentSchema.omit({ data: true })), totalMessages: z.number().int().nonnegative(), nextOffset: z.number().nullable(), query: z.string() });
