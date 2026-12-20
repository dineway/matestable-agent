import { keepsakeTitle, venueMotif, eligibleLuckyItems, rewardChances, TRAVEL_RULES, type TravelRules, type UnlockProgress } from "@matestable/matie-contracts/travel/catalog";
import type { RewardKind, TravelBag, TravelEvent, TravelPlan } from "@matestable/matie-contracts/travel/types";
import { draw } from "./journey.ts";

export type TravelMilestone = { at: number; kind: "window" | "stop" | "return"; index: number };
export function travelMilestones(plan: TravelPlan, kind: TravelBag["kind"], processedStops: number, processedWindows: number, windowMs = 86_400_000): TravelMilestone[] {
	const start = Date.parse(plan.departedAt), end = Date.parse(plan.returnsAt), milestones: TravelMilestone[] = [];
	for (let index = processedStops; index < plan.stops.length; index++) milestones.push({ at: Date.parse(plan.stops[index].arrivalAt), kind: "stop", index });
	if (kind === "expedition") for (let index = processedWindows; start + (index + 1) * windowMs < end; index++) milestones.push({ at: start + (index + 1) * windowMs, kind: "window", index });
	milestones.push({ at: end, kind: "return", index: 0 });
	const order = { window: 0, stop: 1, return: 2 };
	return milestones.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
}

export type WindowFind = { kind: RewardKind; title: string; text: string; pending: boolean; rarity: "ordinary" | "rare"; itemId: string | null; stopIndex: number };
export interface FindProgress { photos: number; photoWindows: number; diaries: number }

export function photoOpportunity(plan: TravelPlan, stops: number[]) {
 return plan.photosAvailable !== false && Boolean(plan.character?.src) && stops.some(i => Boolean(plan.stops[i].venue.image?.src));
}

export function travelWindowFinds(plan: TravelPlan, bag: TravelBag, seed: string, window: number, stops: number[], progress?: FindProgress): WindowFind[] {
 if (!stops.length) return [];
 const last = stops.at(-1)!;
 const chance = rewardChances(bag.luckyItem), roll = (kind: string) => draw(seed, "window:" + window + ":" + kind);
 const finds: WindowFind[] = [];
 function choose(key: string, eligible: (index: number) => boolean) {
  const pool = stops.filter(eligible);
  return pool.length ? pool[Math.floor(roll(key + "-stop") * pool.length)] : undefined;
 }
 function add(stopIndex: number, kind: RewardKind, title: string, text: string, pending = false, rarity: WindowFind["rarity"] = "ordinary") {
  finds.push({ stopIndex, kind, title, text, pending, rarity, itemId: null });
 }
 add(last, "diary", plan.name + "’s travel diary", plan.stops[last].moment ?? plan.name + " explored " + stops.map(i => plan.stops[i].venue.name).join(" and ") + " on a virtual journey.", true);
 const photo = choose("photo", i => Boolean(plan.stops[i].venue.image?.src));
 const firstPhotoDue = progress && !progress.photos && progress.photoWindows >= 2;
 if (photo !== undefined && photoOpportunity(plan, stops) && (firstPhotoDue || roll("photo") < chance.photo)) {
  add(photo, "photo", "A moment at " + plan.stops[photo].venue.name, "An imagined travel photo of " + plan.name + " based on a real place.", true);
 }
 const mail = choose("postcard", i => Boolean(plan.stops[i].venue.description.trim()));
 if (mail !== undefined && roll("postcard") < chance.postcard) {
  const venue = plan.stops[mail].venue;
  add(mail, "postcard", "Greetings from " + venue.cityName, plan.name + " sent a little memory from " + venue.name + ".", true);
 }
 const local = choose("specialty", i => plan.stops[i].venue.specialties.length > 0);
 const reunion = stops.find(i => plan.stops[i].takeawayDish);
 if (reunion !== undefined) {
  const stop = plan.stops[reunion];
  add(reunion, "specialty", "Table to trail · " + stop.takeawayDish, "We shared this at home before I visited " + stop.venue.name + ".");
 } else if (local !== undefined && roll("specialty") < chance.specialty) {
  const venue = plan.stops[local].venue;
  add(local, "specialty", venue.specialties[Math.floor(roll("specialty-choice") * venue.specialties.length)], "A virtual taste of " + venue.name + " for my collection.");
 }
 if (progress?.diaries === 0 || roll("collectible") < chance.collectible) {
  const rare = roll("rarity") < chance.rare;
  add(last, "collectible", keepsakeTitle(venueMotif(plan.stops[last].venue), rare), "A memory of my stop at " + plan.stops[last].venue.name + ".", false, rare ? "rare" : "ordinary");
 }
 return finds;
}

