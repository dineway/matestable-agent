import { TRAVEL_RULES, type TravelRules } from "@matestable/matie-contracts/travel/catalog";
import type { TravelBag, TravelPlan } from "@matestable/matie-contracts/travel/types";
import { movementCost, weatherCost } from "./journey.ts";
import { travelMilestones } from "./outcomes.ts";

export const TRAVEL_ENGINE_VERSION = "matie-travel/1";

export type SettlementTrip = {
 state: "travelling" | "completed" | "exhausted";
 stamina: number;
 processedStops: number;
 processedWindows: number;
 completedAt: string | null;
};
export type CompletionGrowth = { coins: number; fitness: number; courage: number; resourcefulness: number };
export interface SettlementEffects {
 persist(): Promise<void>;
 arrived(index: number): Promise<void>;
 window(index: number, stopIndices: number[], at: string): Promise<void>;
 completed(growth: CompletionGrowth, exhausted: boolean): Promise<void>;
}

/** Effects run in timeline order inside the host's atomic transaction or staged batch. */
export async function settleJourney(trip: SettlementTrip, plan: TravelPlan, bag: TravelBag, now: Date, effects: SettlementEffects, rules: TravelRules = TRAVEL_RULES) {
 if (trip.state !== "travelling") return false;
 const start = Date.parse(plan.departedAt), windowMs = rules.expeditionHoursPerFood * 3_600_000;
 if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("A travel reward window must have a positive duration.");
 const milestones = travelMilestones(plan, bag.kind, trip.processedStops, trip.processedWindows, windowMs);
 async function grantWindow(index: number, closesAt: number) {
  const beginsAt = bag.kind === "ordinary" ? start : start + index * windowMs;
  const stops = plan.stops.slice(0, trip.processedStops).flatMap((stop, stopIndex) => {
   const arrival = Date.parse(stop.arrivalAt);
   return arrival >= beginsAt && arrival < closesAt ? [stopIndex] : [];
  });
  await effects.window(index, stops, new Date(closesAt).toISOString());
  trip.processedWindows = index + 1;
  await effects.persist();
 }
 async function finish(time: number, exhausted: boolean) {
  trip.state = exhausted ? "exhausted" : "completed";
  trip.completedAt = new Date(time).toISOString(); trip.stamina = Math.max(0, trip.stamina);
  await effects.persist();
  await effects.completed(exhausted ? { coins: 0, fitness: 0, courage: 0, resourcefulness: 0 } : {
   coins: plan.completionCoins ?? (bag.kind === "ordinary" ? rules.ordinaryReward : rules.expeditionReward),
   fitness: 1, courage: 1 + Number(bag.luckyItem === "courage-badge"), resourcefulness: trip.processedStops,
  }, exhausted);
  const count = bag.kind === "ordinary" ? 1 : Math.ceil((time - start) / windowMs);
  if (trip.processedWindows < count) await grantWindow(trip.processedWindows, time);
 }
 for (const milestone of milestones) {
  if (milestone.at > now.getTime()) break;
  if (milestone.kind === "window") { await grantWindow(milestone.index, milestone.at); continue; }
  if (milestone.kind === "return") {
   if (bag.kind === "expedition") trip.stamina -= movementCost(plan.returnRoute.distanceKm, bag.luckyItem);
   await finish(milestone.at, trip.stamina <= 0); break;
  }
  const stop = plan.stops[milestone.index];
  if (bag.kind === "expedition") {
   trip.stamina -= movementCost(stop.route.distanceKm, bag.luckyItem) + weatherCost(stop.weather, bag.luckyItem);
   if (trip.stamina <= 0) { await finish(milestone.at, true); break; }
  }
  trip.processedStops = milestone.index + 1;
  await effects.persist(); await effects.arrived(milestone.index);
  if (bag.kind === "expedition") trip.stamina = Math.min(plan.startingStamina, trip.stamina + bag.food * 2);
  await effects.persist();
 }
 return true;
}
