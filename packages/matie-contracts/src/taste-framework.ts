import { z } from "zod";

export const localDinerStartingPoint = {
 name: "Everyday local", lens: "Understand what makes a meal worth returning for.",
 questions: ["Which flavour and texture combinations stay satisfying on repeat visits?", "What makes service and surroundings work for an ordinary meal?", "What would be useful to learn before choosing the next regular place?"],
} as const;

export const tasteLibraryProfileSchema = z.object({
 id: z.string().min(1).max(100), revision: z.string().min(1).max(100), title: z.string().min(1).max(200),
 url: z.url().max(2048).refine(value => { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; }),
 city: z.string().max(100), flavours: z.string().max(2000), lens: z.string().max(2000),
}).strict().refine(value => Boolean(value.flavours || value.lens) && JSON.stringify(value).length <= 8000, "A library profile needs a bounded culinary perspective.");
export const tasteStartingPointSchema = z.object({
 format: z.literal("matie-taste-start/1"), version: z.number().int().positive(),
 status: z.enum(["matched", "waiting-for-evidence", "library-unavailable", "no-match"]),
 profile: tasteLibraryProfileSchema.nullable(),
 evidence: z.array(z.object({ id: z.string().min(1).max(120), version: z.number().int().positive(), text: z.string().min(1).max(2000),
  category: z.string().max(100), cabinetId: z.string().max(100).nullable(), basis: z.enum(["statement", "inference"]) }).strict()).max(3),
 terms: z.array(z.string().min(1).max(100)).max(16), librarySize: z.number().int().min(0).max(750), limited: z.boolean(),
}).strict().refine(value => value.status === "matched" ? Boolean(value.profile && value.evidence.length && value.terms.length)
 : value.profile === null && value.evidence.length === 0 && value.terms.length === 0, "Only an evidenced match has a library reference.");
export const tasteStartingPointViewSchema = z.object({ observation: tasteStartingPointSchema, capturedAt: z.string(), current: z.boolean() }).strict();
export type TasteLibraryProfile = z.infer<typeof tasteLibraryProfileSchema>;
export type TasteStartingPoint = z.infer<typeof tasteStartingPointSchema>;
export type TasteStartingPointView = z.infer<typeof tasteStartingPointViewSchema>;
