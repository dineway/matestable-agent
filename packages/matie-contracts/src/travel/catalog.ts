export { PIN_SERIES, collectedPins, keepsakeMotif, venueMotif, keepsakeTitle, type TravelMotif } from "./keepsakes.ts";
import type { TravelBag, TripKind } from "./types.ts";
export { travelWishIntent, venueTerms, type WishIntent } from "./wishes.ts";

export interface TravelRules {
	starterCoins: number; dailyCoins: number; foodPrice: number; ordinaryReward: number; expeditionReward: number;
	expeditionUnlockTrips: number; gearChance: number; gearGuaranteeWindow: number;
	ordinaryMinutesPerFood: number; expeditionHoursPerFood: number;
}
export const TRAVEL_RULES: Readonly<TravelRules> = {
	starterCoins: 120,
	dailyCoins: 20,
	foodPrice: 4,
	ordinaryReward: 16,
	expeditionReward: 60,
	expeditionUnlockTrips: 3,
	gearChance: 0.2,
	gearGuaranteeWindow: 5,
	ordinaryMinutesPerFood: 5,
	expeditionHoursPerFood: 24,
};

export const TRAVEL_BUDGETS = [10, 20, 40, 60] as const;
export const EXPEDITION_THEMES = [
 { id: "city-trail", name: "Around town", description: "A tasting trail with several stops in your home city." },
	{ id: "local-favourites", name: "Local favourites", description: "Follow real Mate recommendations across nearby cities." },
	{ id: "coffee-trail", name: "The coffee trail", description: "Explore cafes and coffee stops beyond home." },
	{ id: "long-lunch", name: "The long lunch", description: "Discover restaurants with time to linger along the way." },
] as const;

export interface LuckyItem {
	id: string;
	name: string;
	effect: string;
	detail: string;
	unlock: string;
	starter?: boolean;
	expeditionOnly?: boolean;
}

export const LUCKY_ITEMS: readonly LuckyItem[] = [
	{ id: "pocket-compass", name: "Pocket Compass", effect: "Double the weight of new places", detail: "Helps when the trail mixes familiar places and new ones. It has no effect on a planned return.", unlock: "Ready from the start", starter: true },
	{ id: "four-leaf-charm", name: "Four-leaf Charm", effect: "Special events 15% → 30%", detail: "A game invitation may become part of the story. Friend encounters and weather have separate chances.", unlock: "Ready from the start", starter: true },
	{ id: "pocket-camera", name: "Pocket Camera", effect: "Photo chance 30% → 60%", detail: "Requires a venue photo, an avatar and an image connection. If the first two eligible chances miss, the third saves a photo to develop.", unlock: "You might find this from your first trip onward" },
	{ id: "collectors-satchel", name: "Collector's Satchel", effect: "Rare collectible chance 10% → 25%", detail: "This applies when you find a collectible. On a regular 25% draw, the overall chance of a rare find rises from 2.5% to 6.25%.", unlock: "May turn up after your first collectible" },
	{ id: "warm-thermos", name: "Warm Thermos", effect: "Movement stamina −10%", detail: "For expeditions only. Saves energy on every leg, including the way home.", unlock: "Yours after 3 ordinary trips. Opens grand expeditions.", expeditionOnly: true },
	{ id: "postmark-stamp", name: "Postmark Stamp", effect: "Postcard chance 20% → 45%", detail: "A stop with a published description can inspire a note. Look for the local stamp on the front.", unlock: "May turn up after three diary entries" },
	{ id: "local-flavour-pin", name: "Local Flavour Pin", effect: "Specialty chance 20% → 40%", detail: "A dish from a published menu can become a small souvenir for your collection.", unlock: "May turn up after three different places" },
	{ id: "friendship-bell", name: "Friendship Bell", effect: "Virtual companions 20% → 40%", detail: "A travelling friend might remember the last place you explored together.", unlock: "May turn up after meeting a new friend" },
	{ id: "leaf-umbrella", name: "Leaf Umbrella", effect: "Weather stamina losses −50%", detail: "On an expedition, heavy rain or strong wind costs 4 stamina instead of 8.", unlock: "May turn up after rough weather or an expedition", expeditionOnly: true },
	{ id: "courage-badge", name: "Courage Badge", effect: "One extra courage point on return", detail: "Matie may take the lead when an invitation comes up. The bonus applies once per successful trip.", unlock: "May turn up after your first expedition" },
];

