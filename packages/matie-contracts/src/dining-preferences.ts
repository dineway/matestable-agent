import { z } from "zod";

// Jevtown's eight decision groups, with no inferred budgets or dietary needs.
export const DINING_STYLES = [
	{ id: "quick", name: "The lunch regular", description: "Dependable food within 30 minutes on workdays." },
	{ id: "conversation", name: "The long-table friend", description: "Comfortable conversation when catching up with friends." },
	{ id: "family", name: "The family organiser", description: "Choice, predictable timing and space for everyone." },
	{ id: "solo", name: "The solo wanderer", description: "A comfortable solo meal without a large set menu." },
	{ id: "dietary", name: "The thoughtful diner", description: "Clear menu and ingredient information for declared dietary needs." },
	{ id: "discovery", name: "The flavour explorer", description: "Distinctive cooking and specific dishes to discover." },
	{ id: "occasion", name: "The occasion keeper", description: "Thoughtful celebrations with clear booking and service expectations." },
	{ id: "value", name: "The neighbourhood regular", description: "Easy, local meals that are worth their cost." },
] as const;

export const DINING_CURRENCIES = ["AUD", "NZD", "IDR", "JPY", "SGD", "THB", "USD", "EUR", "GBP"] as const;
const shortText = (label: string, limit = 200) => z.string().trim().max(limit, `${label}: use ${limit} characters or fewer.`).default("");
const budget = z.number().min(0).max(2_000_000).multipleOf(0.01).nullable().default(null);

export const diningPreferencesSchema = z.strictObject({
	notes: shortText("Additional preferences", 1000),
	decisionGroup: z.enum(["", ...DINING_STYLES.map(style => style.id)]).default(""),
	neighbourhood: shortText("Neighbourhood"),
	cuisines: shortText("Cuisines"),
	flavours: shortText("Flavours"),
	dietary: shortText("Dietary needs"),
	occasions: shortText("Dining occasions"),
	redlines: shortText("Things to avoid"),
	sharing: shortText("What makes a meal worth sharing"),
	rules: shortText("Decision rules", 600),
	currency: z.enum(["", ...DINING_CURRENCIES]).default(""),
	everydayBudget: budget,
	treatBudget: budget,
	celebrationBudget: budget,
	maxTravelMinutes: z.number().int().min(1).max(2000).nullable().default(null),
}).refine(value => new TextEncoder().encode(JSON.stringify(value)).length <= 6000,
	{ message: "Your preferences are too long. Shorten a few answers before saving." })
	.refine(value => value.currency || [value.everydayBudget, value.treatBudget, value.celebrationBudget].every(value => value === null),
	{ message: "Choose a currency for your budgets.", path: ["currency"] });

export type DiningPreferencesValue = z.infer<typeof diningPreferencesSchema>;
export const emptyDiningPreferences = () => diningPreferencesSchema.parse({});

/** A private request overlay; the published Persona and catalogue are never edited. */
export function privateDiningOverlay(value: DiningPreferencesValue) {
	const style = DINING_STYLES.find(style => style.id === value.decisionGroup);
	const budgets = [["Everyday", value.everydayBudget], ["Treat", value.treatBudget], ["Celebration", value.celebrationBudget]]
		.filter(([, amount]) => amount !== null).map(([label, amount]) => `${label}: ${value.currency} ${amount} per person`);
	const join = (parts: (string | undefined)[]) => parts.filter(Boolean).join("\n");
	return {
		food_preferences: join([value.cuisines && `Cuisines: ${value.cuisines}`, value.notes]),
		decision_profile: {
			flavor_spectrum: value.flavours,
			dietary_allergy_boundaries: value.dietary,
			contexts_budget_split: join([value.occasions, ...budgets]),
			experience_redlines: value.redlines,
			physical_anchors_geo_radius: join([value.neighbourhood && `Home neighbourhood: ${value.neighbourhood}`,
				value.maxTravelMinutes === null ? "" : `Maximum travel: ${value.maxTravelMinutes} minutes`]),
			culinary_lens_voice: join([style && `Dining style: ${style.name}. ${style.description}`,
				value.sharing && `Worth sharing: ${value.sharing}`, value.rules && `Decision rules: ${value.rules}`]),
		},
	};
}
