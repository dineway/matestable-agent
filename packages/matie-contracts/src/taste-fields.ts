import type { DiningPreferencesValue } from "./dining-preferences.ts";

export type TasteFieldDefinition = {
	id: string; cabinet: string; label: string; kind: "text" | "tags" | "number" | "currency" | "style";
	category: string; preference?: keyof DiningPreferencesValue; custom?: boolean;
};

function fields(cabinet: string, category: string, entries: Array<[string, string, TasteFieldDefinition["kind"], (keyof DiningPreferencesValue)?]>): TasteFieldDefinition[] {
	return entries.map(([key, label, kind, preference]) => ({ id: `${cabinet}:${key}`, cabinet, category, label, kind, ...(preference ? { preference } : {}) }));
}

export const builtInTasteFields: TasteFieldDefinition[] = [
	...fields("flavour", "Food & flavour", [
		["preferred", "Preferred flavours", "tags", "flavours"], ["aromas", "Aromas", "tags"],
		["textures", "Textures", "tags"], ["balance", "Flavour balance", "text"], ["judgments", "Judgments & exceptions", "text"],
	]),
	...fields("craft", "Ingredients & techniques", [
		["ingredients", "Ingredients", "tags"], ["provenance", "Provenance & seasonality", "text"],
		["methods", "Cooking methods", "tags"], ["understanding", "Technique understanding", "text"], ["dish", "What makes a dish work", "text"],
	]),
	...fields("cuisines", "Cuisines & drinks", [
		["cuisines", "Cuisines", "tags", "cuisines"], ["dishes", "Dishes", "tags"],
		["coffee", "Coffee & tea", "text"], ["drinks", "Other drinks", "tags"], ["pairings", "Pairings", "text"],
	]),
	...fields("occasions", "Dining occasions", [
		["occasions", "Occasions", "text", "occasions"], ["atmosphere", "Atmosphere & company", "text"],
		["sharing", "Worth sharing", "text", "sharing"], ["service", "Service", "text"], ["rules", "Decision rules", "text", "rules"],
	]),
	...fields("constraints", "Dietary boundaries", [
		["dietary", "Dietary needs & allergies", "text", "dietary"], ["avoid", "Things to avoid", "text", "redlines"],
		["area", "Starting area", "text", "neighbourhood"], ["travel", "Travel time · minutes", "number", "maxTravelMinutes"],
		["currency", "Budget currency", "currency", "currency"], ["everyday", "Everyday meal · per person", "number", "everydayBudget"],
		["treat", "A treat · per person", "number", "treatBudget"], ["celebration", "A celebration · per person", "number", "celebrationBudget"],
		["style", "Dining style", "style", "decisionGroup"], ["needs", "Other private needs", "text", "notes"],
		["judgments", "Personal boundaries", "text"],
	]),
	...fields("exploration", "Exploration goals", [
		["goals", "Learning goals", "text"], ["try", "Things to try", "tags"],
		["perspective", "Culinary perspective", "text"], ["questions", "Questions to explore", "text"],
	]),
	...fields("writing", "Editorial voice", [
		["tone", "Tone", "tags"], ["structure", "Structure", "text"],
		["vocabulary", "Vocabulary", "text"], ["conventions", "Examples & conventions", "text"],
	]),
];

const defaultFields: Record<string, string> = {
	"Food & flavour": "flavour:judgments", "Ingredients & techniques": "craft:understanding",
	"Cuisines & drinks": "cuisines:coffee", "Dining occasions": "occasions:atmosphere",
	"Places & experience": "occasions:atmosphere", "Exploration goals": "exploration:goals",
	"Dietary boundaries": "constraints:judgments", "Budget & occasions": "constraints:judgments",
	"Editorial voice": "writing:conventions",
};

export function memoryField(item: { field_key?: string | null; cabinet_id?: string | null; category: string }) {
	return item.field_key || (item.cabinet_id ? `${item.cabinet_id}:notes` : defaultFields[item.category]);
}
