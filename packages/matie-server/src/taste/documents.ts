import { createHash } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { builtInTasteFields, memoryField, type TasteFieldDefinition } from "@matestable/matie-contracts/taste-fields";
import { cabinetCategory, tasteCabinets } from "@matestable/matie-contracts/taste-cabinets";
import type { DiningPreferencesValue } from "@matestable/matie-contracts/dining-preferences";
import type { TasteObservation } from "@matestable/matie-contracts/taste-ui";

export type TasteCabinetSource = { id: string; name: string };
export type TasteFieldSource = { id: string; cabinet: string; label: string; deleted_at?: string | null };
export type TasteDocumentNote = TasteObservation & { field_key?: string | null; deleted_at?: string | null };

export function tasteTargets(cabinets: TasteCabinetSource[]) {
 return [...tasteCabinets.map(({ id, name }) => ({ id, name })), ...cabinets,
  { id: "public", name: "Public Taste" }, { id: "writing", name: "Writing" }];
}

export function tasteFieldDefinitions(cabinets: TasteCabinetSource[], customFields: TasteFieldSource[]): TasteFieldDefinition[] {
 return [...builtInTasteFields.map(field => ({ ...field })),
  ...cabinets.map(cabinet => ({ id: `${cabinet.id}:notes`, cabinet: cabinet.id, label: "Perspective & preferences", kind: "text" as const, category: "Food & flavour", custom: false })),
  ...customFields.filter(field => !field.deleted_at).map(field => ({ id: field.id, cabinet: field.cabinet, label: field.label, kind: "text" as const,
   category: cabinetCategory[field.cabinet as keyof typeof cabinetCategory] ?? (field.cabinet === "writing" ? "Editorial voice" : "Food & flavour"), custom: true }))];
}

/** Hosts supply only this owner's observations and optional legacy preference values. */
export function privateTasteDocument<Note extends TasteDocumentNote>(input: {
 cabinet: string; cabinets: TasteCabinetSource[]; fields: TasteFieldSource[]; notes: Note[]; preferences?: Partial<DiningPreferencesValue>;
}) {
 const target = tasteTargets(input.cabinets).find(item => item.id === input.cabinet && item.id !== "public");
 if (!target) throw new ApiError(404, "TASTE_CABINET_NOT_FOUND", "Choose an existing private Taste cabinet.");
 const definitions = tasteFieldDefinitions(input.cabinets, input.fields).filter(field => field.cabinet === target.id);
 return { ...target, fields: definitions.map(field => {
  const current = input.notes.filter(note => !note.deleted_at && memoryField(note) === field.id);
  const evidence = current.filter(note => note.basis === "statement"), tentative = current.filter(note => note.basis === "inference");
  const preference = field.preference ? input.preferences?.[field.preference] ?? "" : "";
  const parts = [String(preference), ...evidence.map(note => note.text)].filter(Boolean);
  const value = field.kind === "tags" ? [...new Set(parts.flatMap(part => part.split(/[,\n]/)).map(tag => tag.trim()).filter(Boolean))].join(", ") : parts.join("\n\n");
  const version = createHash("sha256").update(JSON.stringify([preference, current.map(note => [note.id, note.version])])).digest("hex");
  return { ...field, value, version, evidence, tentative };
 }) };
}
