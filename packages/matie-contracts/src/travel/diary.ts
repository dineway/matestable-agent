import type { TravelDiaryEntry } from "./types.ts";
import { travelEventStory } from "./activity.ts";
import { luckyItem } from "./catalog.ts";

export function diaryNotes({ trip }: TravelDiaryEntry): string[] {
	const visited = trip.plan.stops.slice(0, trip.visitedStops);
	const gear = trip.bag && luckyItem(trip.bag.luckyItem);
	const notes = [`I set off from ${trip.plan.home.cityName}${gear ? ` with my ${gear.name}` : ""}.`];
	for (const stop of visited) {
		const verb = stop.route?.transport === "cycling" ? "cycled" : stop.route?.transport === "driving" ? "rode" : "walked";
		notes.push(stop.route ? `I ${verb} ${stop.route.distanceKm.toFixed(1)} km to ${stop.venue.name}.` : `I made it to ${stop.venue.name}.`);
		if (stop.moment) notes.push(stop.moment);
		for (const event of trip.events.filter(event => event.venueId === stop.venue.id)) notes.push(travelEventStory(event, trip.plan.name));
	}
	if (trip.stage === "exhausted") notes.push("My energy ran out, so I came home for a rest. The places I reached are still part of my story.");
	else if (trip.completedAt) notes.push("I’m back at the playground now. What should we pack next time?");
	else if (trip.stage === "returning") notes.push("I'm on my way home now. This page isn't quite finished yet.");
	else if (!visited.length) notes.push("I'm still on my way to the first stop. The rest of this page is waiting to happen.");
	else notes.push("There's still a little more of this journey to come. I'll keep this page open for it.");
	return notes;
}

export function questionAboutTrip(trip: Pick<TravelDiaryEntry["trip"], "completedAt" | "visitedStops" | "plan">) {
 const step = trip.plan.stops.slice(0, trip.visitedStops).at(-1);
 if (!step || !trip.completedAt) return "";
 const place = step.venue.name.replace(/[\r\n]+/g, " ").slice(0,140);
 return step.visit && step.visit > 1 ? `What felt different on your virtual trip back to ${place}?` :
  `What do you remember most about your virtual trip to ${place}?`;
}
