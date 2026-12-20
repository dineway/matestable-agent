import { ApiError } from "@matestable/matie-contracts/errors";
import { categoryCabinet, tasteCategories } from "@matestable/matie-contracts/taste-cabinets";
import { memoryField, type TasteFieldDefinition } from "@matestable/matie-contracts/taste-fields";
import { diningPreferencesSchema } from "@matestable/matie-contracts/dining-preferences";
import { tasteFieldChangeSchema, type TasteField } from "@matestable/matie-contracts/taste-ui";

/** Definitions and cabinet IDs must come from the authenticated owner's store. */
export function resolveTasteMemoryField(fields: TasteFieldDefinition[], cabinets: Array<{ id: string }>, input: {
 category: string; cabinetId?: string | null; fieldKey?: string | null;
}) {
 const field = fields.find(field => field.id === (input.fieldKey || memoryField({ category: input.category, cabinet_id: input.cabinetId })));
 if (!tasteCategories.some(category => category === input.category) || !field || (input.cabinetId
  ? field.cabinet !== input.cabinetId || !cabinets.some(cabinet => cabinet.id === input.cabinetId)
  : field.cabinet !== categoryCabinet[input.category]))
  throw new ApiError(400, "TASTE_FIELD_INVALID", "Choose an existing field in the matching Taste cabinet.");
 return { field, category: input.cabinetId || input.category === "Places & experience" ? input.category : field.category };
}

/** Plan an explicit owner edit; adapters commit the plan with a revision guard. */
export function planPrivateTasteFieldEdit(field: TasteField | undefined, input: unknown) {
 const parsed = tasteFieldChangeSchema.safeParse(input);
 if (!parsed.success) throw new ApiError(400, "TASTE_INPUT_INVALID", "Review the Taste fields and their limits.");
 const change = parsed.data;
 if (change.cabinet === "public") throw new ApiError(400, "TASTE_FIELD_FIXED", "Use the Public Taste projection service for this field.");
 if (!field || field.id !== change.field || field.cabinet !== change.cabinet) throw new ApiError(404, "TASTE_FIELD_NOT_FOUND", "This field is no longer available.");
 if (field.version !== change.version) throw new ApiError(409, "TASTE_FIELD_CHANGED", "This field changed elsewhere. Your text is kept.");
 const retired = [...field.evidence, ...field.tentative];
 const category = retired.find(note => categoryCabinet[note.category] === "constraints")?.category
  ?? retired.find(note => categoryCabinet[note.category] === "writing")?.category
  ?? retired.find(note => note.category === "Places & experience")?.category ?? field.category;
 const preferenceValue = field.kind === "number" ? change.value ? Number(change.value) : null : change.value;
 const changed = field.value !== change.value || field.tentative.length > 0;
 if (changed) {
  if (field.kind === "number" && change.value && (!/^\d+(\.\d+)?$/.test(change.value) || !Number.isFinite(preferenceValue)))
   throw new ApiError(400, "TASTE_NUMBER_INVALID", "Enter a non-negative number or leave this field empty.");
  if (field.preference && !diningPreferencesSchema.shape[field.preference].safeParse(preferenceValue).success)
   throw new ApiError(400, "TASTE_FIELD_VALUE_INVALID", "Use a supported value for this dining preference.");
 }
 return { ...change, changed, category, retired, preferenceValue };
}
