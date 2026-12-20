import { randomUUID } from "node:crypto";
import { personalMatieFixture } from "./personal-matie.ts";
import { PersonalGame, type GamePlanner } from "@matestable/matie-server-sdk/game";
import { defaultPersonalGameConfig } from "@matestable/matie-contracts/travel/personal-game";
import { tripDurationMs } from "@matestable/matie-contracts/travel/catalog";
import type { TravelPlan } from "@matestable/matie-contracts/travel/types";

export const start = new Date("2026-11-06T10:00:00.000Z");
export const bag = () => ({ requestKey: randomUUID(), kind: "ordinary", food: 1, budget: 10, luckyItem: "pocket-compass", wish: "PRIVATE_WISH_SENTINEL", theme: "local-favourites" });
export const planner: GamePlanner = async input => {
 const duration = tripDurationMs(input.bag.kind, input.bag.food, input.config.rules), at = (part: number) => new Date(input.now.getTime() + duration * part).toISOString();
 const route = { coordinates: [[151.2, -33.8], [151.21, -33.81]] as [number, number][], distanceKm: 1, transport: "walking" as const, source: "Synthetic route fixture", fetchedAt: at(0) };
 return { home: { city: "sydney", cityName: "Sydney", coordinates: [151.2, -33.8] }, name: "Matie", personality: "direct", character: null, startingStamina: 100,
  stops: [{ venue: { id: "fixture-venue", name: "Fixture Cafe", href: "https://example.test/cafe", city: "sydney", cityName: "Sydney", coordinates: [151.21, -33.81],
   address: "Synthetic venue address", description: "A fixture for atomic travel verification.", cuisine: "Cafe", rating: null, image: null, recommendations: [], specialties: ["Fixture coffee"] },
   route, arrivalAt: at(0.4), leaveAt: at(0.8), weather: null, activity: "A virtual coffee stop" }],
  returnRoute: route, departedAt: at(0), returningAt: at(0.8), returnsAt: at(1) } satisfies TravelPlan;
};
export async function fixture() {
 const f = await personalMatieFixture(); let now = new Date(start);
 const game = new PersonalGame(f.db, "site-owner", () => now);
 await game.configure({ ...defaultPersonalGameConfig, city: "sydney", version: 0 });
 return { ...f, game, now: () => now, setNow: (value: Date) => { now = value; } };
}
