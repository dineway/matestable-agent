export const tasteCabinets = [
	{ id: "flavour", name: "Flavour & texture", icon: "taste", description: "Balance, aroma and the textures you enjoy." },
	{ id: "craft", name: "Ingredients & techniques", icon: "guide", description: "What ingredients and cooking methods bring to a dish." },
	{ id: "cuisines", name: "Cuisines & drinks", icon: "recommendation", description: "Food traditions, dishes, coffee and drinks." },
	{ id: "occasions", name: "Dining occasions", icon: "network", description: "The setting and company that make a meal work." },
	{ id: "constraints", name: "Your boundaries", icon: "lock", description: "Dietary needs, budgets and practical limits. Always private." },
	{ id: "exploration", name: "Explore next", icon: "growth", description: "What you want to learn, appreciate and try." },
] as const;

export type TasteCabinetId = typeof tasteCabinets[number]["id"];
export const tasteCategories = ["Food & flavour", "Ingredients & techniques", "Cuisines & drinks", "Dining occasions", "Exploration goals", "Dietary boundaries", "Budget & occasions", "Places & experience", "Editorial voice"] as const;
export const categoryCabinet: Record<string, TasteCabinetId | "writing"> = {
	"Food & flavour": "flavour", "Ingredients & techniques": "craft", "Cuisines & drinks": "cuisines",
	"Dining occasions": "occasions", "Exploration goals": "exploration", "Dietary boundaries": "constraints",
	"Budget & occasions": "constraints", "Places & experience": "occasions", "Editorial voice": "writing",
};
export const cabinetCategory: Record<TasteCabinetId, typeof tasteCategories[number]> = {
	flavour: "Food & flavour", craft: "Ingredients & techniques", cuisines: "Cuisines & drinks",
	occasions: "Dining occasions", constraints: "Dietary boundaries", exploration: "Exploration goals",
};

export const publicTasteFields = ["preferences", "flavours", "knowledge", "standards", "occasions", "exploration"] as const;
export type PublicTasteField = typeof publicTasteFields[number];
export type PublicTasteSections = Record<PublicTasteField, string>;
export const publicTasteLabels: Record<PublicTasteField, string> = {
	preferences: "Food & drink", flavours: "Flavour & texture", knowledge: "Culinary understanding",
	standards: "What matters", occasions: "Dining occasions", exploration: "Exploration",
};
export const emptyPublicTaste = (): PublicTasteSections => Object.fromEntries(publicTasteFields.map(key => [key, ""])) as PublicTasteSections;

export function publicTasteEligible(item: { category: string; basis: string; deleted_at?: string | null }) {
	const cabinet = categoryCabinet[item.category];
	return !item.deleted_at && item.basis === "statement" && item.category !== "Places & experience"
		&& Boolean(cabinet) && cabinet !== "constraints" && cabinet !== "writing";
}

export function publicTasteDining(sections: PublicTasteSections) {
	const food = [sections.preferences, sections.knowledge, sections.standards, sections.occasions, sections.exploration].filter(Boolean).join("\n");
	return food || sections.flavours ? { food_preferences: food, decision_profile: { ...(sections.flavours ? { flavor_spectrum: sections.flavours } : {}) } } : null;
}
