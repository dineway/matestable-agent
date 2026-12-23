import { z } from "zod";
import { chatAttachmentSchema, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from "./chat.js";

export const runnerTokenPattern = /^matie-run-[A-Za-z0-9_-]{43}$/;
export const runnerCodeSchema = z.string().regex(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
export const runnerPairStartSchema = z.object({ label: z.string().trim().min(1).max(80) }).strict();
export const runnerPairDecisionSchema = z.object({ code: runnerCodeSchema, approve: z.boolean() }).strict();
export const runnerPairPollSchema = z.object({ token: z.string().regex(runnerTokenPattern) }).strict();
export const runnerModelSchema = z.object({ id: z.string().min(1).max(200), name: z.string().max(200) }).strict();
export const runnerPulseSchema = z.object({ session: z.string().uuid(), profile: z.string().uuid(), label: z.string().min(1).max(80), available: z.boolean(),
 models: z.array(runnerModelSchema).max(200), job: z.object({ id: z.string().uuid(), lease: z.string().uuid() }).strict().optional() }).strict();
export const runnerClaimSchema = z.object({ session: z.string().uuid(), claim: z.string().uuid() }).strict();
export const runnerConnectionIdSchema = z.string().uuid();
export const runnerPublishSchema = z.object({ session: z.string().uuid(), id: z.string().uuid(), lease: z.string().uuid(), sequence: z.number().int().min(1), text: z.string().max(60_000),
 state: z.enum(["running", "completed", "failed"]), error: z.object({ code: z.string().regex(/^[A-Z0-9_]{1,80}$/), message: z.string().min(1).max(400) }).strict().optional() }).strict()
 .refine(value => value.state !== "completed" || Boolean(value.text.trim()))
 .refine(value => value.state === "failed" ? Boolean(value.error) : !value.error);
export const runnerFileSchema = chatAttachmentSchema.extend({ data:z.string().min(4).max(Math.ceil(MAX_ATTACHMENT_BYTES/3)*4) }).strict();
export const runnerContextSchema = z.object({ instructions: z.string().max(200_000), messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(60_000), attachments: z.array(runnerFileSchema).max(MAX_ATTACHMENTS).optional() }).strict()).min(1).max(100) }).strict();
export const runnerJobSchema = z.object({ id: z.string().uuid(), lease: z.string().uuid(), model: z.string(), deadline: z.number(), request: runnerContextSchema }).strict();
export type RunnerJob = z.infer<typeof runnerJobSchema>;
export const runnerStatusSchema = z.object({ connections: z.array(z.object({ id: z.string().uuid(), label: z.string(), profileLabel: z.string().nullable(),
 createdAt: z.string(), lastSeen: z.number(), online: z.boolean(), available: z.boolean(), revoked: z.boolean(), models: z.array(runnerModelSchema), completedAt: z.string().nullable() })),
 pairs: z.array(z.object({ code: runnerCodeSchema, label: z.string(), expiresAt: z.number() })) });
export type RunnerStatus = z.infer<typeof runnerStatusSchema>;
