import { gameOptionsSchema } from "@matestable/matie-contracts/travel/personal-game";
import { arrivalMoment } from "./moments.ts";
import { createHash } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { EXPEDITION_THEMES, TRAVEL_BUDGETS, completionCoins, venueMotif, travelWishIntent, tripRadius, tripDurationMs, venueTerms, type TravelRules, type WishIntent } from "@matestable/matie-contracts/travel/catalog";
import type { Coordinates, TravelBag, TravelPlan, TravelRange, TravelRoute, TravelVenue, TravelWeather, TripStage, Transport } from "@matestable/matie-contracts/travel/types";

export { gameDepartureSchema as departureSchema } from "@matestable/matie-contracts/travel/personal-game";

export function draw(seed: string, key: string): number {
	return createHash("sha256").update(`${seed}:${key}`).digest().readUInt32BE(0) / 0x100000000;
}

export function distanceKm(a: Coordinates, b: Coordinates) {
	const rad = Math.PI / 180;
	const lat = (b[1] - a[1]) * rad, lon = (b[0] - a[0]) * rad;
	const h = Math.sin(lat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(lon / 2) ** 2;
	return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

type RangeBag = Pick<TravelBag, "kind" | "budget" | "theme">;

function inRange(home: TravelPlan["home"], venues: TravelVenue[], bag: RangeBag) {
 const local = bag.kind === "ordinary" || bag.theme === "city-trail";
 const radius = tripRadius(bag);
 return venues.filter(venue => {
  if ((venue.city === home.city) !== local || distanceKm(home.coordinates, venue.coordinates) > radius) return false;
  if (local) return true;
  if (bag.theme === "coffee-trail") return /coffee|caf[eé]|咖啡/i.test([venue.cuisine, venue.name, venue.description].join(" "));
  if (bag.theme === "local-favourites") return venue.recommendations.length > 0;
  return !/\bbar only\b/i.test(venue.cuisine);
 });
}

export function packingFilters(input: unknown) {
 const result = gameOptionsSchema.safeParse(input);
 if (!result.success || (result.data.theme !== "ordinary" && !EXPEDITION_THEMES.some(t => t.id === result.data.theme)))
  throw new ApiError(400, "TRAVEL_OPTIONS_INVALID", "Choose a theme and valid packing preferences.");
 return result.data;
}

export type TakeawayTrail = { shops: Map<string, { dish: string; likes: number }>; snack?: string };
type Filters = { takeaway?: TakeawayTrail; followUp?: TravelBag["followUp"]; avoid?: string[] };
function filterVenues(pool: TravelVenue[], venues: TravelVenue[], visited: Set<string>, { followUp, avoid, takeaway }: Filters) {
 const choices = avoid?.length ? pool.filter(v => !avoid.some(venueTerms(v))) : pool;
 if (!followUp) return choices;
 const { venueId, mode } = followUp;
 if (mode === "takeaway") return takeaway?.shops.has(venueId) ? choices.filter(v => v.id === venueId) : [];
 const previous = visited.has(venueId) && venues.find(v => v.id === venueId);
 if (!previous) return [];
 const motif = venueMotif(previous);
 return choices.filter(v => mode === "again" ? v.id === venueId :
  v.id !== venueId && (Boolean(v.cuisine) && v.cuisine.toLowerCase() === previous.cuisine.toLowerCase() ||
   motif !== "shop" && venueMotif(v) === motif));
}

export function travelRanges(home: TravelPlan["home"], venues: TravelVenue[], visited: Set<string>, theme = "ordinary", filters: Filters = {}): TravelRange[] {
 const eligible = filterVenues(venues, venues, visited, filters);
 return TRAVEL_BUDGETS.map(budget => {
  const pool = inRange(home, eligible, { budget, theme, kind: theme === "ordinary" ? "ordinary" : "expedition" });
  return { budget, places: pool.length, newPlaces: pool.filter(v => !visited.has(v.id)).length };
 });
}

function weightedVenue(candidates: TravelVenue[], bag: TravelBag, visited: Set<string>, personality: string, seed: string, intent: WishIntent, tastes: Set<string>, takeaway?: TakeawayTrail) {
 const weighted = candidates.map(venue => {
  const matches = venueTerms(venue);
  let weight = 1 + Math.min(4, venue.recommendations.length);
  weight += intent.prefer.filter(matches).length * 2;
  weight += Math.min(3, [...tastes].filter(matches).length) * 0.5;
  if (personality === "curious" && !visited.has(venue.id)) weight *= 1.5;
  if (personality === "warm" && visited.has(venue.id)) weight *= 1.5;
  if (personality === "direct") weight *= 1 + Math.min(2, venue.recommendations.length) / 2;
  if (personality === "playful") weight *= 1 + draw(seed, 'playful:' + venue.id);
  if (bag.luckyItem === "pocket-compass" && !visited.has(venue.id)) weight *= 2;
  const meal = takeaway?.shops.get(venue.id);
  if (meal) weight *= 1 + (visited.has(venue.id) ? 0 : .25) + Math.min(3, meal.likes) * .25;
  return { venue, weight };
 });
 let target = draw(seed, "destination") * weighted.reduce((sum, item) => sum + item.weight, 0);
 for (const item of weighted) { target -= item.weight; if (target < 0) return item.venue; }
 return weighted.at(-1)!.venue;
}

export interface JourneySources {
	route(from: Coordinates, to: Coordinates, transport: Transport, via?: Coordinates[]): Promise<TravelRoute>;
	weather(coordinates: Coordinates, at: string): Promise<TravelWeather | null>;
}

export async function planJourney(input: {
 takeaway?: TakeawayTrail;
	bag: TravelBag; seed: string; now: Date; home: TravelPlan["home"]; venues: TravelVenue[];
	visited: Set<string>; personality: string; name: string; character: TravelPlan["character"]; fitness: number; preferences?: string[]; visitCounts?: Map<string, number>; photosAvailable?: boolean; checkBudget?: boolean; growth?: TravelPlan["growth"]; rules?: TravelRules;
}, sources: JourneySources): Promise<TravelPlan> {
	const { bag, home, seed } = input;
	if (bag.kind === "expedition" && !EXPEDITION_THEMES.some(theme => theme.id === bag.theme))
		throw new ApiError(400, "TRAVEL_THEME_INVALID", "Choose an available expedition theme.");
 const all = inRange(home, input.venues, bag);
 const localTrail = bag.kind === "expedition" && bag.theme === "city-trail";
 const minimum = localTrail ? 2 : 1;
 if (all.length < minimum) {
  if (bag.kind === "expedition") throw new ApiError(409, "TRAVEL_ROUTE_UNAVAILABLE", localTrail
   ? "This trail needs two places. Try a wider range. Nothing was spent."
   : "No cross-city stops fit this trail. Try Around town or a wider range. Nothing was spent.");
  throw new ApiError(409, "TRAVEL_NO_VENUES", "No nearby places fit this trip. Try a wider range. Nothing was spent.");
 }
 const intent = travelWishIntent(bag.wish);
 if (bag.followUp && (bag.kind !== "ordinary" || (bag.followUp.mode === "takeaway" ? !input.takeaway?.shops.has(bag.followUp.venueId) : !input.visited.has(bag.followUp.venueId)) || !input.venues.some(v => v.id === bag.followUp!.venueId)))
  throw new ApiError(409, "TRAVEL_FOLLOWUP_UNAVAILABLE", "This memory is outside the current local trail. Clear the plan to explore freely.");
 const candidates = filterVenues(all, input.venues, input.visited, { avoid: intent.avoid, followUp: bag.followUp, takeaway: input.takeaway });
 if (candidates.length < minimum) {
  if (bag.followUp) throw new ApiError(409, "TRAVEL_FOLLOWUP_RANGE", "This plan doesn’t fit your range and wish. Try a wider range or clear the plan. Nothing was spent.");
  throw new ApiError(409, "TRAVEL_WISH_UNAVAILABLE", "No stops fit those exclusions. Try a wider range or edit your wish. Nothing was spent.");
 }
 if (input.checkBudget) {
  const cheaper = TRAVEL_BUDGETS.find(budget => budget < bag.budget && inRange(home, candidates, { ...bag, budget }).length === candidates.length);
  if (cheaper) throw new ApiError(409, "TRAVEL_RANGE_UNCHANGED", "The same places are within reach for " + cheaper + " coins. Choose that budget to continue. Nothing was spent.");
 }
 const tastes = new Set((input.preferences ?? []).flatMap(preference => travelWishIntent(preference).prefer));
 const destinations: TravelVenue[] = [];
 const stopCount = bag.kind === "ordinary" ? 1 : bag.food + 1;
 while (destinations.length < stopCount) {
  let remaining = candidates.filter(venue => !destinations.some(selected => selected.id === venue.id));
  if (destinations.length) {
   const previous = destinations.at(-1)!.coordinates;
   remaining = remaining.sort((a,b) => distanceKm(previous, a.coordinates) - distanceKm(previous, b.coordinates)).slice(0, 50);
  }
  if (!remaining.length) break;
  const choiceSeed = bag.kind === "expedition" && !destinations.length ? seed : seed + ":" + destinations.length;
  destinations.push(weightedVenue(remaining, bag, input.visited, input.personality, choiceSeed, intent, tastes, input.takeaway));
 }
	const mode = (from: Coordinates, to: Coordinates): Transport => distanceKm(from, to) > 8 ? "driving" : distanceKm(from, to) > 2 ? "cycling" : "walking";
	const duration = tripDurationMs(bag.kind, bag.food, input.rules), start = input.now.getTime();
	const stopDuration = duration * 0.8 / destinations.length;
	const last = destinations.at(-1)!.coordinates;
	// The itinerary and game clock are fixed before any provider request. Each leg still needs its own real route.
	const [stops, returnRoute] = await Promise.all([
		Promise.all(destinations.map(async (venue, index) => {
			const from = index ? destinations[index - 1].coordinates : home.coordinates;
			const arrivalAt = new Date(start + stopDuration * (index + 0.45)).toISOString();
			const [route, weather] = await Promise.all([
				sources.route(from, venue.coordinates, mode(from, venue.coordinates)),
				sources.weather(venue.coordinates, arrivalAt),
			]);
			const visit = 1 + (input.visitCounts?.get(venue.id) ?? Number(input.visited.has(venue.id)));
   const matchedWish = intent.prefer.find(venueTerms(venue));
   const takeawayDish = input.takeaway?.shops.get(venue.id)?.dish;
   const picnic = !index && input.takeaway?.snack ? "I packed a bite of " + input.takeaway.snack + " for the road. " : "";
   const memory = takeawayDish ? "Remember the " + takeawayDish + " we shared at home? Today I made it to " + venue.name + ". " : "";
   const moment = picnic + memory + arrivalMoment({ bag, venue, weather, transport: route.transport, visit, matchedWish, personality: input.personality, variation: draw(seed, "moment:" + index) });
   return { venue, route, arrivalAt, visit, matchedWish, moment, ...(takeawayDish ? { takeawayDish } : {}), leaveAt: new Date(start + stopDuration * (index + 1)).toISOString(),
				weather, activity: venueActivity(venue, input.personality, `${seed}:${index}`) };
		})),
		sources.route(last, home.coordinates, mode(last, home.coordinates)),
	]);
	const plan: TravelPlan = { home, stops, returnRoute, completionCoins: completionCoins(bag, input.rules),
    photosAvailable: input.photosAvailable, departedAt: input.now.toISOString(), returningAt: new Date(start + duration * 0.8).toISOString(),
		returnsAt: new Date(start + duration).toISOString(), personality: input.personality, name: input.name, character: input.character,
		startingStamina: 100 + Math.min(30, input.fitness), growth: input.growth };
 if (bag.kind === "expedition") {
  const stamina = remainingStamina(plan, bag);
  if (stamina <= 0) {
   const thermos = bag.luckyItem !== "warm-thermos" && remainingStamina(plan, { ...bag, luckyItem: "warm-thermos" }) > 0;
   throw new ApiError(409, "TRAVEL_RETURN_UNSAFE", "I would run out of energy before getting home. " +
    (thermos ? "Pack the Warm Thermos" : "Try a shorter route or Around town") + ". Nothing was spent.");
  }
 }
 return plan;
}

export function venueActivity(venue: TravelVenue, personality: string, seed: string) {
	const evidence = `${venue.cuisine} ${venue.description}`;
	const activities = ["A meal and a little exploring"];
	if (/coffee|caf[eé]/i.test(evidence)) activities.push("A coffee stop");
	if (/bar|wine|group|gathering/i.test(evidence)) activities.push("A little gathering");
	if (/board games?|tabletop/i.test(evidence)) activities.push("A board-game afternoon");
	if (/dance floor|dancing|nightclub/i.test(evidence)) activities.push("A little dancing");
	if (/live music|performance|tasting event/i.test(evidence)) activities.push("A game gathering inspired by the Venue’s activities");
	if (personality === "warm" && activities.includes("A little gathering")) return "A little gathering";
	return activities[Math.floor(draw(seed, "activity") * activities.length)];
}

export function journeyPosition(plan: TravelPlan, now: number): { stage: TripStage; progress: number; currentStop: number } {
	const start = Date.parse(plan.departedAt), end = Date.parse(plan.returnsAt);
	const progress = Math.max(0, Math.min(1, (now - start) / (end - start)));
	if (now >= end) return { stage: "completed", progress: 1, currentStop: plan.stops.length - 1 };
	if (now >= Date.parse(plan.returningAt)) return { stage: "returning", progress, currentStop: plan.stops.length - 1 };
	const currentStop = Math.max(0, plan.stops.findIndex(stop => now < Date.parse(stop.leaveAt)));
	return { stage: now < Date.parse(plan.stops[currentStop].arrivalAt) ? "outbound" : "exploring", progress, currentStop };
}

export function movementCost(distance: number, item: string) {
	return Math.max(2, distance / 24) * (item === "warm-thermos" ? 0.9 : 1);
}

export function weatherCost(weather: TravelWeather | null, item: string) {
	return weather && (weather.precipitation >= 2 || weather.windSpeed >= 12) ? (item === "leaf-umbrella" ? 4 : 8) : 0;
}

export function remainingStamina(plan: TravelPlan, bag: TravelBag) {
 let stamina = plan.startingStamina;
 for (const stop of plan.stops) {
  stamina -= movementCost(stop.route.distanceKm, bag.luckyItem) + weatherCost(stop.weather, bag.luckyItem);
  if (stamina <= 0) return stamina;
  stamina = Math.min(plan.startingStamina, stamina + bag.food * 2);
 }
 return stamina - movementCost(plan.returnRoute.distanceKm, bag.luckyItem);
}
