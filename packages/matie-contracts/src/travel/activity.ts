import type { TravelEvent, TravelState } from "./types.ts";
import { LUCKY_ITEMS } from "./catalog.ts";

export interface TravelActivityItem { id: string; text: string; icon: string; at?: string; tripId?: string }
const starters = new Set(LUCKY_ITEMS.filter(item => item.starter).map(item => item.id));

export function matieStoryExcerpt(text: string, name: string, limit = 170): string {
	let excerpt = text.split(" This was a game invitation")[0].replace(/\s+/g, " ").trim().replaceAll(`. ${name} `, ". I ");
	if (excerpt.startsWith(`${name} `)) excerpt = `I ${excerpt.slice(name.length + 1).replace(/^is\b/, "am").replace(/^has\b/, "have")}`;
	if (excerpt.length <= limit) return excerpt;
	return `${excerpt.slice(0, limit).replace(/\s+\S*$/, "")}…`;
}

export function activityDuration(items: TravelActivityItem[]): number {
	return Math.max(12, items.reduce((length, item) => length + item.text.length + 8, 0) * .1);
}

export function readableWeather(value: string) {
	return value.replace(/\b(heavy|light)(?=rain|snow|sleet)/gi, "$1 ")
		.replace(/(rain|snow|sleet)showers/gi, "$1 showers")
		.replace(/(rain|snow|sleet|showers)andthunder\b/gi, "$1 and thunder")
		.replace(/\b(partly|fairly)cloudy\b/gi, "$1 cloudy").replace(/\bclearsky\b/gi, "clear sky");
}

export function travelEventStory(event: TravelEvent, name: string): string {
	if (event.kind === "encounter" && event.companion) return `I crossed paths with ${event.companion.name}. We swapped a story and wished each other a good journey.`;
	return matieStoryExcerpt(event.kind === "weather" ? readableWeather(event.text) : event.text ?? "", name, 1000);
}

export function recentTravelActivity(state: TravelState): TravelActivityItem[] {
	const items: TravelActivityItem[] = [], now = Date.parse(state.serverTime);
	const add = (item: TravelActivityItem) => {
		if (!item.text?.trim()) return;
		if (!item.at || (Number.isFinite(Date.parse(item.at)) && Date.parse(item.at) <= now)) items.push(item);
	};
	if (state.owner) {
		const trip = state.activeTrip;
		if (trip) {
			const stop = trip.plan.stops[trip.currentStop];
			const returning = trip.stage === "returning", exploring = trip.stage === "exploring";
			add({ id: `position:${trip.id}:${trip.stage}:${trip.currentStop}`, icon: returning ? "home" : "footsteps", tripId: trip.id,
				text: returning ? "Heading home now. Save me a little spot in the playground!" : stop ? exploring ? stop.moment ?? `Here I am at ${stop.venue.name}. A new little chapter starts here.` : `Bag packed, curiosity switched on. Next stop: ${stop.venue.name}.` : "I'm off exploring. Let's see where this little adventure takes me.",
				at: returning ? trip.plan.returningAt : exploring && stop ? stop.arrivalAt : trip.plan.stops[trip.currentStop - 1]?.leaveAt ?? trip.plan.departedAt });
			for (const [index, reached] of trip.plan.stops.entries()) {
				if (exploring && index === trip.currentStop) continue;
				add({ id: `arrival:${trip.id}:${index}`, icon: "footsteps", tripId: trip.id, text: `Made it to ${reached.venue.name}. One more place in my little book of adventures.`, at: reached.arrivalAt });
			}
		}
		for (const past of state.history ?? []) {
			if (state.rewards.some(reward => reward.tripId === past.id && reward.kind === "diary" && reward.status === "ready")) continue;
			add({ id: `return:${past.id}`, icon: "home", tripId: past.id, text: `Home again after ${past.kind === "expedition" ? "a grand expedition" : "a little adventure"}. Come and hear what happened along the way.`, at: past.completedAt });
		}
		for (const event of state.recentEvents ?? trip?.events ?? []) {
			const text = matieStoryExcerpt(travelEventStory(event, state.name), state.name);
			add({ id: `event:${event.id}`, icon: ["encounter", "companion"].includes(event.kind) ? "friend" : event.kind === "weather" ? "weather" : "postcard", tripId: event.tripId ?? trip?.id, text, at: event.at });
		}
	} else if (state.status !== "at-home") {
		add({ id: `status:${state.status}`, icon: state.status === "returning" ? "home" : "footsteps", text: state.status === "returning" ? "Heading home now. Save me a little spot in the playground!" : "I'm off exploring. Let's see what finds its way into my bag." });
	}
	for (const reward of state.rewards) {
		if (reward.status !== "ready") continue;
		if (state.owner ? !reward.tripId : !["lucky-item", "specialty", "collectible"].includes(reward.kind) || (reward.itemId && starters.has(reward.itemId))) continue;
		const text = reward.kind === "lucky-item" ? `Look what came home with me: ${reward.title}. A little luck for the next adventure.`
			: ["specialty", "collectible"].includes(reward.kind) ? `I tucked ${reward.title} into my bag. Some places come home with you.`
			: reward.kind === "photo" ? `Caught a little moment${reward.venueName ? ` at ${reward.venueName}` : ""} for you. Come take a look through my eyes.`
			: matieStoryExcerpt(reward.text, state.name) || "I've saved a little chapter from the road. Come and read it with me.";
		add({ id: `reward:${reward.id}`, icon: reward.kind === "photo" ? "pocket-camera" : reward.itemId ?? reward.kind, tripId: state.owner ? reward.tripId ?? undefined : undefined, text, at: reward.createdAt });
	}
	return [...new Map(items.map(item => [item.id, item])).values()].sort((a, b) => (b.at ? Date.parse(b.at) : now) - (a.at ? Date.parse(a.at) : now)).slice(0, 8);
}
