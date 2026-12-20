import { z } from "zod";
import { publicTasteFields } from "./taste-cabinets.js";

export const tasteProfileResponse = z.object({ entries: z.array(z.object({
	field: z.enum(publicTasteFields), text: z.string().trim().min(1).max(1500),
	sources: z.array(z.string().min(1).max(100)).min(1).max(30),
})).max(24) });
export type TasteEntry = z.infer<typeof tasteProfileResponse>["entries"][number] & { versions: Record<string, string> };
export type TasteEdit = { text: string; base: TasteEntry[] };
export type TasteEdits = Partial<Record<typeof publicTasteFields[number], TasteEdit>>;
export const tasteEntrySchema = tasteProfileResponse.shape.entries.element.extend({ versions: z.record(z.string(), z.string()) });
export const tasteEditsSchema = z.partialRecord(z.enum(publicTasteFields), z.object({ text: z.string(), base: z.array(tasteEntrySchema) }));