// The photo worker reads the last reference. Keep a single stop's weather, date and companions together.
export function findContext(plan: TravelPlan, bag: TravelBag, stops: number[], at: string, events: TravelEvent[], kind: RewardKind, stopIndex: number, photoIndex: number) {
 const stop = plan.stops[stopIndex];
 const selected = kind === "diary" ? stops.map(index => plan.stops[index]) : [stop];
 return { name: plan.name, personality: plan.personality, character: plan.character, venues: selected.map(s => s.venue),
  weather: stop.weather, activity: stop.activity, wish: bag.wish, at, food: bag.food, luckyItem: bag.luckyItem, tripKind: bag.kind,
  moments: selected.map(s => ({ place: s.venue.name, transport: s.route.transport, visit: s.visit, detail: s.moment, wish: s.matchedWish })),
  events: events.filter(event => selected.some(s => s.venue.id === event.venueId)),
  ...(kind === "postcard" ? { postcardAt: stop.arrivalAt, visit: stop.visit } : {}),
  ...(kind === "diary" ? { photoOpportunity: photoOpportunity(plan, stops) } : {}),
  ...(kind === "photo" ? {
   photoIndex, photoAt: stop.arrivalAt, visit: stop.visit,
   frame: (Math.floor(draw(plan.character?.src ?? "", "framing:" + stop.venue.id) * 4) + (stop.visit ?? photoIndex + 1) - 1) % 4,
  } : {}) };
}

export function travelGearFind(seed: string, window: number, progress: UnlockProgress & { ownedItems: readonly string[] }, misses: number, rules: TravelRules = TRAVEL_RULES) {
	const eligible = eligibleLuckyItems(progress, progress.ownedItems, rules);
	if (!eligible.length) return { item: null, misses };
 const thermos = eligible.find(item => item.id === "warm-thermos");
 if (thermos) return { item: thermos, misses: 0 };
	const unlocked = misses >= rules.gearGuaranteeWindow - 1 || draw(seed, `window:${window}:gear`) < rules.gearChance;
	return { item: unlocked ? eligible[Math.floor(draw(seed, `window:${window}:gear-choice`) * eligible.length)] : null, misses: unlocked ? 0 : misses + 1 };
}

export function virtualArrivalEvents(tripId: string, plan: TravelPlan, bag: TravelBag, seed: string, index: number, familiar: readonly (TravelEvent | string)[], windowMs = 86_400_000): TravelEvent[] {
	const stop = plan.stops[index], window = bag.kind === "ordinary" ? 0 : Math.floor((Date.parse(stop.arrivalAt) - Date.parse(plan.departedAt)) / windowMs);
	const confident = (plan.growth?.courage ?? 0) >= 3 || plan.personality === "playful", resourceful = (plan.growth?.resourcefulness ?? 0) >= 6;
	const chance = rewardChances(bag.luckyItem), roll = (key: string) => draw(seed, `event:${window}:${key}`), events: TravelEvent[] = [];
	if (roll("story") < chance.event) events.push({ id: `${tripId}:${window}:story`, kind: "invitation", title: bag.luckyItem === "courage-badge" ? "I asked first" : "A little invitation",
		text: bag.luckyItem === "courage-badge" ? "I took a breath, touched my badge and invited a fellow traveller to join me at " + stop.venue.name + "." : `${plan.name} ${confident ? "joined in straight away" : "took a quiet look around before joining"} at ${stop.venue.name}: ${stop.activity.toLowerCase()}. This was a game invitation in Matie’s virtual day, not an invitation from the business.`, at: stop.arrivalAt, venueId: stop.venue.id });
	if (roll("companion") < chance.companion) {
		const names = ["Pip", "Clover", "Milo", "Juniper"];
  const friends = familiar.flatMap<{ name: string; place?: string }>(e => typeof e === "string" ? [{ name: e, place: undefined }] : e.companion?.virtual ? [e.companion] : []);
  const knownNames = [...new Set(friends.map(f => f.name))].filter(name => names.includes(name));
  const pool = bag.luckyItem === "friendship-bell" && knownNames.length && roll("reunion") < .6 ? knownNames : names;
  const name = pool[Math.floor(roll("name") * pool.length)], known = friends.filter(f => f.name === name).at(-1);
		events.push({ id: `${tripId}:${window}:companion`, kind: "companion", title: `${known ? "A familiar face" : "A new friend"}: ${name}`,
			text: known?.place ? (known.place === stop.venue.name
     ? name + " remembered our last visit here. This time we traded ideas for our next stop."
     : name + " and I compared today’s stop with our last adventure at " + known.place + ".")
    : `${plan.name} ${known ? "caught up with" : "met"} ${name}, a virtual travel companion, and shared a little story about exploring ${stop.venue.cityName}.`,
   companion: { name, virtual: true, place: stop.venue.name }, at: stop.arrivalAt, venueId: stop.venue.id });
	}
	if (stop.weather && (stop.weather.precipitation >= 2 || stop.weather.windSpeed >= 12)) events.push({ id: `${tripId}:${index}:weather`, kind: "weather", title: "A change in the weather",
		text: bag.kind === "expedition" && bag.luckyItem === "leaf-umbrella" ? "My leaf umbrella saved 4 stamina in the rough weather at " + stop.venue.name + "." :
    `The forecast near ${stop.venue.name} called for ${stop.weather.summary}. ${plan.name} ${resourceful ? "remembered an earlier trip and found a sheltered place to pause" : "took the day a little more slowly"}.`, at: stop.arrivalAt, venueId: stop.venue.id });
	return events;
}
