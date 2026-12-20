import { tasteProfileResponse, type TasteEntry, type TasteEdit, type TasteEdits } from "@matestable/matie-contracts/taste-projection";
export { tasteProfileResponse, type TasteEntry, type TasteEdit, type TasteEdits } from "@matestable/matie-contracts/taste-projection";
import { emptyPublicTaste, publicTasteDining, publicTasteFields, type PublicTasteSections } from "@matestable/matie-contracts/taste-cabinets";
import { ApiError } from "@matestable/matie-contracts/errors";

export const publicTasteJudgmentInstructions = `Keep the supported reason and conditions that would guide a new choice. For example, preserve what balances a flavour, when a technique works, what the occasion calls for or what the owner hopes to understand next. Preserve exceptions and distinguish exploration goals from settled preferences. Do not fill missing reasons with general knowledge.`;

/** Validate before any host commits a model result or a submitted projection. */
export function validatedTasteEntries(input: unknown, context: { versions: Record<string, string>; edits: TasteEdits; allowedSources?: ReadonlySet<string> }): TasteEntry[] {
 const parsed = tasteProfileResponse.safeParse(input);
 if (!parsed.success) throw new ApiError(422, "TASTE_RESULT_INVALID", "The result is not a usable Taste summary. Your notes and wording are kept.");
 const { versions, edits, allowedSources } = context;
 if (parsed.data.entries.some(entry => entry.sources.some(id => !versions[id] || allowedSources && !allowedSources.has(id))))
  throw new ApiError(422, "TASTE_EVIDENCE_INVALID", "Public Taste must cite current confirmed culinary evidence.");
 for (const [field, edit] of Object.entries(edits)) {
  if (!edit?.text || !versions[`edit:${field}`]) continue;
  const entries = parsed.data.entries.filter(entry => entry.field === field && entry.sources.includes(`edit:${field}`));
  if (!entries.length) throw new ApiError(422, "TASTE_EDIT_NOT_MERGED", "The summary omitted your edited wording. Your existing wording is kept for retry.");
  if (edit.base.length && entries.some(entry => !entry.sources.some(id => !id.startsWith("edit:"))))
   throw new ApiError(422, "TASTE_EVIDENCE_INVALID", "Edited Taste needs current supporting evidence. Removed sources cannot be restored.");
 }
 const entries = parsed.data.entries.filter(entry => edits[entry.field]?.text !== "")
  .map(entry => ({ ...entry, versions: Object.fromEntries(entry.sources.map(id => [id, versions[id]])) }));
 if (Buffer.byteLength(JSON.stringify(publicTasteDining(tasteSections(entries))), "utf8") > 7600)
  throw new ApiError(422, "TASTE_SUMMARY_TOO_LONG", "Public Taste needs a shorter summary. Your private notes are kept.");
 return entries;
}

export function tasteEditBase(field: typeof publicTasteFields[number], entries: TasteEntry[], previous?: TasteEdit): TasteEntry[] {
	const current = entries.filter(entry => entry.field === field);
	const bases = current.length ? current.flatMap(entry => {
		const sources = entry.sources.filter(id => !id.startsWith("edit:"));
		if (!sources.length) return previous?.base ?? [];
		return [{ ...entry, sources, versions: Object.fromEntries(sources.map(id => [id, entry.versions[id]])) }];
	}) : previous?.base ?? [];
	return [...new Map(bases.map(entry => [JSON.stringify(entry), entry])).values()];
}

export function tasteSections(entries: TasteEntry[]): PublicTasteSections {
	const value = emptyPublicTaste();
	for (const field of publicTasteFields) value[field] = entries.filter(entry => entry.field === field).map(entry => entry.text).join("\n");
	return value;
}

/** Evidence changes withdraw the old projection before another model call completes. */
export function currentTasteEntries(stored: string, versions: Record<string, string>, edits: TasteEdits = {}): TasteEntry[] {
	const entries: TasteEntry[] = JSON.parse(stored || "[]");
	if (!Array.isArray(entries)) return [];
	return entries.filter(entry => edits[entry.field]?.text !== "" && entry.sources.length && entry.sources.every(id => versions[id] && entry.versions?.[id] === versions[id]));
}
