import { z } from "zod";
import { personalCharacterSchema, personalModelSchema } from "./personal-settings.js";
import { publicTasteFields } from "./taste-cabinets.js";
import { tasteEditsSchema } from "./taste-projection.js";

export const MAX_TASTE_ARCHIVE_BYTES = 1_500_000;
export const MAX_TASTE_HISTORY_ARCHIVE_BYTES = 8_000_000;
export const personalSettingsSchema = z.object({ version: z.number().int().min(0), character: personalCharacterSchema, model: personalModelSchema, showcase: z.boolean() }).strict();
export const personalModelChangeSchema = personalSettingsSchema.pick({ version: true, model: true });
export const storedPersonalMemorySchema = z.object({ id: z.string(), source_id: z.string(), category: z.string(), text: z.string(), basis: z.enum(["statement", "inference"]),
 cabinet_id: z.string().nullable(), field_key: z.string(), tags_json: z.string(), version: z.number().int(), corrected: z.number(), created_at: z.string(), updated_at: z.string(), deleted_at: z.string().nullable() });
export const publicTasteSectionsSchema = z.object(Object.fromEntries(publicTasteFields.map(field => [field, z.string()])) as Record<typeof publicTasteFields[number], z.ZodString>);
export const personalStateSchema = z.object({ revision: z.number().int(), writable: z.boolean(), draftScope: z.string(),
 cabinets: z.array(z.object({ id: z.string(), name: z.string(), description: z.string() })), memories: z.array(storedPersonalMemorySchema), publicTaste: publicTasteSectionsSchema,
 publicEdits: tasteEditsSchema, settings: personalSettingsSchema, modelKeyAvailable: z.boolean() });
export type PersonalSettings = z.infer<typeof personalSettingsSchema>;
export type PersonalState = z.infer<typeof personalStateSchema>;
export type PersonalMemory = z.infer<typeof storedPersonalMemorySchema>;
