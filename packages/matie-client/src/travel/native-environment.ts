import type { BrowserEnvironment } from "@matestable/matie-client-sdk/browser/environment";
import { playgroundUrl, type TravelPanelName } from "./location.js";

export interface TravelEnvironment extends BrowserEnvironment {
 homeHref: string;
 chatHref?: string;
 ownerPanels?: boolean;
 profileHref?: string;
 profileLabel?: string;
 connectionsHref?: string;
 recommendationBase?: string;
 mediaAvailable?: boolean;
 preparePath?: string;
}
export function questionHref(environment: TravelEnvironment, tripId: string, base: URL) {
 if (!environment.chatHref) return;
 const url = new URL(environment.chatHref, base);
 url.searchParams.set("travelAsk", tripId);
 return url.href;
}

export function travelHref(environment: TravelEnvironment, panel: TravelPanelName | null, tripId?: string) {
 const url = playgroundUrl(new URL(environment.homeHref, "https://matie.invalid"), { open: true, panel, tripId });
 return url.pathname + url.search;
}
