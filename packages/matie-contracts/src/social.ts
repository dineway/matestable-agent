import { z } from "zod";
export const personalFrameworkSchema = z.object({ id: z.string(), name: z.string(), lens: z.string(), questions: z.array(z.string()).readonly() });
export const personalXObservationSchema = z.object({
 profileUrl: z.string(), access: z.enum(["available", "partial", "unavailable"]), reason: z.string(), evidencePostIds: z.array(z.string()),
 createdAt: z.string(), framework: personalFrameworkSchema, version: z.number().int().positive().default(1),
});
export const personalXStatusSchema = z.object({
 setups: z.array(personalXObservationSchema.extend({ initialCaptureOpen: z.boolean().optional() })),
 totalSetups: z.number().int(), totalPosts: z.number().int(), automaticPolling: z.literal(false),
 history: z.array(personalXObservationSchema).default([]), totalHistory: z.number().int().nonnegative().default(0),
 recentPosts: z.array(z.object({ id: z.string(), url: z.string().nullable(), title: z.string(), judgments: z.number().int(), capturedAt: z.string() })),
});
export const personalXPostResultSchema = personalXStatusSchema.extend({
 saved: z.literal(true), capture: z.enum(["created", "already-captured"]), sourceReference: z.string(),
});
export type PersonalXStatus = z.infer<typeof personalXStatusSchema>;
