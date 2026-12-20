import { localDinerStartingPoint } from "@matestable/matie-contracts/taste-framework";
/** Learning scaffolds for local diners, never claims about an owner's life or preferences. */
export const personalTasteFrameworks = [
	{ id: "everyday-local", ...localDinerStartingPoint },
	{ id: "curious-local", name: "Curious local", lens: "Develop a vocabulary for unfamiliar dishes and food traditions.",
		questions: ["What distinguishes this dish within its food tradition?", "Which new flavours deserve a second try, and under what conditions?", "What comparison would help explain a new preference?"] },
	{ id: "craft-curious", name: "Craft curious", lens: "Understand how ingredients and cooking techniques shape a dish.",
		questions: ["How do ingredients, seasonality and technique affect the result?", "What makes the balance or texture of this dish work?", "Which preparation would be useful to compare next?"] },
	{ id: "shared-table", name: "Shared table", lens: "Understand how food, company and hospitality support an occasion.",
		questions: ["How does the food support conversation or sharing?", "Which service and setting details help this particular occasion?", "What tradeoff matters when choosing a familiar place or exploring together?"] },
] as const;

export type PersonalTasteFrameworkId = typeof personalTasteFrameworks[number]["id"];
