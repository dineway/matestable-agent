import { z } from "zod";

export const gameMediaKindSchema = z.enum(["diary", "postcard", "photo"]);
export type GameMediaKind = z.infer<typeof gameMediaKindSchema>;
export const gameMediaIdSchema = z.string().regex(/^[a-f0-9-]{36}:\d+:(diary|postcard|photo)$/).max(150);
export const gameImageModelSchema = z.object({
 baseUrl: z.url().max(2048).refine(value => { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash; }),
 model: z.string().trim().min(1).max(200),
}).strict();
export const gameMediaSettingsSchema = z.object({ version: z.number().int().min(0), image: gameImageModelSchema.nullable() }).strict();
export type GameMediaSettings = z.infer<typeof gameMediaSettingsSchema>;
export type GameImageModel = z.infer<typeof gameImageModelSchema>;
export const gameMediaRunSchema = z.object({ id: gameMediaIdSchema.optional(), retry: z.boolean().default(false), steps: z.number().int().min(1).max(3).default(1) }).strict();
export const gameMediaProgressSchema = z.object({
 state: z.enum(["pending", "running", "failed"]), attempts: z.number().int().min(0),
 error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type GameMediaProgress = z.infer<typeof gameMediaProgressSchema>;
export const gameMediaStatusSchema = z.object({
 settings: gameMediaSettingsSchema, storageAvailable: z.boolean(), imageKeyAvailable: z.boolean(),
 pending: z.number().int().min(0), running: z.number().int().min(0), failed: z.number().int().min(0), ready: z.number().int().min(0),
 attention: z.array(z.object({ id: gameMediaIdSchema, kind: gameMediaKindSchema, title: z.string(), progress: gameMediaProgressSchema })),
});
export type GameMediaStatus = z.infer<typeof gameMediaStatusSchema>;