export const luckyItem = (id: string) => LUCKY_ITEMS.find(item => item.id === id);
export const startingItems = () => LUCKY_ITEMS.filter(item => item.starter).map(item => item.id);
export const bagCost = (bag: Pick<TravelBag, "food" | "budget">, rules: TravelRules = TRAVEL_RULES) => bag.food * rules.foodPrice + bag.budget;
export function completionCoins(bag: TravelBag, rules: TravelRules = TRAVEL_RULES) {
 if (bag.kind === "expedition") return bag.theme === "city-trail" ? Math.min(bagCost(bag, rules), rules.expeditionReward) : rules.expeditionReward;
 // Personal worlds can deliberately set a different completion grant.
 return rules.ordinaryReward === TRAVEL_RULES.ordinaryReward ? Math.min(bagCost(bag, rules), rules.ordinaryReward) : rules.ordinaryReward;
}
export const tripDurationMs = (kind: TripKind, food: number, rules: TravelRules = TRAVEL_RULES) => food * (kind === "ordinary" ? rules.ordinaryMinutesPerFood * 60_000 : rules.expeditionHoursPerFood * 3_600_000);
export const ordinaryRadiusKm = (budget: number) => ({ 10: 10, 20: 30, 40: 60, 60: 100 } as Record<number, number>)[budget] ?? 0;

export interface UnlockProgress {
	ordinaryTrips: number;
	expeditions: number;
	diaries: number;
	venues: number;
	collectibles: number;
	companions: number;
	weatherEvents: number;
}

export function eligibleLuckyItems(progress: UnlockProgress, owned: readonly string[], rules: TravelRules = TRAVEL_RULES) {
	const conditions: Record<string, boolean> = {
		"pocket-camera": progress.ordinaryTrips > 0,
		"collectors-satchel": progress.collectibles > 0,
		"warm-thermos": progress.ordinaryTrips >= rules.expeditionUnlockTrips,
		"postmark-stamp": progress.diaries >= 3,
		"local-flavour-pin": progress.venues >= 3,
		"friendship-bell": progress.companions > 0,
		"leaf-umbrella": progress.weatherEvents > 0 || progress.expeditions > 0,
		"courage-badge": progress.expeditions > 0,
	};
	return LUCKY_ITEMS.filter(item => conditions[item.id] && !owned.includes(item.id));
}

export function rewardChances(item: string) {
	return {
		photo: item === "pocket-camera" ? 0.6 : 0.3,
		postcard: item === "postmark-stamp" ? 0.45 : 0.2,
		specialty: item === "local-flavour-pin" ? 0.4 : 0.2,
		collectible: 0.25,
		rare: item === "collectors-satchel" ? 0.25 : 0.1,
		event: item === "four-leaf-charm" ? 0.3 : 0.15,
		companion: item === "friendship-bell" ? 0.4 : 0.2,
	};
}

export function expeditionAvailable(progress: { ordinaryTrips: number; ownedItems: readonly string[] }, rules: TravelRules = TRAVEL_RULES) {
 return progress.ordinaryTrips >= rules.expeditionUnlockTrips && progress.ownedItems.includes("warm-thermos");
}

export function tripRadius(bag: Pick<TravelBag, "kind" | "theme" | "budget">) {
 return bag.kind === "ordinary" || bag.theme === "city-trail" ? ordinaryRadiusKm(bag.budget) : bag.budget * 25;
}

export function defaultTravelWish(kind: TripKind, theme: string) {
 if (theme === "city-trail") return "Try a taste of home in another neighbourhood.";
 if (kind === "ordinary") return "A quiet spot for tea…";
 if (theme === "coffee-trail") return "Follow independent cafes and discover a memorable cup of coffee.";
 if (theme === "long-lunch") return "Find a relaxed restaurant for a long lunch and seasonal dishes.";
 return "Explore local favourites and regional dishes recommended by Mates.";
}
