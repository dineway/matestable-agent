export type TravelPanelName = "prepare" | "status" | "rewards" | "diary" | "takeaway";
export interface PlaygroundLocation { open: boolean; panel: TravelPanelName | null; tripId?: string }

const tripIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function readPlaygroundLocation(url: URL, owner: boolean): PlaygroundLocation {
	const requested = url.searchParams.get("travel");
	if (requested === "takeaway" && owner) return { open: true, panel: "takeaway" };
	const requestedTrip = requested === "diary" ? url.searchParams.get("travelTrip") : requested;
	const tripId = owner && requestedTrip && tripIdPattern.test(requestedTrip) ? requestedTrip : undefined;
	const panel = requested === "diary" ? owner ? "diary" : null : tripId || requested === "status" ? "status" : requested === "rewards" ? "rewards" : owner && requested === "prepare" ? "prepare" : null;
	return { open: url.searchParams.get("playground") === "1" || Boolean(panel), panel, tripId };
}

export function playgroundUrl(url: URL, view: PlaygroundLocation): URL {
	const next = new URL(url);
	next.searchParams.delete("playground");
	next.searchParams.delete("travel");
	next.searchParams.delete("travelTrip");
	next.searchParams.delete("travelAsk");
	next.searchParams.delete("diaryPage");
	next.searchParams.delete("diaryEntry");
	next.searchParams.delete("diaryCursor");
	if (!view.open || view.panel !== "rewards") for (const key of ["reward", "rewardCategory", "rewardFilter", "rewardCursor"]) next.searchParams.delete(key);
	if (!view.open) next.searchParams.delete("official");
	if (view.open) {
		next.searchParams.set("playground", "1");
		if (view.panel) next.searchParams.set("travel", view.panel === "status" && view.tripId ? view.tripId : view.panel);
		if (view.panel === "diary" && view.tripId) next.searchParams.set("travelTrip", view.tripId);
	}
	return next;
}
