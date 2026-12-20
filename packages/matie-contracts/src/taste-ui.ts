import { z } from "zod";
import { diningPreferencesSchema } from "./dining-preferences.js";
import { publicTasteFields } from "./taste-cabinets.js";
import { tasteStartingPointViewSchema } from "./taste-framework.js";

export const tasteObservationSchema = z.object({
 id: z.string(), text: z.string(), version: z.number().int(), category: z.string(), cabinet_id: z.string().nullable(), basis: z.string(),
 sourceTitle: z.string().optional(), sourceText: z.string().optional(), sourceUrl: z.string().nullable().optional(),
});
export const tasteFieldSchema = z.object({
 id: z.string(), cabinet: z.string(), label: z.string(), kind: z.enum(["text", "tags", "number", "currency", "style"]),
 category: z.string(), preference: diningPreferencesSchema.keyof().optional(), custom: z.boolean().optional(),
 value: z.string(), version: z.string(), evidence: z.array(tasteObservationSchema), tentative: z.array(tasteObservationSchema), manual: z.boolean().optional(),
});
export const tasteDocumentSchema = z.object({ id: z.string(), name: z.string(), fields: z.array(tasteFieldSchema), pending: z.boolean().optional(), error: z.string().nullable().optional() });
export const tasteOverviewSchema = z.object({
 publicTaste: z.object(Object.fromEntries(publicTasteFields.map(field => [field, z.string()])) as Record<typeof publicTasteFields[number], z.ZodString>),
 cabinets: z.array(z.object({ id: z.string(), name: z.string() })),
 memories: z.array(tasteObservationSchema.pick({ id: true, category: true, cabinet_id: true, basis: true })),
 pending: z.boolean().optional(), error: z.string().nullable().optional(), learningError: z.string().nullable().optional(),
 startingPoint: tasteStartingPointViewSchema.nullable().optional(),
});
export const tasteFieldChangeSchema = z.object({ cabinet: z.string().min(1).max(100), field: z.string().min(1).max(140), version: z.string().min(1).max(128), value: z.string().trim().max(2000) }).strict();
export type TasteObservation = z.infer<typeof tasteObservationSchema>;
export type TasteField = z.infer<typeof tasteFieldSchema>;
export type TasteDocument = z.infer<typeof tasteDocumentSchema>;
export type TasteOverview = z.infer<typeof tasteOverviewSchema>;
